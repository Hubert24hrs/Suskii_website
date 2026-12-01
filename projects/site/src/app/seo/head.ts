import { DOCUMENT, inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ContentService } from '../content/content.service';

/** One page's <head> tags. `cms`/`binds` name CMS paths that override the static value. */
export type HeadEntry =
    | { tag: 'title'; text: string; cms: string | null }
    | { tag: 'jsonld'; json: any; cms: boolean }
    | { tag: string; attrs: Record<string, string>; binds?: Record<string, string> };
export type HeadSpec = HeadEntry[];

const SOCIAL_KEYS = ['facebook', 'instagram', 'tiktok', 'linkedin'];

/** Writes page-specific <head> tags during pre-rendering, and keeps them in sync in the browser. */
@Injectable({ providedIn: 'root' })
export class HeadService {
    private readonly doc = inject(DOCUMENT);
    private readonly title = inject(Title);
    private readonly content = inject(ContentService);

    apply(spec: HeadSpec): void {
        const head = this.doc.head;
        head.querySelectorAll('[data-head]').forEach((el) => el.remove());
        for (const e of spec) {
            if (e.tag === 'title') {
                const t = e as Extract<HeadEntry, { tag: 'title' }>;
                this.title.setTitle(t.cms ? this.content.t(t.cms) || t.text : t.text);
                continue;
            }
            if (e.tag === 'jsonld') {
                const j = e as Extract<HeadEntry, { tag: 'jsonld' }>;
                const script = this.doc.createElement('script');
                script.setAttribute('type', 'application/ld+json');
                script.setAttribute('data-head', '');
                script.textContent = JSON.stringify(j.cms ? this.withCms(j.json) : j.json, null, 2);
                head.appendChild(script);
                continue;
            }
            const m = e as Extract<HeadEntry, { attrs: Record<string, string> }>;
            const el = this.doc.createElement(m.tag);
            for (const [k, v] of Object.entries(m.attrs)) el.setAttribute(k, v);
            for (const [k, tpl] of Object.entries(m.binds ?? {})) el.setAttribute(k, this.content.fmt([tpl, m.attrs[k] ?? '']));
            el.setAttribute('data-head', '');
            head.appendChild(el);
        }
        if (this.content.preview() && !head.querySelector('meta[name="robots"][data-head]')) {
            const robots = this.doc.createElement('meta');
            robots.setAttribute('name', 'robots');
            robots.setAttribute('content', 'noindex, nofollow');
            robots.setAttribute('data-head', '');
            head.appendChild(robots);
        }
    }

    /** Same rules as the legacy renderer: the organisation's email and social profiles come from the CMS. */
    private withCms(json: any): any {
        const data = structuredClone(json);
        const org = (data['@graph'] ?? []).find((n: any) => n['@type'] === 'Organization');
        if (org) {
            const email = this.content.t('site.contact.email');
            if (email) org.email = email;
            const social = (this.content.data().content['site.social'] ?? {}) as Record<string, string>;
            org.sameAs = SOCIAL_KEYS.map((k) => social[k]).filter(Boolean);
        }
        return data;
    }
}
