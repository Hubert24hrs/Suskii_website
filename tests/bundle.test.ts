import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string, exts = ['.js', '.html', '.css', '.json']): string[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? files(p, exts) : exts.some((e) => p.endsWith(e)) ? [p] : [];
    });
}

const SECRET_PATTERNS = [
    // Variable names may appear in help text; values must never appear.
    /(CENTRAL_ADMIN_SECRET|DATABASE_URL|BLOB_READ_WRITE_TOKEN|RESEND_API_KEY|CRON_SECRET|_API_KEY|WEBHOOK_[A-Z]+_SECRET)\s*[=:]\s*['"]?[A-Za-z0-9_\-]{8,}/,
    /process\.env/,
    /postgres(ql)?:\/\//i,
    /\b(sk|rk)_(live|test)_[A-Za-z0-9]{10,}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

describe('browser bundles', () => {
    // Everything a browser can download: the built site and admin (dist/), plus their sources.
    const browserFiles = [...files('dist'), ...files('projects/site/src'), ...files('projects/admin/src'), ...files('css'), ...files('legacy')]
        .filter((f) => !f.endsWith('3rdpartylicenses.txt'));

    it('contain no secrets, environment access or connection strings', () => {
        expect(browserFiles.length).toBeGreaterThan(5);
        for (const f of browserFiles) {
            const text = readFileSync(f, 'utf8');
            for (const re of SECRET_PATTERNS) expect(re.test(text), `${f} matches ${re}`).toBe(false);
        }
    });

    it.skipIf(!existsSync('dist/index.html'))('the build only publishes public files (never server code, migrations or scripts)', () => {
        for (const forbidden of ['server', 'db', 'scripts', 'tests', 'api', 'node_modules', '.data', 'projects', 'legacy', 'package.json', '.env']) {
            expect(existsSync(join('dist', forbidden)), forbidden).toBe(false);
        }
        expect(files('dist', ['.ts', '.sql', '.mjs', '.env'])).toEqual([]);
    });

    it('the admin is never indexed and cannot be framed', () => {
        const get = (k: string) => route('/admin/users').headers[k];
        expect(get('X-Robots-Tag')).toMatch(/noindex/);
        expect(get('X-Frame-Options')).toBe('DENY');
        expect(get('Content-Security-Policy')).toMatch(/frame-ancestors 'none'/);
        expect(get('Cache-Control')).toBe('no-store');
        expect(readFileSync('robots.txt', 'utf8')).toMatch(/Disallow:\s*\/admin/);
    });
});

describe('serverless runtime compatibility', () => {
    it('the API loads without require() of ES modules (as on Vercel)', async () => {
        const { execFileSync } = await import('node:child_process');
        const code = `const { handle } = await import('./server/app.ts');
const r = await handle(new Request('http://x/api/health'));
const c = await import('./server/cms/content.ts');
console.log(r.status, c.sanitizeRich('<p>ok<script>x</script></p>'));`;
        const out = execFileSync(process.execPath, ['--no-experimental-require-module', '--import', 'tsx', '--input-type=module', '-e', code], {
            env: { ...process.env, DATABASE_URL: '' }, encoding: 'utf8', timeout: 60_000,
        });
        expect(out.trim()).toBe('200 <p>ok</p>');
    }, 90_000);
});

describe('vercel.json routing', () => {
    it('declares an existing function and routes every /api path to it', () => {
        const cfg = JSON.parse(readFileSync('vercel.json', 'utf8'));
        const fns = Object.keys(cfg.functions);
        expect(fns).toEqual(['api/index.ts']);
        expect(existsSync(fns[0])).toBe(true);
        for (const p of ['/api', '/api/health', '/api/cms/entries/1/publish']) expect(route(p)).toMatchObject({ dest: '/api', status: 200 });
        expect(cfg.crons.every((c: any) => route(c.path).dest === '/api')).toBe(true);
    });

    // Vercel's static builder detects Angular from package.json and appends a catch-all that would serve the
    // homepage (status 200) for every unknown URL. Explicit routes keep the legacy behaviour: 404.html, status 404.
    it('serves real pages, the admin app, previews, and 404 for everything else', () => {
        const files = new Set(['/index.html', '/privacy.html', '/404.html', '/admin/index.html', '/admin/main-ABC.js', '/css/styles.css', '/news/index.html']);
        expect(route('/', files)).toMatchObject({ dest: '/index.html', status: 200 });
        expect(route('/privacy.html', files)).toMatchObject({ dest: '/privacy.html', status: 200 });
        expect(route('/news/', files)).toMatchObject({ dest: '/news/index.html', status: 200 });
        for (const p of ['/admin', '/admin/', '/admin/overview', '/admin/cms?entry=1']) expect(route(p, files)).toMatchObject({ dest: '/admin/index.html', status: 200 });
        expect(route('/admin/main-ABC.js', files)).toMatchObject({ dest: '/admin/main-ABC.js', status: 200 });
        expect(route('/cms-preview/abc', files)).toMatchObject({ dest: '/index.csr.html', status: 200 });
        for (const p of ['/does-not-exist', '/news/missing/', '/assets/nope.png', '/admin/missing.js', '/careers']) expect(route(p, files)).toMatchObject({ dest: '/404.html', status: 404 });
        expect(route('/cms-preview/abc').headers['X-Robots-Tag']).toMatch(/noindex/);
        expect(route('/main-ABC123.js').headers['Cache-Control']).toMatch(/immutable/);
        expect(route('/').headers['X-Frame-Options']).toBe('SAMEORIGIN');
    });
});

/** Minimal model of Vercel's routing for vercel.json `routes`: header routes, filesystem, then the first match. */
function route(url: string, files = new Set<string>()): { dest: string; status: number; headers: Record<string, string> } {
    const cfg = JSON.parse(readFileSync('vercel.json', 'utf8'));
    const path = url.split('?')[0];
    const headers: Record<string, string> = {};
    const all = cfg.routes as any[];
    const fsAt = all.findIndex((r) => r.handle === 'filesystem');
    for (const r of all.slice(0, fsAt)) if (new RegExp(r.src).test(path)) Object.assign(headers, r.headers);
    const fileFor = (p: string) => (files.has(p) ? p : files.has(`${p.replace(/\/$/, '')}/index.html`) ? `${p.replace(/\/$/, '')}/index.html` : null);
    const hit = fileFor(path);
    if (hit) return { dest: hit, status: 200, headers };
    for (const r of all.slice(fsAt + 1)) if (new RegExp(r.src).test(path)) return { dest: r.dest, status: r.status ?? 200, headers };
    return { dest: '', status: 404, headers };
}
