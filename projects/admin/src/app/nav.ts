/** The admin navigation (same groups, order, labels, icons and permissions as the legacy admin). */
export interface NavItem {
    path: string;            // route path inside /admin
    label: string;
    icon: string;
    perm?: string;           // required permission
    platformPerm?: string;   // required platform access
    anyPlatform?: boolean;   // requires access to at least one platform
    resource?: string;       // records pages: which API resource
}
export type NavEntry = { group: string } | NavItem;

export const NAV: NavEntry[] = [
    { group: 'Operations' },
    { path: 'overview', label: 'Overview', icon: 'overview', perm: 'overview.read' },
    { path: 'platforms', label: 'Platform Management', icon: 'platforms', perm: 'overview.read' },
    { path: 'transactions', label: 'Transactions', icon: 'transactions', perm: 'finance.read', resource: 'transactions' },
    { path: 'orders', label: 'Orders', icon: 'orders', platformPerm: 'marketplace', resource: 'orders' },
    { path: 'errands', label: 'Errands', icon: 'errands', platformPerm: 'errands', resource: 'requests' },
    { path: 'bookings', label: 'Travel & Bookings', icon: 'bookings', platformPerm: 'travel_tour', resource: 'bookings' },
    { path: 'customers', label: 'Customers', icon: 'customers', anyPlatform: true, resource: 'users' },
    { path: 'providers', label: 'Sellers & Providers', icon: 'providers', anyPlatform: true, resource: 'providers' },
    { group: 'Finance' },
    { path: 'payments', label: 'Payments', icon: 'payments', perm: 'finance.read', resource: 'payments' },
    { path: 'commissions', label: 'Commissions', icon: 'commissions', perm: 'finance.read', resource: 'commissions' },
    { path: 'refunds', label: 'Refunds & Disputes', icon: 'refunds', perm: 'finance.read' },
    { path: 'finance', label: 'Financial Reports', icon: 'finance', perm: 'finance.read' },
    { path: 'analytics', label: 'Analytics', icon: 'analytics', perm: 'analytics.read' },
    { group: 'Corporate' },
    { path: 'notifications', label: 'Notifications', icon: 'notifications', perm: 'notifications.read' },
    { path: 'cms', label: 'Corporate CMS', icon: 'cms', perm: 'cms.read' },
    { path: 'media', label: 'Media Library', icon: 'media', perm: 'media.read' },
    { path: 'inquiries', label: 'Contact Inquiries', icon: 'inquiries', perm: 'inquiries.read' },
    { path: 'careers', label: 'Careers & Applications', icon: 'careers', perm: 'careers.read' },
    { group: 'Administration' },
    { path: 'users', label: 'Administrators', icon: 'users', perm: 'users.read' },
    { path: 'roles', label: 'Roles & Permissions', icon: 'roles', perm: 'users.read' },
    { path: 'audit-logs', label: 'Audit Logs', icon: 'audit', perm: 'audit.read' },
    { path: 'integrations', label: 'Integrations', icon: 'integrations', perm: 'integrations.read' },
    { path: 'settings', label: 'Settings', icon: 'settings', perm: 'settings.read' },
];

export const NAV_ITEMS = NAV.filter((n): n is NavItem => 'path' in n);

export function allowed(item: NavItem, me: { permissions: string[]; platforms: string[] } | null): boolean {
    if (!me) return false;
    if (item.perm && !me.permissions.includes(item.perm)) return false;
    if (item.platformPerm && !me.platforms.includes(item.platformPerm)) return false;
    if (item.anyPlatform && !me.platforms.length) return false;
    return true;
}
