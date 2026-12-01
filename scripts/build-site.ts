/**
 * Production build (Vercel runs `npm run build`):
 *  1. Exports the site data: published CMS content when DATABASE_URL is set (after migrations and any
 *     break-glass admin recovery), otherwise the built-in content. A CMS problem never fails the build.
 *  2. Builds the Angular website (every public page pre-rendered to static HTML) and the Angular admin.
 *  3. Assembles dist/ with the same URLs as the legacy static site (privacy.html, terms.html, 404.html…),
 *     /admin, and a sitemap that includes News and Careers pages.
 * Only build output is published: server code, migrations and tooling never reach dist/.
 *
 *   npm run build              site + admin
 *   npm run build -- --site    site only (faster, used by the local CMS rebuild)
 */
import { spawn } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db } from '../server/db.js';
import type { SiteData } from '../server/cms/site-data.js';
import { exportSiteData, SITE_DATA_FILE } from './export-site-data.js';

const ROOT = process.cwd();
const OUT = join(ROOT, 'dist');
const NG_OUT = join(ROOT, 'dist-angular');
const ORIGIN = 'https://suskii-website.vercel.app';

/** Break-glass admin password recovery (server/auth/recovery.ts). Never runs on Preview deployments. */
async function maybeRecoverAdmin(db: Db): Promise<void> {
    const email = process.env.ADMIN_RECOVERY_EMAIL ?? '';
    const passwordHash = process.env.ADMIN_RECOVERY_PASSWORD_HASH ?? '';
    if (!email && !passwordHash) return;
    if (process.env.VERCEL_ENV === 'preview') {
        console.warn('[build] ADMIN_RECOVERY_* is set on a Preview deployment; ignored. Set it for Production only.');
        return;
    }
    try {
        const { applyPasswordRecovery } = await import('../server/auth/recovery.js');
        const res = await applyPasswordRecovery(db, { email, passwordHash, resetMfa: process.env.ADMIN_RECOVERY_RESET_MFA === 'true' });
        console.log(`[build] admin recovery: ${res.message}`);
    } catch (e) {
        console.error('[build] admin recovery failed:', (e as Error).message);
    }
}

/** Runs `ng build` without blocking the event loop, so the dev server keeps serving during a rebuild. */
function ng(project: 'site' | 'admin'): Promise<void> {
    const bin = join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'ng.cmd' : 'ng');
    return new Promise((resolve, reject) => {
        const child = spawn(bin, ['build', project], { stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, NG_CLI_ANALYTICS: 'false' } });
        child.on('error', reject);
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ng build ${project} failed`))));
    });
}

/** The browser-rendered shell (used for CMS previews) gets a title until the page sets its own. */
async function titleCsrShell(dir: string): Promise<void> {
    const file = join(dir, 'index.csr.html');
    const html = await readFile(file, 'utf8').catch(() => null);
    if (html && !html.includes('<title>')) await writeFile(file, html.replace('</head>', '<title>SUSKII</title></head>'));
}

/** Angular writes route "privacy.html" to privacy.html/index.html; restore the legacy file names. */
async function flattenHtmlRoutes(dir: string): Promise<void> {
    for (const name of await readdir(dir)) {
        const p = join(dir, name);
        if (name.endsWith('.html') && (await stat(p)).isDirectory()) {
            const tmp = `${p}.tmp`;
            await rename(join(p, 'index.html'), tmp);
            await rm(p, { recursive: true, force: true });
            await rename(tmp, p);
        }
    }
}

/** Builds the website. Pass `data` to skip the database export (the dev server already has it). */
export async function buildSite(opts: { data?: SiteData } = {}): Promise<{ news: number; jobs: number }> {
    let data = opts.data;
    if (data) {
        await mkdir(join(SITE_DATA_FILE, '..'), { recursive: true });
        await writeFile(SITE_DATA_FILE, JSON.stringify(data));
    } else {
        data = await exportSiteData((m) => console.log(`[build] ${m}`), { beforeExport: maybeRecoverAdmin });
    }
    await ng('site');
    const siteOut = join(NG_OUT, 'site');
    await flattenHtmlRoutes(siteOut);
    await titleCsrShell(siteOut);
    await rm(join(siteOut, 'prerendered-routes.json'), { force: true });
    // News and Careers pages exist only once there is something to show (same rule as before).
    if (!data.news.length && !data.jobs.length) {
        await rm(join(siteOut, 'news'), { recursive: true, force: true });
        await rm(join(siteOut, 'careers'), { recursive: true, force: true });
    } else {
        const urls = ['/news/', ...data.news.map((n) => `/news/${n.key}/`), '/careers/', ...data.jobs.map((j) => `/careers/${j.key}/`)];
        const sitemap = await readFile(join(siteOut, 'sitemap.xml'), 'utf8');
        const today = new Date().toISOString().slice(0, 10);
        const extra = urls.map((u) => `  <url><loc>${ORIGIN}${u}</loc><lastmod>${today}</lastmod><priority>0.5</priority></url>`).join('\n');
        await writeFile(join(siteOut, 'sitemap.xml'), sitemap.replace('</urlset>', `${extra}\n</urlset>`));
    }
    return { news: data.news.length, jobs: data.jobs.length };
}

/** Copies a finished site build into dist/ while keeping dist/admin. */
export async function publishSite(): Promise<void> {
    await mkdir(OUT, { recursive: true });
    for (const name of await readdir(OUT)) if (name !== 'admin') await rm(join(OUT, name), { recursive: true, force: true });
    await cp(join(NG_OUT, 'site'), OUT, { recursive: true });
}

export async function buildAdmin(): Promise<void> {
    await ng('admin');
    await rm(join(OUT, 'admin'), { recursive: true, force: true });
    await cp(join(NG_OUT, 'admin'), join(OUT, 'admin'), { recursive: true });
}

async function main(): Promise<void> {
    const siteOnly = process.argv.includes('--site');
    const counts = await buildSite();
    await publishSite();
    if (!siteOnly) await buildAdmin();
    console.log(`[build] done: ${counts.news} news, ${counts.jobs} jobs${siteOnly ? ' (site only)' : ''}`);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/build-site.ts')) {
    main().catch((e) => {
        console.error('[build] failed', e);
        process.exit(1);
    });
}
