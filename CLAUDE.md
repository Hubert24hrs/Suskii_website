# CLAUDE.md — working on the SUSKII website

The SUSKII corporate site (`https://suskii-website.vercel.app`) plus a central admin and CMS at `/admin`.

- **Public site (Angular 21, `projects/site`):** every page is pre-rendered to static HTML at build time and hydrated in the browser. Same URLs, markup, CSS and behaviour as the legacy static site, which is kept in `legacy/` as the reference.
- **Admin (Angular 21, `projects/admin`):** a single-page app at `/admin`, served by one TypeScript Vercel Function (`api/index.ts` → `server/`), on PostgreSQL (Neon in production).
- Angular **21** (LTS) is deliberate: Angular 22 needs Node ≥ 22.22, and the owner's machine has Node 22.17. Vercel runs Node 24.

The admin is live and active as of 2026-11-06. See [Current production state](#current-production-state).

## Commands

```bash
npm install
npm run dev            # builds site + admin, serves them with the API at http://localhost:5173 (PGlite in .data/pglite);
                       #   publishing in the CMS rebuilds the site in the background (~30 s), like production
npm run dev:site       # Angular dev server for the site (live reload; built-in content, no CMS)
npm run dev:admin      # Angular dev server for the admin (live reload; proxies /api to npm run dev)
npm run admin:create   # ADMIN_EMAIL=… ADMIN_NAME=… [ADMIN_PASSWORD=…] — first admin; refuses if one exists
npm run admin:hash-password   # scrypt hash for break-glass recovery (ADMIN_RECOVERY_PASSWORD_HASH)
npm test               # build, then check-site, parity (test:parity) and Vitest (in-memory PGlite)
npm run test:parity    # proves the Angular pages equal the legacy pages (legacy/ and legacy/cms-samples/)
npm run test:e2e       # Playwright: admin flows, site behaviour parity and pixel parity vs legacy. If browsers aren't installed:
                       #   PLAYWRIGHT_CHROMIUM_PATH=<path to chrome-headless-shell.exe> npm run test:e2e
npm run typecheck      # server (NodeNext) + both Angular projects
npx ngc -p projects/admin/tsconfig.check.json   # fast template type-check of the admin
npm run lint           # html-validate on the built pages in dist/
npm run build          # exports CMS data, builds the Angular site (pre-rendered) and admin into dist/
npm audit              # keep at 0 vulnerabilities
```

Before calling work done, run `typecheck`, `lint`, `npm test` and `npm ci`. `npm ci` resolves peer dependencies as strictly as Vercel does.

## Layout

```
projects/site/    Angular website: app/home (header, 8 sections, footer), app/pages (privacy, terms, 404),
                  app/news (News/Careers), app/preview (/cms-preview/:id), app/behaviors (reveal, header, forms),
                  app/content (ContentService: CMS bindings), app/seo (head tags; heads.generated.ts)
projects/admin/   Angular admin (see projects/admin/README.md for its architecture and conventions)
legacy/           the legacy static pages, js/main.js and legacy/cms-samples/: REFERENCE ONLY, never deployed
css/styles.css    public design system (shared by site and admin); assets/, favicon, robots, sitemap, referral.html
api/index.ts      the only Vercel Function; vercel.json routes /api and /api/* to it
server/           app.ts + http.ts (router), db.ts (pg | PGlite), migrate.ts, auth/, routes/, cms/, integrations/,
                  reporting/, media/, mail.ts, audit.ts, notify.ts, jobs.ts
db/migrations/    forward-only SQL (0001_admin_core, 0002_cms, 0003_integrations)
scripts/          build-site.ts, export-site-data.ts, check-parity.ts, dev-server.ts, migrate.ts, create-admin.ts, check-site.mjs
tests/, e2e/      Vitest and Playwright
docs/             ADMIN.md (features, roles, security), INTEGRATIONS.md (platform API contract), DEPLOYMENT.md
```

## How the CMS reaches the public site

- `server/cms/site-data.ts` builds the site's data: CMS sections merged over their defaults, published News and Careers, and flags (contact form, News/Careers links). Inline and rich HTML is sanitised there, on the server.
- `scripts/export-site-data.ts` writes it to `projects/site/src/generated/site-data.json` (git-ignored) before every build: published content when `DATABASE_URL` is set, otherwise the built-in defaults. A CMS or database problem falls back to the defaults; it never fails the deploy.
- Angular templates bind to it through `ContentService` (`c.t()`, `c.inline()`, `c.list()`, `c.image()`, `c.fmt()`), which reproduces the legacy `data-cms` marker rules exactly. The templates were generated from the legacy markup, so markup outside the bindings is the legacy markup.
- `server/cms/schema.ts` defaults are the current site content. **If copy changes, change it in three places in one commit:** the Angular template or schema default, and the matching page in `legacy/` (and `legacy/cms-samples/` if affected), so `npm run test:parity` keeps guarding everything else.
- Admin previews: `/api/cms/preview/:id` redirects to `/cms-preview/:id`, which the Angular site renders in the browser from `/api/cms/preview-data/:id` (never pre-rendered or indexed).
- Publishing calls `VERCEL_DEPLOY_HOOK_URL` (not set yet, so "Republish site" or a redeploy is needed); the dev server rebuilds locally instead.

## Rules (from the project brief; do not relax them)

- **Never commit secrets.** `.env*` (except `.env.example`), `.data/` and `dist/` are git-ignored. Browser code must not contain secrets; `tests/bundle.test.ts` checks this.
- **No public admin registration and no default passwords.** Only Super Admins grant privileged roles. Enforce permissions in the server (`requireAdmin(ctx, perm)`), not only in the UI.
- **Never present synthetic data as real.** Demo mode is per platform, labelled DEMO MODE everywhere and never stored. It is off in production unless `ALLOW_DEMO_MODE_IN_PRODUCTION=true`. Never fall back to demo silently.
- **Money:**
  - Revenue counts only *completed* payments; `approved` and `authorized` stay pending.
  - Amounts are kept in minor units in their original currency, and are never converted or summed across currencies.
  - A record with no currency is rejected, never guessed.
  - The admin never marks a payment successful.
- **No live claims without proof.** A platform shows "Connected" only after a real health check succeeds. The platform API paths are *proposed contracts*; nothing is connected yet (see docs/INTEGRATIONS.md).
- **Migrations** are additive only. A test rejects `DROP`, `TRUNCATE` and `DELETE FROM`. Add a new numbered file; never edit an applied one.
- **External links:** only verified URLs. Add new ones to `VERIFIED_URLS` in `scripts/check-site.mjs`. The partner domains (myeyahomes.com, eyaautos.com) are placeholders listed in `NOT_YET_LIVE`; the real domains will come later.
- **Asset versions:** after editing `css/styles.css`, bump `?v=` in `projects/site/src/index.html`, `projects/admin/src/index.html` and the legacy pages (currently `2.7.0`). Angular's own bundles are content-hashed.
- **Do not change the website in `legacy/`** except to mirror an intentional copy change; the parity checks compare against it.

## Vercel gotchas (learned the hard way)

- **Functions:** `api/[...path].ts` matches only **one** path segment on Vercel. Keep the single `api/index.ts` plus the `^/api(?:/(.*))?$` → `/api` route. `tests/bundle.test.ts` guards this.
- **Routing uses `routes`, not `rewrites`/`headers`:** Vercel's static builder detects Angular from `package.json` and appends a catch-all that serves the homepage with status 200 for every unknown URL (even `/assets/missing.png`). This happened in production on 2026-12-01. The `routes` in `vercel.json` hold the security headers and rewrites, and end with a route that serves `404.html` with status 404, which wins over the builder's catch-all. `tests/bundle.test.ts` simulates the routing; keep its cases passing.
- **ES modules:** Vercel's function loader can't `require()` ES modules, although local Node 22 can. `sanitize-html` 2.18 pulls ESM-only `htmlparser2` 12, so `package.json` overrides it to `^10.1.0`. A test loads the API with `--no-experimental-require-module`; keep it.
- **Node and test tooling:**
  - `engines.node` is pinned to `24.x`. A `>=` range makes Vercel pick the newest major.
  - `html-validate` 11 only accepts `vitest` 3 or 4. Don't upgrade vitest to 5 until html-validate allows it; `npm ci` fails on Vercel otherwise.
- **Environment variables:**
  - The Neon variables (`DATABASE_URL` and friends) are **Sensitive**: `vercel env pull` returns them empty, so `npm run admin:create` can't reach the production database from a laptop. To create another first-admin-style account, use Admin → Administrators → Invite. In an emergency: set `ADMIN_BOOTSTRAP_TOKEN`, redeploy, `POST /api/setup`, then remove the token and redeploy.
  - Preview deployments currently share the production `DATABASE_URL`. Don't run destructive experiments on preview links.
- **Lost admin access:** `npm run admin:hash-password`, then set `ADMIN_RECOVERY_EMAIL` and `ADMIN_RECOVERY_PASSWORD_HASH` for Production and redeploy. Remove them afterwards. Details are in docs/DEPLOYMENT.md, "Locked out". It is ignored on Preview.
- **Angular build:** `outputMode: 'static'` pre-renders every route; `privacy.html`-style routes are written as folders, and `scripts/build-site.ts` flattens them back to the legacy file names. Critical-CSS inlining is off (the legacy site never inlined CSS).
- **Preview access:** preview URLs are behind Vercel login (HTTP 302 to vercel.com). Use the browser pane while signed in to Vercel. `vercel curl` did not work on this Windows setup.

## Current production state

As of 2026-11-06 (PRs #2 to #6 merged). The Angular rebuild (v4.0, branch `feat/angular-rebuild`) is not merged yet.

- **Vercel project:** `hubert25-s-projects/suskii-website`. Production is the `main` branch.
- **Storage:** Neon Postgres connected to Production and Preview. Blob store `suskii-media` connected (`BLOB_READ_WRITE_TOKEN`).
- **Production variables:** `CENTRAL_ADMIN_SECRET`, `CRON_SECRET` and `SITE_ORIGIN` are set. `ADMIN_BOOTSTRAP_TOKEN` and the `ADMIN_RECOVERY_*` variables were each used once and then removed.
- **Not set yet:** `VERCEL_DEPLOY_HOOK_URL`, `RESEND_API_KEY` / `MAIL_FROM`, and all `SUSKII_*_API_*` / `WEBHOOK_*_SECRET`.
- **Super Admin login:**
  - email `admin@suskii.com`, sign in at `https://suskii-website.vercel.app/admin/login`
  - created 2026-11-06; its password was **reissued the same day** by break-glass recovery (PR #5), so the original one-time password no longer works
  - the current password is kept **only** in the owner's git-ignored `.data/admin-login.txt`
  - **never write it into a tracked file: this repository is public**
  - to do: the owner changes the password and turns on MFA
- **Local-only files** (git-ignored, on the owner's machine):
  - `.data/admin-login.txt`: the admin login
  - `.data/production-secrets.env`: copies of `CENTRAL_ADMIN_SECRET` and `CRON_SECRET`
  - `.data/.env.production`: `vercel env pull` output; the Sensitive values in it are blank
  - `.data/pglite`: the local dev database
  - `.data/dev-admin.txt`: the local dev admin login
  - Move the production files into a password manager, then delete them.
- **Health check:** `GET /api/health` returns `{"ok":true,"admin":"ready"}`.
- **Cron:** runs daily on the Hobby plan.
- **Open decisions:** the admin domain (`admin.suskii.com` is recommended; `suskii.com` is the separate Marketplace app), a separate Preview database, the email provider, and each platform team's API details.

## Working agreements

- Work on a branch and open a PR. **Ask the owner before merging to `main`**, because it deploys to production. The auto-mode permission check blocks `gh pr merge` until the owner explicitly says "merge PR #N".
- Do not create third-party accounts (for example Neon) on the owner's behalf; ask them to do that step.
- Verify changes in a browser (`npm run dev`, or the `suskii-dev` entry in `.claude/launch.json`) as well as with tests.
