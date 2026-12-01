# SUSKII — Corporate Ecosystem Website

The corporate website for **SUSKII**, the parent brand of three independent digital platforms:

| Platform | Category | Status | Website | Android | iOS |
|---|---|---|---|---|---|
| **SUSKII Marketplace** | Online P2P marketplace | Live | [suskii.com](https://suskii.com/) | [Google Play](https://play.google.com/store/apps/details?id=com.plugz.suskii.app&hl=en_AU) | Coming soon |
| **SUSKII Errands** | Services marketplace | Live (Android) | Not public yet | [Google Play](https://play.google.com/store/apps/details?id=com.suskiierrands.app) | Coming soon |
| **SUSKII Travel & Tours** | Travel and tourism | In development | Not public yet | In development | In development |

Only verified URLs are linked. Anything not publicly available is shown as **Coming soon** or **In development**, never as a live link.

**Live:** https://suskii-website.vercel.app (site) and https://suskii-website.vercel.app/admin (central admin and CMS, active since 2026-11-06). Changes are listed in [CHANGELOG.md](CHANGELOG.md). Contributors, and AI assistants, should read [CLAUDE.md](CLAUDE.md) first.

## Stack

Since v4 the site and the admin are built with **Angular 21** and deployed on Vercel.

- **Public site** (`projects/site`): every page is pre-rendered to static HTML at build time, then hydrated in the browser. The URLs, markup, CSS, SEO tags and behaviour are identical to the previous static site, which is kept in `legacy/` as the reference; `npm run test:parity` and the Playwright parity tests prove it.
- **Central admin and CMS** at `/admin` (`projects/admin`): an Angular single-page app, backed by one TypeScript Vercel Function (`api/`) and PostgreSQL.
- Published CMS content is exported to JSON and pre-rendered into the pages at build time. With no database configured, the built-in content is used, so the site never depends on the admin.

| Guide | Covers |
|---|---|
| [docs/ADMIN.md](docs/ADMIN.md) | Admin pages, roles, CMS workflow, data rules, security measures, tests |
| [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) | Connecting Marketplace, Errands and Travel & Tours: API contract, webhooks, and what each platform team must provide |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Database, environment variables, first administrator, cron, domain, backups, current production status |
| [CLAUDE.md](CLAUDE.md) | Commands, architecture, project rules and Vercel pitfalls, in one page |
| [CHANGELOG.md](CHANGELOG.md) | What changed, release by release |

```
projects/site/        Angular website. Pages: / (hero, ecosystem, platforms, why, about, FAQ, partners, contact,
                      footer), /privacy.html, /terms.html, /404.html, /news/…, /careers/…. Header state, platforms
                      menu, mobile drawer, scroll reveal and active-section nav live in app/behaviors and app/home.
projects/admin/       Angular central admin (see projects/admin/README.md)
legacy/               The previous static pages and js/main.js: the reference the parity tests compare against
referral.html         Legacy URL; forwards to https://suskii.com/referral, keeping the query string
css/styles.css        The full design system: tokens, components, sections, motion, responsive rules
assets/brand/         Official SUSKII logo (transparent PNG/WebP), favicon and app icons
assets/img/           Optimised WebP images used by the page mockups
assets/og/            Open Graph / social share image (1200×630)
assets/partners/      Partner logos (My Eya Homes, Eya Autos)
assets/images/        Apple touch icon
favicon.ico, site.webmanifest, robots.txt, sitemap.xml
scripts/check-site.mjs  Zero-dependency site validator (see Testing)
vercel.json           Build, function, cron, routes (rewrites, 404), security headers and asset caching
api/, server/, db/    Admin API, CMS, integrations, reporting; SQL migrations
scripts/*.ts          build-site (exports CMS data, builds both Angular apps into dist/), check-parity,
                      dev-server, migrate, create-admin
tests/, e2e/          Vitest (in-memory PostgreSQL) and Playwright tests
```

Every section and link works without JavaScript, because every page is pre-rendered. JavaScript only adds motion and menu behaviour, and it respects `prefers-reduced-motion`.

## Design system

- **Parent brand:** the official SUSKII logo (`assets/brand/suskii-logo.*`) on a deep ink `#0A0F24` / white palette.
- **Platform identities**, set as CSS custom properties on each `.platform--*` block:
  - Marketplace: orange (`--c-market`, from the original SUSKII brand colour)
  - Errands: teal (`--c-errands`)
  - Travel & Tours: indigo/sky on a dark stage (`--c-travel`)
- **Type:** [Geist](https://github.com/vercel/geist-font) variable font, self-hosted in `assets/fonts/` (latin + latin-ext, preloaded, `font-display: swap`; SIL OFL, see `assets/fonts/OFL.txt`).
- **Reusable components:** `.btn`, `.status` (`--live` / `--soon` / `--dev`), `.app-tile`, `.store-badge` (`--soon`, `--light`, `--glass`), `.feature-list`, `.platform`, `.bento__tile`, `.contact-card`.

The store badges are styled to match the official artwork. If brand guidelines require Google's and Apple's official badge images, drop those images into the `.store-badge` links.

## Updating platform links

When SUSKII Travel & Tours launches, or an iOS app (Marketplace, Errands) goes live:

1. Swap the relevant `<span class="store-badge … store-badge--soon">` for an `<a class="store-badge" href="…" target="_blank" rel="noopener">`, and change the `status--soon` / `status--dev` pill to `status--live`. Places to update: the platform showcase, the footer "Get the apps" column, the FAQ (a CMS default in `server/cms/schema.ts`) and the JSON-LD in `projects/site/src/app/seo/`. Make the same change in `legacy/index.html` so the parity tests keep passing.
2. Add each new URL to `VERIFIED_URLS` in `scripts/check-site.mjs`. The check fails on any external link that isn't on that list, which keeps invented links out of the site.
3. Run `npm test && npm run test:links`.

## Partners

A **Partners** section, placed right after the FAQ, links to SUSKII's partners: **My Eya Homes** (https://myeyahomes.com/) and **Eya Autos** (https://eyaautos.com/). Logos live in `assets/partners/`. Neither domain resolved when the links were added, so `scripts/check-site.mjs` lists them in `NOT_YET_LIVE`. That makes `npm run test:links` warn about them instead of failing. Remove them from that set once the sites are up.

## Local development

```bash
npm install
npm run dev          # builds site + admin and serves them at http://localhost:5173 (embedded PostgreSQL in .data/)
ADMIN_EMAIL=me@suskii.test ADMIN_NAME="Me" npm run admin:create   # first local administrator (prints a one-time password)
npm run dev:site     # Angular dev server for the site, with live reload (built-in content)
npm run dev:admin    # Angular dev server for the admin, with live reload (proxies /api to npm run dev)
```

Node 22.17 or later is enough locally (Angular 21). When you change `css/styles.css`, bump the `?v=` query in `projects/site/src/index.html`, `projects/admin/src/index.html` and the `legacy/` pages. Vercel caches `/css` for 7 days; Angular's own bundles have content hashes.

## Testing

```bash
npm test             # build, site checks (anchors, verified URLs, alt text, JSON-LD), parity with legacy/, Vitest
npm run test:parity  # the pre-rendered Angular pages must equal the legacy pages (head, JSON-LD, body markup)
npm run test:e2e     # Playwright: admin flows, CMS publishing, contact form, mobile, and behaviour and pixel
                     # parity between the Angular site and the legacy site
npm run test:links   # site checks plus a live request to every external URL
npm run typecheck    # TypeScript (strict)
npm run lint         # html-validate on every built page
npm run audit:deps   # npm audit of production dependencies
```

## SEO

- Per-page `<title>`, meta description, canonical URL, Open Graph and Twitter card tags
- JSON-LD `@graph` with `Organization` (contact, office address, social profiles, brands), `WebSite` and `MobileApplication` (Marketplace and Errands Android apps)
- `sitemap.xml`, `robots.txt` and `site.webmanifest`
- Canonical and OG URLs use the current production origin, `https://suskii-website.vercel.app`. If the site moves to a custom domain, search-and-replace that origin in `projects/site`, `legacy/`, `server/cms`, `sitemap.xml`, `robots.txt` and `SITE_ORIGIN` in `scripts/check-site.mjs`.

## Deployment (Vercel)

The project is linked to Vercel (project `suskii-website`); pushing to `main` deploys production. The build command is `npm run build`, which writes `dist/`. The API is a single Node function (`api/index.ts`). If the database is ever unavailable, the build pre-renders the built-in content, so the public site never depends on the admin. Production has a Neon database, Blob storage and the admin secrets configured; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#current-production-status).

```bash
vercel          # preview deployment
vercel --prod   # production
```

Pushing to the connected Git branch also deploys, if Git integration is enabled on the Vercel project.
