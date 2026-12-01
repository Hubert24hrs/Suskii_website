/**
 * Content upgrades: when the website's factual copy changes (for example, an app launches), the CMS
 * database still holds the old text that was imported or published earlier. Each upgrade replaces an
 * exact old phrase with the new one, in drafts and published content, ONLY where the old phrase is
 * still present, so edits made by administrators are never overwritten. Idempotent; runs on migrate.
 */
import type { Db } from '../db.js';

export interface ContentUpgrade {
    id: string;
    sectionKey: string;
    note: string;
    replacements: { from: string; to: string }[];
}

const ERRANDS_PLAY = 'https://play.google.com/store/apps/details?id=com.suskiierrands.app';

export const CONTENT_UPGRADES: ContentUpgrade[] = [
    {
        id: '2026-12-errands-android',
        sectionKey: 'platform.errands',
        note: 'Content update: SUSKII Errands is on Google Play',
        replacements: [{
            from: 'The SUSKII Errands website and apps are not public yet. We’ll share the links here when they launch.',
            to: 'SUSKII Errands is now available on Android. The iOS app is coming soon, and we’ll share the link here when it launches.',
        }],
    },
    {
        id: '2026-12-errands-android-faq',
        sectionKey: 'home.faq',
        note: 'Content update: SUSKII Errands is on Google Play',
        replacements: [{
            from: 'SUSKII Errands is coming soon, and SUSKII Travel &amp; Tours is in development.',
            to: `SUSKII Errands is available on Android via <a href="${ERRANDS_PLAY}" target="_blank" rel="noopener">Google Play</a>, with the iOS app coming soon. SUSKII Travel &amp; Tours is in development.`,
        }],
    },
];

/** Replaces phrases inside every string value of a JSON document (objects, arrays, nested). */
export function replaceInContent(value: unknown, from: string, to: string): unknown {
    if (typeof value === 'string') return value.includes(from) ? value.split(from).join(to) : value;
    if (Array.isArray(value)) return value.map((v) => replaceInContent(v, from, to));
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, replaceInContent(v, from, to)]));
    }
    return value;
}

export async function applyContentUpgrades(db: Db, upgrades: ContentUpgrade[] = CONTENT_UPGRADES): Promise<string[]> {
    const applied: string[] = [];
    for (const u of upgrades) {
        const row = await db.one<{ id: string; draft: unknown; published: unknown; status: string; version: number }>(
            `SELECT id, draft, published, status, version FROM cms_entries WHERE collection = 'section' AND key = $1 AND deleted_at IS NULL`, [u.sectionKey]);
        if (!row) continue;
        let draft = row.draft;
        let published = row.published;
        for (const r of u.replacements) {
            draft = replaceInContent(draft, r.from, r.to);
            published = published === null ? null : replaceInContent(published, r.from, r.to);
        }
        const draftChanged = JSON.stringify(draft) !== JSON.stringify(row.draft);
        const publishedChanged = JSON.stringify(published) !== JSON.stringify(row.published);
        if (!draftChanged && !publishedChanged) continue;
        await db.query(
            `UPDATE cms_entries SET draft = $2, published = $3, version = version + 1, updated_at = now()${publishedChanged ? ', published_at = now()' : ''} WHERE id = $1`,
            [row.id, JSON.stringify(draft), JSON.stringify(published)]);
        await db.query(`INSERT INTO cms_revisions (entry_id, version, status, data, note) VALUES ($1, $2, $3, $4, $5)`,
            [row.id, row.version + 1, row.status, JSON.stringify(draft), u.note]);
        applied.push(u.id);
    }
    return applied;
}
