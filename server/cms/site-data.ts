/**
 * The data the Angular website renders: CMS sections merged over their defaults, published News and
 * Careers entries, and feature flags. Inline and rich HTML is sanitised here, on the server, so the
 * browser can insert it as trusted markup. Used by the build (pre-rendering), the dev server and the
 * admin's draft preview, so all three render exactly the same thing.
 */
import type { Db } from '../db.js';
import { sanitizeInline, sanitizeRich } from './content.js';
import { mergeContent, type SiteContent } from './render.js';
import { SECTIONS, type FieldDef } from './schema.js';
import { draftSiteContent, getEntry, publishedCollection, publishedSiteContent } from './service.js';

export interface PublicItem { key: string; data: Record<string, unknown>; publishedAt: string | null }

export interface SiteData {
    content: SiteContent;
    news: PublicItem[];
    jobs: PublicItem[];
    flags: { contactForm: boolean; newsCount: number; jobsCount: number };
    /** Set only for admin previews of unpublished content. */
    preview?: { label: string; kind: 'section' | 'news' | 'job'; key: string };
}

function sanitizeFields(fields: FieldDef[], value: Record<string, unknown>): Record<string, unknown> {
    const out = { ...value };
    for (const f of fields) {
        const v = out[f.key];
        if (f.type === 'inline' && typeof v === 'string') out[f.key] = sanitizeInline(v);
        else if (f.type === 'richtext' && typeof v === 'string') out[f.key] = sanitizeRich(v);
        else if (f.type === 'list' && Array.isArray(v)) out[f.key] = v.map((it) => (it && typeof it === 'object' ? sanitizeFields(f.item ?? [], it as Record<string, unknown>) : it));
    }
    return out;
}

function sanitizeContent(content: SiteContent): SiteContent {
    const out: SiteContent = {};
    for (const [key, value] of Object.entries(content)) {
        const def = SECTIONS.find((s) => s.key === key);
        out[key] = def ? sanitizeFields(def.fields, value) : value;
    }
    return out;
}

const item = (key: string, data: Record<string, unknown>, publishedAt: Date | string | null): PublicItem => ({
    key,
    data: { ...data, body: sanitizeRich(String(data.body ?? '')) },
    publishedAt: publishedAt ? new Date(publishedAt).toISOString() : null,
});

export function buildSiteData(stored: SiteContent, news: PublicItem[], jobs: PublicItem[], opts: { contactForm: boolean }): SiteData {
    // Article and job bodies are always sanitised here too, whatever the caller passed in.
    const clean = (list: PublicItem[]) => list.map((x) => item(x.key, x.data, x.publishedAt));
    news = clean(news);
    jobs = clean(jobs);
    return {
        content: sanitizeContent(mergeContent(stored)),
        news,
        jobs,
        flags: { contactForm: opts.contactForm, newsCount: news.length, jobsCount: jobs.length },
    };
}

/** The website exactly as it is when no database is configured: defaults, no forms, no News/Careers. */
export function defaultSiteData(): SiteData {
    return buildSiteData({}, [], [], { contactForm: false });
}

export async function publishedSiteData(db: Db): Promise<SiteData> {
    const news = (await publishedCollection(db, 'news')).map((n) => item(n.key, n.data, n.published_at));
    const jobs = (await publishedCollection(db, 'job')).map((j) => item(j.key, j.data, j.published_at));
    return buildSiteData(await publishedSiteContent(db), news, jobs, { contactForm: true });
}

/** Published site with one entry's draft applied, for the admin preview. */
export async function previewSiteData(db: Db, entryId: string): Promise<SiteData> {
    const entry = await getEntry(db, entryId);
    const base = await publishedSiteData(db);
    if (entry.collection === 'section') {
        const data = buildSiteData(await draftSiteContent(db, entry.id), base.news, base.jobs, { contactForm: true });
        return { ...data, preview: { label: entry.title, kind: 'section', key: entry.key } };
    }
    const draft = item(entry.key, entry.draft, new Date());
    const list = (entry.collection === 'news' ? base.news : base.jobs).filter((x) => x.key !== entry.key);
    const merged = [draft, ...list];
    return {
        ...base,
        ...(entry.collection === 'news' ? { news: merged } : { jobs: merged }),
        preview: { label: entry.title, kind: entry.collection, key: entry.key },
    };
}

export { getEntry };
