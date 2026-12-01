/**
 * Local development server that mirrors the Vercel deployment:
 *   /api/*            → the same handler as api/index.ts
 *   /admin, /admin/*  → the Angular admin (dist/admin)
 *   /cms-preview/*    → the Angular site shell, which renders admin previews in the browser
 *   /uploads/*        → locally stored media (.data/uploads)
 *   /__legacy/*       → the legacy reference pages (dev and tests only; used by the visual parity test)
 *   everything else   → the pre-rendered Angular website in dist/ (server code is never served)
 * Uses embedded PostgreSQL (PGlite) in .data/pglite unless DATABASE_URL is set.
 * Builds the website on start (skip with --no-build) and rebuilds it in the background whenever
 * content is published, just as the production deploy hook does.
 */
import { createServer, type IncomingMessage } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

// Optional local .env (never committed). Values already in the environment win.
try { process.loadEnvFile('.env'); } catch { /* no .env file */ }
process.env.APP_ENV ??= 'development';
process.env.DATABASE_URL ||= 'pglite:./.data/pglite';
process.env.SITE_ORIGIN ||= `http://localhost:${process.env.PORT ?? 5173}`;

const { handle } = await import('../server/app.js');
const { getDb } = await import('../server/db.js');
const { migrate } = await import('../server/migrate.js');
const { publishedSiteData } = await import('../server/cms/site-data.js');
const { buildSite, publishSite, buildAdmin } = await import('./build-site.js');

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT ?? 5173);
const TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
    '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain',
    '.webmanifest': 'application/manifest+json', '.pdf': 'application/pdf',
};
const ADMIN_HEADERS = {
    'X-Robots-Tag': 'noindex, nofollow',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    'X-Frame-Options': 'DENY',
    'Cache-Control': 'no-store',
};

async function toRequest(req: IncomingMessage): Promise<Request> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    headers.set('x-forwarded-for', req.socket.remoteAddress ?? '127.0.0.1');
    const body = chunks.length && !['GET', 'HEAD'].includes(req.method ?? 'GET') ? Buffer.concat(chunks) : undefined;
    return new Request(`http://${req.headers.host ?? `localhost:${PORT}`}${req.url}`, { method: req.method, headers, body });
}

async function fileResponse(path: string, extra: Record<string, string> = {}): Promise<{ status: number; headers: Record<string, string>; body: Buffer } | null> {
    try {
        let p = path;
        const s = await stat(p);
        if (s.isDirectory()) p = join(p, 'index.html');
        const body = await readFile(p);
        return { status: 200, headers: { 'Content-Type': TYPES[extname(p)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', ...extra }, body };
    } catch {
        return null;
    }
}

const db = await getDb();
await migrate(db, (m) => console.log(`[dev] migration ${m}`));

// ─── Website builds (initial, and in the background after each publish) ───
let building: Promise<void> | null = null;
let again = false;
async function rebuild(reason: string): Promise<void> {
    if (building) { again = true; return building; }
    building = (async () => {
        do {
            again = false;
            const started = Date.now();
            console.log(`[dev] building the website (${reason})…`);
            try {
                await buildSite({ data: await publishedSiteData(db) });
                await publishSite();
                console.log(`[dev] website rebuilt in ${((Date.now() - started) / 1000).toFixed(1)} s`);
            } catch (e) {
                console.error('[dev] website build failed:', (e as Error).message);
            }
        } while (again);
    })().finally(() => { building = null; });
    return building;
}
(globalThis as { __suskiiLocalRebuild?: (reason: string) => string }).__suskiiLocalRebuild = (reason) => {
    void rebuild(reason);
    return 'Publishing started. The local website is rebuilding and updates in about 30 seconds.';
};
if (!process.argv.includes('--no-build') || !existsSync(join(DIST, 'index.html'))) {
    await rebuild('start');
    if (!existsSync(join(DIST, 'admin', 'index.html')) || !process.argv.includes('--no-build')) await buildAdmin();
}

createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
    const path = decodeURIComponent(url.pathname);
    const send = (file: Awaited<ReturnType<typeof fileResponse>>, status = 200) => {
        res.writeHead(status, file!.headers);
        res.end(file!.body);
    };
    try {
        if (path.includes('..')) { res.writeHead(400); res.end('Bad path'); return; }
        if (path.startsWith('/api/')) {
            const response = await handle(await toRequest(req));
            const headers: Record<string, string> = {};
            response.headers.forEach((v, k) => { headers[k] = v; });
            const setCookie = response.headers.getSetCookie?.() ?? [];
            res.writeHead(response.status, { ...headers, ...(setCookie.length ? { 'set-cookie': setCookie } : {}) });
            res.end(Buffer.from(await response.arrayBuffer()));
            return;
        }
        if (path === '/admin' || path.startsWith('/admin/')) {
            const isAsset = /\.[a-z0-9]+$/i.test(path);
            const file = await fileResponse(join(DIST, isAsset ? normalize(path) : 'admin/index.html'), ADMIN_HEADERS);
            if (file) return send(file);
        }
        if (path.startsWith('/cms-preview/')) {
            const file = await fileResponse(join(DIST, 'index.csr.html'), { 'X-Robots-Tag': 'noindex, nofollow' });
            if (file) return send(file);
        }
        if (path.startsWith('/uploads/')) {
            const file = await fileResponse(join(ROOT, '.data', normalize(path)));
            if (file) return send(file);
        }
        if (path.startsWith('/__legacy/')) {
            const rel = normalize(path.slice('/__legacy/'.length) || 'index.html');
            const file = (await fileResponse(join(ROOT, 'legacy', rel))) ?? (/^(css|assets)[\\/]|^(favicon\.ico|site\.webmanifest)$/.test(rel) ? await fileResponse(join(ROOT, rel)) : null);
            if (file) return send(file);
        }
        const file = await fileResponse(join(DIST, normalize(path === '/' ? '/index.html' : path)));
        if (file && !path.startsWith('/admin')) return send(file);
        const notFound = await fileResponse(join(DIST, '404.html'));
        res.writeHead(404, notFound?.headers ?? {});
        res.end(notFound?.body ?? 'Not found');
    } catch (e) {
        console.error(e);
        res.writeHead(500);
        res.end('Internal error');
    }
}).listen(PORT, () => console.log(`[dev] SUSKII running at http://localhost:${PORT}  (admin: /admin)`));
