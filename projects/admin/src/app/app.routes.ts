import { inject } from '@angular/core';
import { type CanActivateChildFn, type CanActivateFn, type CanMatchFn, Router, type Routes } from '@angular/router';
import { Session } from './core/session.service';
import { allowed, NAV_ITEMS, type NavItem } from './nav';
import { DeniedPage, Shell } from './shell';
import { NotFoundPage } from './views/not-found.page';

/**
 * Loads the session (when nobody is signed in yet) before the signed-in routes are matched, so the
 * permission check below can pick the page or the "no permission" card.
 */
const sessionMatch: CanMatchFn = async () => {
    const session = inject(Session);
    if (!session.me()) await session.load();
    return true;
};

/** Anonymous visitors go to sign-in, keeping where they were headed (nothing for /admin itself). */
const sessionGuard: CanActivateFn = (_route, state) => {
    const session = inject(Session);
    const router = inject(Router);
    if (session.me()) return true;
    const status = session.status();
    if (status === 'unavailable') return false; // the root shows "The admin is not set up yet"
    // The URL as requested, before "/admin" was redirected to "/admin/overview" (legacy used location.pathname).
    const nav = router.currentNavigation();
    const raw = nav ? router.serializeUrl(nav.initialUrl) : state.url;
    const target = raw.split('?')[0].split('#')[0] === '/' ? '' : `?next=${encodeURIComponent(`/admin${state.url}`)}`;
    return router.parseUrl(`/login${target}`);
};

/**
 * A page the role cannot use is never loaded (legacy checked before importing the view): the route
 * falls through to the "no permission" card, keeping the URL and the previous title.
 */
const navAllowed: CanMatchFn = (route) => {
    const me = inject(Session).me();
    return !me || allowed(route.data!['item'] as NavItem, me);
};

/** Roles that require two-factor authentication must enrol before using anything but their account page. */
const mfaGuard: CanActivateChildFn = (route) => {
    const session = inject(Session);
    if (session.me()?.mfaEnrollmentRequired && route.routeConfig?.path !== 'account') return inject(Router).parseUrl('/account?mfa=required');
    return true;
};

const VIEWS: Record<string, () => Promise<any>> = {
    overview: () => import('./views/overview.page').then((m) => m.OverviewPage),
    platforms: () => import('./views/platforms.page').then((m) => m.PlatformsPage),
    refunds: () => import('./views/refunds.page').then((m) => m.RefundsPage),
    finance: () => import('./views/finance.page').then((m) => m.FinancePage),
    analytics: () => import('./views/analytics.page').then((m) => m.AnalyticsPage),
    notifications: () => import('./views/notifications.page').then((m) => m.NotificationsPage),
    cms: () => import('./views/cms.page').then((m) => m.CmsPage),
    media: () => import('./views/media.page').then((m) => m.MediaPage),
    inquiries: () => import('./views/inquiries.page').then((m) => m.InquiriesPage),
    careers: () => import('./views/careers.page').then((m) => m.CareersPage),
    users: () => import('./views/users.page').then((m) => m.UsersPage),
    roles: () => import('./views/roles.page').then((m) => m.RolesPage),
    'audit-logs': () => import('./views/audit.page').then((m) => m.AuditPage),
    integrations: () => import('./views/integrations.page').then((m) => m.IntegrationsPage),
    settings: () => import('./views/settings.page').then((m) => m.SettingsPage),
};
const records = () => import('./views/records.page').then((m) => m.RecordsPage);
const auth = () => import('./views/auth.page').then((m) => m.AuthPage);
const title = (label: string) => `${label} · SUSKII Admin`;

// The sign-in screens leave the browser title as it was (legacy never set it for them).
export const routes: Routes = [
    { path: 'login', loadComponent: auth, data: { mode: 'login' } },
    { path: 'forgot', loadComponent: auth, data: { mode: 'forgot' } },
    { path: 'reset', loadComponent: auth, data: { mode: 'reset' } },
    { path: 'setup', loadComponent: auth, data: { mode: 'setup' } },
    {
        path: '',
        component: Shell,
        canMatch: [sessionMatch],
        canActivate: [sessionGuard],
        canActivateChild: [mfaGuard],
        children: [
            { path: '', redirectTo: 'overview', pathMatch: 'full' },
            ...NAV_ITEMS.flatMap((item: NavItem) => [
                {
                    path: item.path,
                    canMatch: [navAllowed],
                    loadComponent: item.resource ? records : VIEWS[item.path],
                    data: { item },
                    title: title(item.label),
                },
                { path: item.path, component: DeniedPage },
            ]),
            { path: 'account', loadComponent: () => import('./views/account.page').then((m) => m.AccountPage), data: { item: { path: 'account', label: 'My account' } }, title: title('My account') },
            { path: '**', component: NotFoundPage },
        ],
    },
];
