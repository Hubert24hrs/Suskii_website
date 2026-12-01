import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkParity } from '../scripts/check-parity.js';

// These run against the built website: `npm test` builds it first (npm run build).
const built = existsSync('dist/index.html');

describe.skipIf(!built)('the Angular website (dist/)', () => {
    it('renders every legacy page identically: head tags, structured data, elements, attributes and text', () => {
        for (const r of checkParity('legacy', 'dist')) expect(r.problems, r.page).toEqual([]);
    });

    it('keeps every legacy URL', () => {
        for (const f of ['index.html', 'privacy.html', 'terms.html', '404.html', 'referral.html', 'robots.txt', 'sitemap.xml', 'site.webmanifest', 'favicon.ico', 'css/styles.css']) {
            expect(existsSync(join('dist', f)), f).toBe(true);
        }
        expect(existsSync('dist/privacy.html/index.html')).toBe(false); // flattened to the legacy file name
        expect(existsSync('dist/index.csr.html')).toBe(true); // shell for /cms-preview
    });

    it('produces valid HTML on every page', async () => {
        const { HtmlValidate } = await import('html-validate');
        const hv = new HtmlValidate(JSON.parse(readFileSync('.htmlvalidate.json', 'utf8')));
        const pages = readdirSync('dist').filter((f) => f.endsWith('.html') && f !== 'index.csr.html' && f !== 'referral.html');
        for (const page of pages) {
            const report = await hv.validateString(readFileSync(join('dist', page), 'utf8'));
            const messages = report.results.flatMap((r) => r.messages.map((m) => `${m.ruleId}: ${m.message} (line ${m.line})`));
            expect(messages, page).toEqual([]);
        }
    });

    it('ships the SUSKII Errands Google Play link where Errands appears', () => {
        const html = readFileSync('dist/index.html', 'utf8');
        expect(html.match(/play\.google\.com\/store\/apps\/details\?id=com\.suskiierrands\.app/g)!.length).toBeGreaterThanOrEqual(4);
        expect(html).toContain('"name": "SUSKII Errands"');
        expect(html).not.toMatch(/Errands <em>Coming soon<\/em>/);
    });
});
