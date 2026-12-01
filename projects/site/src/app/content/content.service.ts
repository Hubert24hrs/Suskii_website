import { computed, inject, Injectable, signal } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import generated from '../../generated/site-data.json';

/** Mirrors server/cms/site-data.ts (SiteData). Generated before every build by scripts/export-site-data.ts. */
export interface ImageValue { url: string; alt: string; width?: number; height?: number }
export interface PublicItem { key: string; data: Record<string, any>; publishedAt: string | null }
export interface SiteData {
    content: Record<string, Record<string, any>>;
    news: PublicItem[];
    jobs: PublicItem[];
    flags: { contactForm: boolean; newsCount: number; jobsCount: number };
    preview?: { label: string; kind: 'section' | 'news' | 'job'; key: string };
}
/** A CMS-bound attribute: [template with {path} placeholders, original value used when a value is missing]. */
export type AttrBinding = readonly [string, string];

const TRAVEL_ICONS = ['plane', 'bed', 'car', 'bus', 'compass'];
const SOCIAL = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['linkedin', 'LinkedIn']] as const;

export function decodeEntities(s: string): string {
    return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/**
 * The website's CMS content. Templates read it through these helpers, which reproduce the legacy
 * data-cms marker rules exactly (text, inline HTML, attribute templates, lists, banners).
 */
@Injectable({ providedIn: 'root' })
export class ContentService {
    private readonly sanitizer = inject(DomSanitizer);
    private readonly html = new Map<string, SafeHtml>();
    readonly data = signal<SiteData>(generated as unknown as SiteData);
    readonly flags = computed(() => this.data().flags);
    readonly preview = computed(() => this.data().preview ?? null);

    /** Replaces the content (admin draft preview). */
    use(data: SiteData): void { this.data.set(data); }

    resolve(path: string): unknown {
        const parts = path.split('.');
        let cur: unknown = this.data().content[`${parts[0]}.${parts[1]}`];
        for (const p of parts.slice(2)) {
            if (cur === null || cur === undefined) return undefined;
            cur = (cur as Record<string, unknown>)[p];
        }
        return cur;
    }

    /** Plain text (always escaped by Angular). */
    t(path: string): string {
        const v = this.resolve(path);
        return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
    }

    /** Inline HTML that the server sanitised (strong, em, links). */
    inline(path: string): SafeHtml { return this.safe(String(this.resolve(path) ?? '')); }

    safe(html: unknown): SafeHtml {
        const s = String(html ?? '');
        let v = this.html.get(s);
        if (!v) { v = this.sanitizer.bypassSecurityTrustHtml(s); this.html.set(s, v); }
        return v;
    }

    list<T = any>(path: string): T[] {
        const v = this.resolve(path);
        return Array.isArray(v) ? (v as T[]) : [];
    }

    image(path: string): ImageValue | null {
        const v = this.resolve(path) as ImageValue | null | undefined;
        return v && v.url ? v : null;
    }

    social(): { key: string; label: string; url: string }[] {
        const s = (this.data().content['site.social'] ?? {}) as Record<string, string>;
        return SOCIAL.filter(([k]) => s[k]).map(([key, label]) => ({ key, label, url: s[key] }));
    }

    /** Attribute template such as "mailto:{site.contact.email}"; keeps the original value if any part is empty. */
    fmt(binding: AttrBinding): string {
        const [tpl, fallback] = binding;
        let missing = false;
        const out = tpl.replace(/\{([\w.]+)\}/g, (_m, p: string) => {
            const v = this.resolve(p);
            if (v === undefined || v === null || v === '') missing = true;
            return String(v ?? '');
        });
        return missing ? decodeEntities(fallback) : out;
    }

    travelIcon(i: number): string { return TRAVEL_ICONS[i % TRAVEL_ICONS.length]; }

    news(): PublicItem[] { return this.data().news; }
    jobs(): PublicItem[] { return this.data().jobs; }
    newsItem(key: string): PublicItem | undefined { return this.data().news.find((n) => n.key === key); }
    job(key: string): PublicItem | undefined { return this.data().jobs.find((j) => j.key === key); }
}
