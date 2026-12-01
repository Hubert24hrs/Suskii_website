import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';

// Loaded with require(): importing sharp through Playwright's ESM loader trips a Node 22 module-cycle bug
// ("Unexpected module status 3" in semver).
const sharp = createRequire(import.meta.url)('sharp') as typeof import('sharp').default;

/**
 * The Angular website must behave and look exactly like the legacy static site.
 * The dev server serves the legacy reference pages at /__legacy/… (see legacy/README.md).
 * The e2e server has a database, so the Angular homepage also shows the contact form, which the
 * legacy no-database page does not; that form is removed before comparing screenshots (its markup is
 * covered by `npm run test:parity`).
 */
const PAGES = [
    { name: 'home', legacy: '/__legacy/index.html', angular: '/' },
    { name: 'privacy', legacy: '/__legacy/privacy.html', angular: '/privacy.html' },
    { name: 'terms', legacy: '/__legacy/terms.html', angular: '/terms.html' },
    { name: '404', legacy: '/__legacy/404.html', angular: '/404.html' },
];
const TARGETS = { legacy: '/__legacy/index.html', angular: '/' } as const;

async function ready(page: Page): Promise<void> {
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
}

/** Captures the interactive state legacy and Angular must agree on. */
async function behaviour(page: Page, url: string) {
    const out: Record<string, unknown> = {};
    await page.goto(url);
    await ready(page);
    await page.waitForTimeout(300);
    out['header at top'] = await page.locator('#site-header').getAttribute('class');
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(400);
    out['header scrolled'] = await page.locator('#site-header').getAttribute('class');

    // Desktop platforms menu: click opens, Escape closes and returns focus, outside click closes.
    await page.evaluate(() => window.scrollTo(0, 0));
    const trigger = page.locator('.primary-nav__trigger');
    await trigger.click();
    out['menu after click'] = [await trigger.getAttribute('aria-expanded'), await page.locator('.has-menu').getAttribute('class')];
    await page.keyboard.press('Escape');
    out['menu after escape'] = [await trigger.getAttribute('aria-expanded'), await page.evaluate(() => document.activeElement?.className)];
    await trigger.click();
    await page.mouse.click(5, 600);
    out['menu after outside click'] = await trigger.getAttribute('aria-expanded');

    // Scroll reveal: a below-the-fold element is hidden until scrolled into view.
    const faq = page.locator('.faq__list.reveal');
    out['reveal before'] = (await faq.getAttribute('class'))?.includes('is-visible');
    await faq.scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    out['reveal after'] = (await faq.getAttribute('class'))?.includes('is-visible');

    // Active-section highlight and decorative-animation pausing.
    await page.locator('#about').scrollIntoViewIfNeeded();
    await page.evaluate(() => document.querySelector('#about')!.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(500);
    out['active link'] = await page.locator('.primary-nav__link.is-active').getAttribute('href').catch(() => null);
    out['hero paused offscreen'] = await page.locator('.hero__visual').getAttribute('class');

    // Anchor jumps render every section first.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('.primary-nav__link[href="#contact"]').click();
    await page.waitForTimeout(300);
    out['cv-done after anchor'] = await page.evaluate(() => document.documentElement.classList.contains('cv-done'));
    return out;
}

async function mobileBehaviour(page: Page, url: string) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url);
    await ready(page);
    const toggle = page.locator('.menu-toggle');
    const out: Record<string, unknown> = {};
    await toggle.click();
    out['open'] = [await toggle.getAttribute('aria-expanded'), await toggle.getAttribute('aria-label'), await page.locator('#mobile-nav').isVisible(),
        await page.evaluate(() => document.documentElement.style.overflow), (await page.locator('#site-header').getAttribute('class'))?.includes('is-open')];
    await page.locator('#mobile-nav a[href="#errands"]').click();
    await page.waitForTimeout(200);
    out['closed by link'] = [await toggle.getAttribute('aria-expanded'), await page.locator('#mobile-nav').isVisible(), await page.evaluate(() => document.documentElement.style.overflow)];
    await toggle.click();
    await page.keyboard.press('Escape');
    out['closed by escape'] = [await toggle.getAttribute('aria-expanded'), await page.locator('#mobile-nav').isVisible()];
    return out;
}

test.describe('Angular website behaves like the legacy site', () => {
    test('desktop interactions', async ({ page }) => {
        await page.setViewportSize({ width: 1366, height: 900 });
        const legacy = await behaviour(page, TARGETS.legacy);
        const angular = await behaviour(page, TARGETS.angular);
        expect(angular).toEqual(legacy);
        expect(legacy['menu after click']).toEqual(['true', expect.stringContaining('is-open')]);
        expect(legacy['reveal after']).toBe(true);
    });

    test('mobile drawer', async ({ page }) => {
        const legacy = await mobileBehaviour(page, TARGETS.legacy);
        const angular = await mobileBehaviour(page, TARGETS.angular);
        expect(angular).toEqual(legacy);
        expect(legacy['open']).toEqual(['true', 'Close menu', true, 'hidden', true]);
    });

    test('no console errors or hydration warnings on any page', async ({ page }) => {
        const problems: string[] = [];
        page.on('console', (m) => { if (m.type() === 'error' || /NG0\d+|hydrat/i.test(m.text())) problems.push(`${m.type()}: ${m.text()}`); });
        page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
        for (const p of PAGES) {
            await page.goto(p.angular);
            await ready(page);
        }
        expect(problems.filter((p) => !/404 \(Not Found\)/.test(p) && !p.includes('/404.html'))).toEqual([]);
    });
});

async function screenshot(page: Page, url: string, stripForm: boolean): Promise<Buffer> {
    await page.goto(url);
    await ready(page);
    await page.evaluate((strip) => {
        // Make every section render and every reveal visible, so the full page can be compared.
        document.documentElement.classList.add('cv-done');
        document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'));
        if (strip) document.querySelector('[data-contact-form]')?.remove();
        // The footer year is set at runtime in both versions; keep it fixed for the comparison.
        document.querySelectorAll('.site-footer__bottom p span').forEach((el) => { el.textContent = '2026'; });
    }, stripForm);
    await page.waitForTimeout(400);
    return page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
}

async function diffRatio(a: Buffer, b: Buffer): Promise<{ ratio: number; sizes: string }> {
    const [ia, ib] = await Promise.all([sharp(a).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true })]);
    const sizes = `${ia.info.width}x${ia.info.height} vs ${ib.info.width}x${ib.info.height}`;
    if (ia.info.width !== ib.info.width || ia.info.height !== ib.info.height) return { ratio: 1, sizes };
    let differing = 0;
    for (let i = 0; i < ia.data.length; i += 4) {
        if (Math.abs(ia.data[i] - ib.data[i]) > 24 || Math.abs(ia.data[i + 1] - ib.data[i + 1]) > 24 || Math.abs(ia.data[i + 2] - ib.data[i + 2]) > 24) differing++;
    }
    return { ratio: differing / (ia.data.length / 4), sizes };
}

for (const viewport of [{ name: 'desktop', width: 1366, height: 900 }, { name: 'phone', width: 390, height: 844 }]) {
    test.describe(`Angular website looks identical (${viewport.name})`, () => {
        test.use({ viewport: { width: viewport.width, height: viewport.height }, reducedMotion: 'reduce' });
        for (const p of PAGES) {
            test(p.name, async ({ page }, info) => {
                const legacy = await screenshot(page, p.legacy, false);
                const angular = await screenshot(page, p.angular, true);
                const { ratio, sizes } = await diffRatio(legacy, angular);
                if (ratio > 0) {
                    await info.attach('legacy.png', { body: legacy, contentType: 'image/png' });
                    await info.attach('angular.png', { body: angular, contentType: 'image/png' });
                }
                // Identical apart from anti-aliasing noise: under 0.1% of pixels may differ.
                expect(ratio, `${p.name}: ${(ratio * 100).toFixed(3)}% of pixels differ (${sizes})`).toBeLessThan(0.001);
            });
        }
    });
}
