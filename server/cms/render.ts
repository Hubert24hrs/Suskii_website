/**
 * CMS content helpers shared by the build, the dev server and the admin preview. The Angular website
 * (projects/site) renders this content; see server/cms/site-data.ts.
 */
import { SECTIONS } from './schema.js';

export type SiteContent = Record<string, Record<string, unknown>>;

export function defaultContent(): SiteContent {
    return Object.fromEntries(SECTIONS.map((s) => [s.key, structuredClone(s.defaults)]));
}

/** Merges stored content over defaults section by section. */
export function mergeContent(stored: SiteContent): SiteContent {
    const out = defaultContent();
    for (const [k, v] of Object.entries(stored)) if (out[k]) out[k] = { ...out[k], ...v };
    return out;
}

export const esc = (s: unknown): string =>
    String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function resolvePath(content: SiteContent, path: string): unknown {
    const parts = path.split('.');
    let cur: unknown = content[`${parts[0]}.${parts[1]}`];
    for (const p of parts.slice(2)) {
        if (cur === null || cur === undefined) return undefined;
        cur = (cur as Record<string, unknown>)[p];
    }
    return cur;
}
