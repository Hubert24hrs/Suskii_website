/**
 * Proves the Angular website renders the same pages as the legacy static site.
 * For each page it compares, after removing only Angular's own bookkeeping:
 *   - <head>: every title/meta/link tag (URLs resolved), and the JSON-LD as data
 *   - <body>: the full element tree — tag names, every attribute (URLs resolved), and all text
 * Usage: tsx scripts/check-parity.ts [legacyDir] [angularDir]   (exit code 1 on any difference)
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { load, type CheerioAPI } from 'cheerio';
import type { AnyNode, Element } from 'domhandler';

const ORIGIN = 'https://suskii-website.vercel.app';
export const PAGES: { legacy: string; angular: string; url: string }[] = [
    { legacy: 'index.html', angular: 'index.html', url: '/' },
    { legacy: 'privacy.html', angular: 'privacy.html', url: '/privacy.html' },
    { legacy: 'terms.html', angular: 'terms.html', url: '/terms.html' },
    { legacy: '404.html', angular: '404.html', url: '/404.html' },
];

const ANGULAR_ATTR = /^(ng-version|ng-server-context|ngh|ng-csp|ng-app-id|data-head|_nghost-.*|_ngcontent-.*|jsaction|data-cms.*|data-year|app-.*)$/;
const URL_ATTRS = new Set(['href', 'src', 'action', 'content']);
const WRAPPERS = /^(app-|router-outlet)/;

function resolveUrl(v: string, page: string, attr: string, tag: string): string {
    if (attr === 'content' && !/^(https?:)?\/\//.test(v) && !v.startsWith('/')) return v; // meta text, not a URL
    if (/^(mailto:|tel:|#|javascript:|data:)/.test(v)) return v;
    try { return new URL(v, ORIGIN + page).href; } catch { return v; }
}

function clean($: CheerioAPI): void {
    $('*').contents().filter((_, n) => n.type === 'comment').remove();
    // The footer year is the current year in both versions (the legacy script set it in the browser).
    $('.site-footer__bottom p span').each((_, el) => { if (/^\d{4}$/.test($(el).text().trim())) $(el).text('YEAR'); });
    $('script').not('[type="application/ld+json"]').remove();
    $('base, link[rel="modulepreload"], style[ng-app-id], script#ng-state').remove();
    $('link[rel="stylesheet"]').filter((_, el) => /(^|\/)styles-[A-Z0-9]+\.css$/.test($(el).attr('href') ?? '')).remove();
    // Unwrap Angular host elements that only exist for the framework (they have display: contents).
    let wrappers = $('*').filter((_, el) => WRAPPERS.test((el as Element).name));
    while (wrappers.length) {
        wrappers.each((_, el) => {
            if ((el as Element).name === 'router-outlet') $(el).remove();
            else $(el).replaceWith($(el).contents());
        });
        wrappers = $('*').filter((_, el) => WRAPPERS.test((el as Element).name));
    }
}

function attrsOf(el: Element, page: string): string {
    return Object.entries(el.attribs)
        .filter(([k]) => !ANGULAR_ATTR.test(k))
        .map(([k, v]) => {
            let val = v.replace(/&amp;/g, '&');
            if (k === 'class') val = val.split(/\s+/).filter(Boolean).sort().join(' ');
            if (URL_ATTRS.has(k)) val = resolveUrl(val, page, k, el.name);
            return `${k}=${JSON.stringify(val)}`;
        })
        .sort()
        .join(' ');
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Flattens a subtree into lines: "<tag attrs>" / "text" / "</tag>", ignoring whitespace-only text. */
function flatten($: CheerioAPI, root: AnyNode, page: string, out: string[] = [], depth = 0): string[] {
    // Adjacent text nodes render as one run of text (Angular may split text around control-flow blocks).
    let text = '';
    const flushText = () => {
        const t = norm(text);
        if (t) out.push(`${'  '.repeat(depth)}"${t}"`);
        text = '';
    };
    for (const node of ($(root).contents().toArray() as AnyNode[])) {
        if (node.type === 'text') {
            text += node.data;
            continue;
        }
        flushText();
        if (node.type === 'tag' || node.type === 'script' || node.type === 'style') {
            const el = node as Element;
            if (el.name === 'script' && el.attribs.type === 'application/ld+json') continue;
            out.push(`${'  '.repeat(depth)}<${el.name}${attrsOf(el, page) ? ` ${attrsOf(el, page)}` : ''}>`);
            flatten($, el, page, out, depth + 1);
        }
    }
    flushText();
    return out;
}

function headTags($: CheerioAPI, page: string): string[] {
    const tags: string[] = [];
    $('head').children().each((_, el) => {
        const e = el as Element;
        if (e.name === 'script') return;
        if (e.name === 'title') { tags.push(`title "${norm($(e).text())}"`); return; }
        tags.push(`<${e.name} ${attrsOf(e, page)}>`);
    });
    return tags.sort();
}

function jsonLd($: CheerioAPI): unknown[] {
    return $('script[type="application/ld+json"]').toArray().map((el) => JSON.parse($(el).text()));
}

const stable = (v: unknown): string => JSON.stringify(v, (_k, val) =>
    val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b))) : val);

export interface PageDiff { page: string; problems: string[] }

export function comparePage(legacyHtml: string, angularHtml: string, url: string): string[] {
    const a = load(legacyHtml);
    const b = load(angularHtml);
    clean(a); clean(b);
    const problems: string[] = [];
    const ha = headTags(a, url), hb = headTags(b, url);
    for (const t of ha) if (!hb.includes(t)) problems.push(`head: missing ${t}`);
    for (const t of hb) if (!ha.includes(t)) problems.push(`head: extra ${t}`);
    if (stable(jsonLd(a)) !== stable(jsonLd(b))) problems.push('head: JSON-LD differs');
    if (a('html').attr('lang') !== b('html').attr('lang')) problems.push('html lang differs');
    const fa = flatten(a, a('body')[0], url);
    const fb = flatten(b, b('body')[0], url);
    const n = Math.max(fa.length, fb.length);
    for (let i = 0; i < n && problems.length < 40; i++) {
        if (fa[i] !== fb[i]) {
            problems.push(`body line ${i + 1}:\n    legacy:  ${fa[i]?.trim() ?? '(end)'}\n    angular: ${fb[i]?.trim() ?? '(end)'}`);
            break; // later lines are shifted; the first difference is the useful one
        }
    }
    return problems;
}

export function checkParity(legacyDir: string, angularDir: string): PageDiff[] {
    return PAGES.map((p) => {
        const lf = join(legacyDir, p.legacy);
        const af = join(angularDir, p.angular);
        if (!existsSync(af)) return { page: p.url, problems: [`missing Angular page ${af}`] };
        return { page: p.url, problems: comparePage(readFileSync(lf, 'utf8'), readFileSync(af, 'utf8'), p.url) };
    });
}

/** Frozen output of the previous server-side renderer for edited CMS content, News and Careers. */
const SAMPLE_PAGES = ['index.html', 'news/index.html', 'news/launch/index.html', 'news/update/index.html', 'careers/index.html', 'careers/engineer/index.html', 'careers/designer/index.html'];

export async function checkCmsSamples(): Promise<PageDiff[]> {
    const { buildSite } = await import('./build-site.js');
    const { buildSiteData } = await import('../server/cms/site-data.js');
    const { stored, news, jobs } = JSON.parse(readFileSync('legacy/cms-samples/sample-data.json', 'utf8'));
    await buildSite({ data: buildSiteData(stored, news, jobs, { contactForm: true }) });
    return SAMPLE_PAGES.map((f) => {
        const url = `/${f.replace(/index\.html$/, '')}`;
        return { page: `${url} (CMS sample)`, problems: comparePage(readFileSync(join('legacy/cms-samples', f), 'utf8'), readFileSync(join('dist-angular/site', f), 'utf8'), url) };
    });
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/check-parity.ts')) {
    const samples = process.argv.includes('--cms-samples');
    const [legacyDir = 'legacy', angularDir = 'dist'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
    const results = samples ? await checkCmsSamples() : checkParity(legacyDir, angularDir);
    let failed = false;
    for (const r of results) {
        if (r.problems.length) { failed = true; console.log(`✗ ${r.page}\n  ${r.problems.join('\n  ')}`); }
        else console.log(`✓ ${r.page} identical`);
    }
    process.exit(failed ? 1 : 0);
}
