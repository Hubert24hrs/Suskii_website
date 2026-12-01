import { inject } from '@angular/core';
import { type CanActivateChildFn, type CanActivateFn, Router, type Routes } from '@angular/router';
import { Session } from './core/session.service';
import { NAV_ITEMS, type NavItem } from './nav';
import { Shell } from './shell';
import { NotFoundPage } from './views/not-found.page';

/** Loads the session once; anonymous visitors go to sign-in (keeping where they were headed). */
const sessionGuard: CanActivateFn = async (_route, state) => {
    const session = inject(Session);
    const router = inject(Router);
    if (session.me()) return true;
    const status = await session.load();
    if (status === 'ok') return true;
    if (status === 'unavailable') return false; // the root shows "The admin is not set up yet"
    const target = state.url === '/' ? '' : `?next=${encodeURIComponent(`/admin${state.url}`)}`;
    return router.parseUrl(`/login${target}`);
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

export const routes: Routes = [
    { path: 'login', loadComponent: auth, data: { mode: 'login' }, title: title('Sign in') },
    { path: 'forgot', loadComponent: auth, data: { mode: 'forgot' }, title: title('Reset your password') },
    { path: 'reset', loadComponent: auth, data: { mode: 'reset' }, title: title('Choose a new password') },
    { path: 'setup', loadComponent: auth, data: { mode: 'setup' }, title: title('Setup') },
    {
        path: '',
        component: Shell,
        canActivate: [sessionGuard],
        canActivateChild: [mfaGuard],
        children: [
            { path: '', redirectTo: 'overview', pathMatch: 'full' },
            ...NAV_ITEMS.map((item: NavItem) => ({
                path: item.path,
                loadComponent: item.resource ? records : VIEWS[item.path],
                data: { item },
                title: title(item.label),
            })),
            { path: 'account', loadComponent: () => import('./views/account.page').then((m) => m.AccountPage), data: { item: { path: 'account', label: 'My account' } }, title: title('My account') },
            { path: '**', component: NotFoundPage },
        ],
    },
];
