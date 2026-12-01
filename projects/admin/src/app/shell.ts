import { Component, computed, DestroyRef, HostListener, inject, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationError, NavigationSkipped, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { Api } from './core/api.service';
import { ago, initials } from './core/format';
import { AdminContext } from './core/context.service';
import { type Me, Session } from './core/session.service';
import { allowed, NAV } from './nav';
import { AdmBanner, AdmIcon } from './ui/ui';

interface SearchResult { type: string; title: string; subtitle: string; link: string }
interface Notification { id: string; title: string; body: string; link: string | null; created_at: string; read: boolean; severity: string }

/** The signed-in layout: sidebar, top bar (search, notifications, profile) and the page area. */
@Component({
    selector: 'adm-shell',
    imports: [RouterOutlet, AdmIcon, AdmBanner],
    template: `
    <div class="adm-shell" [class.is-collapsed]="collapsed()" [class.is-nav-open]="navOpen()">
        <aside class="adm-side" aria-label="Navigation">
            <a class="adm-side__brand" href="/admin/overview"><img src="/assets/brand/suskii-logo-sm.webp" alt="" width="99" height="112"><div><strong>SUSKII</strong><small>Central admin</small></div></a>
            <nav class="adm-nav" aria-label="Admin">
                @for (entry of navEntries(); track $index) {
                    @if (entry.group) {<div class="adm-nav__group">{{ entry.group }}</div>}
                    @else {<a [attr.href]="'/admin/' + entry.path" [attr.title]="entry.label" [attr.aria-current]="current() === entry.path ? 'page' : null"><svg [admIcon]="entry.icon!"></svg><span>{{ entry.label }}</span></a>}
                }
            </nav>
        </aside>
        <div class="adm-main">
            <header class="adm-top">
                <button class="adm-iconbtn adm-menu-toggle" type="button" aria-label="Open navigation" (click)="navOpen.set(true)"><svg admIcon="menu"></svg></button>
                <button class="adm-iconbtn adm-collapse-toggle" type="button" aria-label="Collapse navigation" (click)="toggleCollapsed()"><svg admIcon="collapse"></svg></button>
                <div class="adm-top__search">
                    <svg admIcon="search"></svg>
                    <input #search type="search" placeholder="Search content, inquiries, admins, transactions…" aria-label="Global search" autocomplete="off"
                        (input)="onSearch(search.value)" (keydown.escape)="results.set(null); search.blur()">
                    @if (results(); as rows) {
                        <div class="adm-search-results" role="listbox">
                            @for (r of rows; track $index) {<a [attr.href]="r.link" role="option" (click)="results.set(null); search.value = ''"><strong>{{ r.type }}: {{ r.title }}</strong><small>{{ r.subtitle }}</small></a>}
                            @empty {<div style="padding: 10px; color: var(--muted)">No matches</div>}
                        </div>
                    }
                </div>
                <div class="adm-top__spacer"></div>
                <div class="adm-pop">
                    <button class="adm-iconbtn" type="button" aria-haspopup="true" [attr.aria-expanded]="notifOpen() ? 'true' : 'false'"
                        [attr.aria-label]="unread() ? 'Notifications, ' + unread() + ' unread' : 'Notifications'" (click)="toggleNotifications()">
                        <svg admIcon="notifications"></svg>@if (unread()) {<span class="adm-badge-dot">{{ unread() > 99 ? '99+' : unread() }}</span>}
                    </button>
                    @if (notifOpen()) {
                        <div class="adm-menu adm-notif-list">
                            <div class="adm-menu__head"><strong>Notifications</strong></div>
                            @if (notifError()) {<adm-banner kind="error">{{ notifError() }}</adm-banner>}
                            @if (notifItems(); as items) {
                                @for (n of items.slice(0, 12); track n.id) {<a class="adm-notif" [class.is-unread]="!n.read" [attr.href]="n.link || '/admin/notifications'"><strong>{{ n.title }}</strong><small>{{ ago(n.created_at) }}{{ n.body ? ' · ' + n.body.slice(0, 80) : '' }}</small></a>}
                                @empty {<p style="padding: 10px; color: var(--muted)">You are all caught up.</p>}
                                <a href="/admin/notifications" style="font-weight: 700">View all notifications</a>
                            }
                        </div>
                    }
                </div>
                <div class="adm-pop">
                    <button class="adm-profile" type="button" aria-haspopup="true" (click)="profileOpen.set(!profileOpen())"><span class="adm-avatar" aria-hidden="true">{{ initials() }}</span><span>{{ me()?.user?.name }}</span></button>
                    @if (profileOpen()) {
                        <div class="adm-menu" role="menu">
                            <div class="adm-menu__head"><strong>{{ me()?.user?.name }}</strong><small>{{ me()?.user?.email }}</small><small>{{ roleNames() }}</small></div>
                            <a href="/admin/account" role="menuitem">My account &amp; security</a>
                            <a href="/" role="menuitem" target="_blank" rel="noopener">View website</a>
                            <button type="button" role="menuitem" (click)="logout()">Sign out</button>
                        </div>
                    }
                </div>
            </header>
            <main class="adm-content" id="adm-main" tabindex="-1">
                @if (ctx.loadError(); as err) {
                    <div class="adm-card"><adm-banner kind="error">{{ err.message }}</adm-banner></div>
                } @else {
                    <router-outlet />
                }
            </main>
        </div>
        @if (navOpen()) {<div class="adm-scrim" (click)="navOpen.set(false)"></div>}
    </div>`,
})
export class Shell {
    private readonly api = inject(Api);
    private readonly session = inject(Session);
    private readonly router = inject(Router);
    protected readonly ctx = inject(AdminContext);
    /**
     * The signed-in user, kept after sign-out or an expired session until the sign-in screen replaces
     * the layout (legacy left the layout untouched until then).
     */
    protected readonly me = linkedSignal<Me | null, Me | null>({ source: this.session.me, computation: (m, prev) => m ?? prev?.value ?? null });
    protected readonly ago = ago;
    protected readonly collapsed = signal(readStorage('adm.collapsed') === '1');
    protected readonly navOpen = signal(false);
    protected readonly profileOpen = signal(false);
    protected readonly notifOpen = signal(false);
    protected readonly notifItems = signal<Notification[] | null>(null);
    protected readonly notifError = signal('');
    protected readonly unread = signal(0);
    protected readonly results = signal<SearchResult[] | null>(null);
    private searchTimer?: ReturnType<typeof setTimeout>;

    /** The page shown, or the one that failed to load (legacy highlighted it before loading it). */
    private readonly path = toSignal(this.router.events.pipe(
        filter((e) => e instanceof NavigationEnd || e instanceof NavigationSkipped || e instanceof NavigationError),
        map((e) => (e instanceof NavigationError && this.ctx.loadError()?.id === e.id ? this.ctx.loadError()!.url : this.router.url)),
    ), { initialValue: this.router.url });
    protected readonly current = computed(() => this.path().split('?')[0].split('#')[0].replace(/^\//, '').split('/')[0]);
    protected readonly navEntries = computed(() => {
        const me = this.me();
        const out: { group?: string; path?: string; label?: string; icon?: string }[] = [];
        let pending: string | null = null;
        for (const e of NAV) {
            if ('group' in e) { pending = e.group; continue; }
            if (!allowed(e, me)) continue;
            if (pending) { out.push({ group: pending }); pending = null; }
            out.push(e);
        }
        return out;
    });
    protected readonly initials = computed(() => initials(this.me()?.user.name ?? ''));
    protected readonly roleNames = computed(() => this.me()?.roles.map((r) => r.replace(/_/g, ' ')).join(', ') || 'No role');

    constructor() {
        // Every route change (and the URL already shown, requested again) closes the mobile drawer and
        // scrolls to the top, as the legacy route() did. Open menus stay open, as before.
        const reset = () => { this.navOpen.set(false); window.scrollTo(0, 0); };
        const sub = this.router.events.pipe(filter((e) => e instanceof NavigationEnd || (e instanceof NavigationError && this.ctx.loadError()?.id === e.id))).subscribe(reset);
        const refreshSub = this.ctx.refreshed.subscribe(reset);
        this.ctx.shellActive.set(true);
        void this.refreshUnread();
        const timer = setInterval(() => void this.refreshUnread(), 60_000);
        inject(DestroyRef).onDestroy(() => { clearInterval(timer); sub.unsubscribe(); refreshSub.unsubscribe(); this.ctx.shellActive.set(false); });
    }

    /** Clicks outside the search box or the pop-up menus close them. */
    @HostListener('document:click', ['$event'])
    onDocumentClick(e: MouseEvent): void {
        const t = e.target as Element;
        if (!t.closest?.('.adm-top__search')) this.results.set(null);
        if (!t.closest?.('.adm-pop')) { this.profileOpen.set(false); this.notifOpen.set(false); }
    }

    protected toggleCollapsed(): void {
        this.collapsed.update((v) => !v);
        writeStorage('adm.collapsed', this.collapsed() ? '1' : '0');
    }

    protected onSearch(value: string): void {
        clearTimeout(this.searchTimer);
        const q = value.trim();
        if (q.length < 2) { this.results.set(null); return; }
        this.searchTimer = setTimeout(async () => {
            try {
                const { results } = await this.api.get<{ results: SearchResult[] }>(`/api/admin/search?q=${encodeURIComponent(q)}`);
                this.results.set(results);
            } catch { this.results.set(null); }
        }, 220);
    }

    private async refreshUnread(): Promise<void> {
        if (!this.session.can('notifications.read')) return;
        try {
            const { unread } = await this.api.get<{ unread: number }>('/api/admin/notifications');
            this.unread.set(unread);
        } catch { /* ignore */ }
    }

    protected async toggleNotifications(): Promise<void> {
        if (this.notifOpen()) { this.notifOpen.set(false); return; }
        this.notifOpen.set(true);
        this.notifItems.set(null);
        this.notifError.set('');
        try {
            const { items } = await this.api.get<{ items: Notification[] }>('/api/admin/notifications');
            this.notifItems.set(items);
            if (items.some((n) => !n.read)) await this.api.post('/api/admin/notifications/read', { all: true }).then(() => this.refreshUnread());
        } catch (e) { this.notifError.set((e as Error).message); }
    }

    protected async logout(): Promise<void> {
        await this.session.logout();
        void this.router.navigateByUrl('/login?signedOut=1', { replaceUrl: true });
    }
}

/** Shown in place of a page the role cannot use (the page itself is never loaded). */
@Component({
    selector: 'adm-denied-page',
    host: { class: 'adm-page' },
    imports: [AdmBanner],
    template: `<div class="adm-card"><adm-banner kind="warn">You do not have permission to view this page. Ask a Super Admin if you need access.</adm-banner></div>`,
})
export class DeniedPage {}

function readStorage(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } }
function writeStorage(k: string, v: string): void { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } }
