import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../server/db.js';
import { applyContentUpgrades, CONTENT_UPGRADES, replaceInContent } from '../server/cms/upgrades.js';
import { SECTIONS } from '../server/cms/schema.js';
import { freshDb } from './helpers.js';

let db: Db;
const OLD_NOTE = CONTENT_UPGRADES[0].replacements[0].from;
const NEW_NOTE = CONTENT_UPGRADES[0].replacements[0].to;

beforeAll(async () => { db = await freshDb(); });

const entry = (key: string) => db.one<{ draft: any; published: any; version: number }>(`SELECT draft, published, version FROM cms_entries WHERE key = $1`, [key]);

describe('content upgrades', () => {
    it('the current defaults already contain the new copy (fresh installs need no upgrade)', () => {
        const json = JSON.stringify(SECTIONS.map((s) => s.defaults));
        for (const u of CONTENT_UPGRADES) for (const r of u.replacements) {
            expect(json).not.toContain(JSON.stringify(r.from).slice(1, -1));
            expect(json).toContain(JSON.stringify(r.to).slice(1, -1));
        }
    });

    it('replaces the old copy in published and draft content, once, with a revision', async () => {
        const before = await entry('platform.errands');
        const oldDoc = { ...before!.published, note: OLD_NOTE };
        await db.query(`UPDATE cms_entries SET draft = $2, published = $2 WHERE key = $1`, ['platform.errands', JSON.stringify(oldDoc)]);
        const faq = await entry('home.faq');
        const oldFaq = replaceInContent(faq!.published, CONTENT_UPGRADES[1].replacements[0].to, CONTENT_UPGRADES[1].replacements[0].from);
        await db.query(`UPDATE cms_entries SET draft = $2, published = $2 WHERE key = $1`, ['home.faq', JSON.stringify(oldFaq)]);

        expect(await applyContentUpgrades(db)).toEqual(['2026-12-errands-android', '2026-12-errands-android-faq']);
        const after = await entry('platform.errands');
        expect(after!.published.note).toBe(NEW_NOTE);
        expect(after!.draft.note).toBe(NEW_NOTE);
        expect(after!.version).toBe(before!.version + 1);
        expect(JSON.stringify((await entry('home.faq'))!.published)).toContain('com.suskiierrands.app');
        const rev = await db.one<{ note: string }>(`SELECT r.note FROM cms_revisions r JOIN cms_entries e ON e.id = r.entry_id WHERE e.key = 'platform.errands' ORDER BY r.created_at DESC, r.id DESC LIMIT 1`);
        expect(rev!.note).toMatch(/Google Play/);
        expect(await applyContentUpgrades(db)).toEqual([]);
    });

    it('never overwrites text an administrator has edited', async () => {
        const custom = { ...(await entry('platform.errands'))!.published, note: 'Our own wording, edited in the CMS.' };
        await db.query(`UPDATE cms_entries SET draft = $1, published = $1 WHERE key = 'platform.errands'`, [JSON.stringify(custom)]);
        expect(await applyContentUpgrades(db)).toEqual([]);
        expect((await entry('platform.errands'))!.published.note).toBe('Our own wording, edited in the CMS.');
    });
});
