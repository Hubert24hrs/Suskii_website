# SUSKII admin (Angular)

The central admin at `/admin` is an Angular 21 single-page app: standalone components, signals,
zoneless change detection and lazy-loaded pages. It talks only to the JSON API in `server/`
(same-origin, cookie session and a CSRF header). Every permission is enforced by the server; the UI
only hides what a role cannot use.

```
src/index.html            boot card, /css/styles.css (public design tokens) + admin.css
src/admin.css             all admin styles (the legacy class names: adm-*)
src/app/app.ts            root: router outlet, toasts, confirm/prompt dialogs, media picker, "not set up" screen
src/app/app.routes.ts     routes, session guard (sign-in redirect with ?next=), MFA-enrolment guard
src/app/shell.ts          signed-in layout: sidebar (nav.ts), search, notifications, profile, drawer
src/app/nav.ts            navigation groups, labels, icons and the permission each page needs
src/app/core/             api.service (Api, ApiError), session.service (Session, Me), context.service
                          (AdminContext: query()/setQuery()/navigate()/can()), feedback.service (Toasts,
                          Dialogs), format.ts (money, num, pct, dates, labels, downloadCsv), icons.ts
src/app/ui/ui.ts          AdmIcon, AdmBanner, AdmEmpty, AdmErrorState, AdmSkeleton, AdmPill, AdmStateBadge,
                          AdmPlatformChip, AdmPageHead, AdmPager, AdmModal, number pipe  (import UI)
src/app/ui/ops.ts         AdmFilterBar, AdmScopeBanners, AdmDemoChip, AdmMoneyLines, AdmKpi, AdmSourceList,
                          filterQs(), CURRENCY_NOTE  (import OPS)
src/app/ui/charts.ts      <adm-chart [spec]> line / donut / bar-list charts
src/app/views/*.page.ts   one component per page
```

## Conventions

- **Pages** are standalone components with `host: { class: 'adm-page' }`. Helper components use
  `host: { class: 'adm-host' }` (or are listed in admin.css). Both take no part in layout, so the
  markup inside a component is exactly the admin's original markup and admin.css applies unchanged.
- **Data**: `inject(Api).get/post/put/patch/delete(path, body)`. Errors are `ApiError` (`status`,
  `code`, `message`, `details.field`). An expired session (401) is handled globally.
- **Page state** uses signals. A page that depends on the URL filters reads `ctx.query()` (an
  `AdminContext` signal) inside an `effect()` and reloads; `ctx.setQuery({ page: 2 })` updates the
  address bar without adding history, exactly like the previous admin.
- **Links** inside the admin are plain `href="/admin/…"` anchors; the root component routes them.
- **Feedback**: `inject(Toasts).show(message, 'ok' | 'error' | 'info')`;
  `await inject(Dialogs).confirm({ title, message, confirmLabel, danger, requireText })`;
  `await inject(Dialogs).prompt({ title, message })`. Page-specific dialogs use `<adm-modal>`.
- **Text is never inserted as HTML.** Angular escapes interpolation; `[innerHTML]` is only used for
  CMS rich text that the server has sanitised.
- **Icons**: `<svg admIcon="refresh" cls="icon icon--sm"></svg>`.

## Develop

```bash
npm run dev          # API + built site and admin at http://localhost:5173/admin
npm run dev:admin    # Angular dev server with live reload (proxying /api to npm run dev)
npx ngc -p projects/admin/tsconfig.check.json   # type-check every template (no build)
```
