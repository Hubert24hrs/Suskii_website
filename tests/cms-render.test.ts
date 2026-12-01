import { describe, expect, it } from 'vitest';
import { defaultContent } from '../server/cms/render.js';
import { buildSiteData, defaultSiteData } from '../server/cms/site-data.js';
import { sanitizeInline, sanitizeRich, validateContent } from '../server/cms/content.js';
import { COLLECTION_FIELDS, SECTIONS } from '../server/cms/schema.js';

describe('site data rendered by the Angular website', () => {
    it('without a database it is exactly the built-in content, with no forms and no News/Careers', () => {
        const d = defaultSiteData();
        expect(d.content).toEqual(buildSiteData({}, [], [], { contactForm: false }).content);
        expect(Object.keys(d.content).sort()).toEqual(Object.keys(defaultContent()).sort());
        expect(d.flags).toEqual({ contactForm: false, newsCount: 0, jobsCount: 0 });
        expect(d.news).toEqual([]);
    });

    it('sanitises inline and rich HTML on the server, so the browser can trust it', () => {
        const faq = defaultContent()['home.faq'] as { items: { question: string; answer: string }[] };
        const d = buildSiteData({
            'home.faq': { ...faq, items: [{ question: 'Q <b>?</b>', answer: 'Hi <img src=x onerror="y()"><script>alert(1)</script><a href="javascript:alert(1)">x</a>' }] },
            'platform.travel_tour': { notice: 'Not yet <strong>available</strong><iframe src="https://evil"></iframe>' },
        }, [{ key: 'a', data: { title: 'T', body: '<p onclick="x()">ok</p><script>bad()</script>' }, publishedAt: null }], [], { contactForm: true });
        const answer = (d.content['home.faq'] as any).items[0].answer as string;
        expect(answer).not.toMatch(/onerror|<script|<img|javascript:/i);
        const notice = (d.content['platform.travel_tour'] as any).notice as string;
        expect(notice.startsWith('Not yet <strong>available</strong>')).toBe(true);
        expect(notice).not.toContain('<iframe'); // disallowed inline tags are escaped into harmless text
        expect((d.content['home.faq'] as any).items[0].question).toBe('Q <b>?</b>'); // plain text: escaped by Angular, never parsed
        expect(d.news[0].data.body).toBe('<p>ok</p>');
        expect(d.flags).toEqual({ contactForm: true, newsCount: 1, jobsCount: 0 });
    });

    it('keeps edited content and fills new fields from defaults', () => {
        const d = buildSiteData({ 'home.hero': { eyebrow: 'Edited' } }, [], [], { contactForm: true });
        expect((d.content['home.hero'] as any).eyebrow).toBe('Edited');
        expect((d.content['home.hero'] as any).lead).toBe((defaultContent()['home.hero'] as any).lead);
    });

    it('every section default passes its own validation (editors can save the current content)', () => {
        for (const s of SECTIONS) expect(() => validateContent(s.fields, s.defaults), s.key).not.toThrow();
    });
});

describe('content sanitisation', () => {
    it('strips scripts, event handlers and javascript: URLs from rich text', () => {
        const out = sanitizeRich('<p onclick="x()">Hi <a href="javascript:alert(1)">x</a><script>alert(1)</script><img src="https://a.example/x.png" onerror="y()"><iframe src="https://evil"></iframe></p>');
        expect(out).not.toMatch(/onclick|onerror|javascript:|<script|<iframe/i);
        expect(out).toContain('<p>Hi');
        expect(out).toContain('loading="lazy"');
    });

    it('limits inline fields to a tiny allowlist and opens external links safely', () => {
        const out = sanitizeInline('<strong>Bold</strong> <img src=x> <a href="https://suskii.com">link</a>');
        expect(out).toContain('<strong>Bold</strong>');
        expect(out).not.toContain('<img');
        expect(out).toContain('rel="noopener"');
    });

    it('rejects unsafe URLs and enforces limits', () => {
        const seo = SECTIONS.find((s) => s.key === 'site.social')!;
        expect(() => validateContent(seo.fields, { ...seo.defaults, facebook: 'javascript:alert(1)' })).toThrow();
        expect(() => validateContent(seo.fields, { ...seo.defaults, facebook: 'http://insecure.example' })).toThrow(/https/);
        expect(() => validateContent(COLLECTION_FIELDS.news, { title: 'x'.repeat(500), summary: 's', body: '<p>b</p>', date: '2026-01-01' })).toThrow(/at most/);
    });

    it('drops unknown fields', () => {
        const out = validateContent(COLLECTION_FIELDS.news, { title: 'T', summary: 'S', body: '<p>B</p>', date: '2026-01-02', evil: 'x' });
        expect(out).not.toHaveProperty('evil');
    });
});
