/**
 * Writes the data the Angular website pre-renders (projects/site/src/generated/site-data.json):
 * published CMS content, News and Careers when DATABASE_URL is set, otherwise the built-in defaults
 * (the website exactly as committed). A CMS or database problem never fails the build: it falls back
 * to the built-in content and logs a warning.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isDatabaseConfigured } from '../server/config.js';
import type { Db } from '../server/db.js';
import { defaultSiteData, type SiteData } from '../server/cms/site-data.js';

export const SITE_DATA_FILE = join(process.cwd(), 'projects/site/src/generated/site-data.json');

export async function exportSiteData(
    log: (m: string) => void = console.log,
    opts: { beforeExport?: (db: Db) => Promise<void> } = {},
): Promise<SiteData> {
    let data = defaultSiteData();
    if (isDatabaseConfigured()) {
        try {
            const { getDb } = await import('../server/db.js');
            const { migrate } = await import('../server/migrate.js');
            const { publishedSiteData } = await import('../server/cms/site-data.js');
            const db = await getDb();
            const applied = await migrate(db, (m) => log(`[site-data] migration ${m}`));
            await opts.beforeExport?.(db);
            data = await publishedSiteData(db);
            await db.close();
            log(`[site-data] published CMS content: ${data.news.length} news, ${data.jobs.length} jobs, ${applied.length} new migration(s)`);
        } catch (e) {
            log(`[site-data] WARNING: could not load CMS content (${(e as Error).message}); using the built-in content.`);
            data = defaultSiteData();
        }
    } else {
        log('[site-data] DATABASE_URL is not set: using the built-in content.');
    }
    await mkdir(dirname(SITE_DATA_FILE), { recursive: true });
    await writeFile(SITE_DATA_FILE, JSON.stringify(data));
    return data;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/export-site-data.ts')) {
    await exportSiteData();
}
