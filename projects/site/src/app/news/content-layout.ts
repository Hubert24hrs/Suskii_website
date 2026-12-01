import { Component, inject } from '@angular/core';
import { ContentService } from '../content/content.service';
import type { HeadSpec } from '../seo/head';

export const ORIGIN = 'https://suskii-website.vercel.app';

export function formatDate(d: unknown): string {
    if (!d) return '';
    const date = new Date(String(d));
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** Head tags for News and Careers pages (same set as the legacy server-rendered pages). */
export function contentHead(o: { title: string; description: string; path: string; image?: string; preview?: boolean }): HeadSpec {
    const url = `${ORIGIN}${o.path}`;
    return [
        { tag: 'title', text: `${o.title} — SUSKII`, cms: null },
        { tag: 'meta', attrs: { name: 'description', content: o.description } },
        { tag: 'meta', attrs: { name: 'theme-color', content: '#0A0F24' } },
        o.preview ? { tag: 'meta', attrs: { name: 'robots', content: 'noindex, nofollow' } } : { tag: 'link', attrs: { rel: 'canonical', href: url } },
        { tag: 'meta', attrs: { property: 'og:type', content: o.path.split('/').filter(Boolean).length > 1 ? 'article' : 'website' } },
        { tag: 'meta', attrs: { property: 'og:site_name', content: 'SUSKII' } },
        { tag: 'meta', attrs: { property: 'og:title', content: o.title } },
        { tag: 'meta', attrs: { property: 'og:description', content: o.description } },
        { tag: 'meta', attrs: { property: 'og:url', content: url } },
        { tag: 'meta', attrs: { property: 'og:image', content: o.image ?? `${ORIGIN}/assets/og/suskii-ecosystem.png` } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        { tag: 'link', attrs: { rel: 'icon', href: '/assets/brand/favicon-32.png', type: 'image/png', sizes: '32x32' } },
        { tag: 'link', attrs: { rel: 'icon', href: '/favicon.ico', sizes: 'any' } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/assets/images/apple-touch-icon.png' } },
    ];
}

/** Header, footer and preview bar shared by the News and Careers pages. */
@Component({
    selector: 'app-content-layout',
    template: `
    <svg class="sprite" aria-hidden="true" focusable="false">
        <symbol id="i-arrow" viewBox="0 0 24 24"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></symbol>
    </svg>
    <a class="skip-link" href="#main">Skip to content</a>
    @if (c.preview()) {<div class="cms-preview-bar" role="status">Preview · {{ c.preview()!.label }} · not published</div>}
    <header class="site-header site-header--solid" id="site-header">
        <div class="container site-header__inner">
            <a class="brand" href="/" aria-label="SUSKII home">
                <img class="brand__mark" src="/assets/brand/suskii-logo-sm.webp" alt="" width="99" height="112">
                <span class="brand__word">SUSKII</span>
            </a>
            <a class="btn btn--dark btn--sm site-header__end" href="/#platforms">Our Platforms</a>
        </div>
    </header>
    <main id="main" class="legal content-page">
        <div class="container">
<ng-content />
        </div>
    </main>
    <footer class="site-footer site-footer--compact">
        <div class="container">
            <div class="site-footer__bottom">
                <p>© <span>{{ year }}</span> SUSKII. All rights reserved.</p>
                <ul class="site-footer__legal">
                    <li><a href="/">Home</a></li>
                    <li><a href="/news/">News</a></li>
                    <li><a href="/careers/">Careers</a></li>
                    <li><a href="/privacy.html">Privacy Policy</a></li>
                    <li><a href="/terms.html">Terms of Service</a></li>
                </ul>
            </div>
        </div>
    </footer>`,
})
export class ContentLayout {
    protected readonly c = inject(ContentService);
    protected readonly year = new Date().getFullYear();
}
