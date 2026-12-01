import { computed, inject, Injectable, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Location } from '@angular/common';
import { Title } from '@angular/platform-browser';
import { type Event as RouterEvent, NavigationEnd, NavigationError, NavigationSkipped, NavigationStart, Router } from '@angular/router';
import { filter, map, Subject } from 'rxjs';
import { NAV_ITEMS } from '../nav';
import { Session } from './session.service';

/** A page that failed to load (its lazy chunk could not be fetched, e.g. offline or after a redeploy). */
export interface LoadError {
    /** The router navigation id that failed. */
    id: number;
    /** The URL inside the admin that was requested ("/finance?range=7d"). */
    url: string;
    message: string;
    /** True when it was the first navigation (the address bar entry is replaced, not added). */
    initial: boolean;
}

const AUTH_PATHS = new Set(['login', 'forgot', 'reset', 'setup']);

/**
 * What every admin page needs, matching the legacy view context: the signed-in user, permission checks,
 * the shared URL filters (?platform=&range=&from=&to=&data=&page=…) and navigation.
 * Pages react to `query()`: setQuery() updates the address bar (replacing history) and every page
 * that reads query() reloads, exactly as the legacy admin re-rendered the view.
 * The legacy router also re-rendered when asked for the URL already shown (a filter applied again, a
 * link to the current page). Angular ignores such a navigation, so setQuery()/navigate() to the current
 * URL emit a fresh query() instead, and pages reload just the same; `refreshed` tells the layout
 * (which closes the mobile drawer and scrolls to the top, as the legacy route() did).
 */
@Injectable({ providedIn: 'root' })
export class AdminContext {
    private readonly router = inject(Router);
    private readonly session = inject(Session);
    private readonly location = inject(Location);
    private readonly title = inject(Title);
    readonly me = this.session.me;

    private readonly url = toSignal(
        this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map(() => this.router.url)),
        { initialValue: this.router.url },
    );
    private readonly refreshes = signal(0);
    /** Emits when the URL already shown is requested again (no router navigation happens). */
    readonly refreshed = new Subject<void>();
    /** The page that failed to load, shown in place of the page (legacy: an error banner in the content). */
    readonly loadError = signal<LoadError | null>(null);
    /** Whether the signed-in layout is on screen (it shows loadError; otherwise the root does). */
    readonly shellActive = signal(false);
    private lastStart: { trigger: NavigationStart['navigationTrigger']; replace: boolean } = { trigger: 'imperative', replace: false };

    /** Current query string, as URLSearchParams (a new object whenever the URL changes or is re-requested). */
    readonly query = computed(() => {
        this.refreshes();
        const u = this.url();
        const i = u.indexOf('?');
        return new URLSearchParams(i >= 0 ? u.slice(i + 1).split('#')[0] : '');
    });

    constructor() {
        // Subscribed after the router's own listener, so the address bar fix below runs after the router
        // has put the previous URL back.
        this.router.events.subscribe((e) => this.onRouterEvent(e));
    }

    can(perm: string): boolean { return this.session.can(perm); }

    /** Patch the query string; null/undefined/'' removes a key. */
    setQuery(patch: Record<string, string | number | null | undefined>): void {
        const q = new URLSearchParams(this.query());
        for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === undefined || v === '') q.delete(k);
            else q.set(k, String(v));
        }
        const path = this.router.url.split('?')[0].split('#')[0];
        this.go(`${path}${q.toString() ? `?${q}` : ''}`, true);
    }

    /** Navigate to an admin URL ("/admin/…" or a path inside the admin). */
    navigate(url: string, opts: { replace?: boolean } = {}): void {
        this.go(url.replace(/^\/admin(?=\/|$|\?)/, '') || '/', !!opts.replace);
    }

    /**
     * Called by the router's navigation error handler. A page inside the signed-in layout that fails to
     * load shows an error banner instead (legacy: `banner('error', e?.message ?? 'This page failed to load.')`).
     */
    onNavigationError(e: NavigationError): void {
        console.error(e.error);
        const url = e.target?.url ?? e.url; // after redirects ("/admin" → "/admin/overview")
        const first = url.split('?')[0].split('#')[0].replace(/^\//, '').split('/')[0];
        if (AUTH_PATHS.has(first)) return;
        const message = (e.error as { message?: unknown } | null)?.message;
        this.loadError.set({ id: e.id, url, message: typeof message === 'string' && message ? message : 'This page failed to load.', initial: !this.router.navigated });
    }

    private onRouterEvent(e: RouterEvent): void {
        if (e instanceof NavigationStart) {
            this.lastStart = { trigger: e.navigationTrigger, replace: !!this.router.currentNavigation()?.extras.replaceUrl };
        } else if (e instanceof NavigationEnd || e instanceof NavigationSkipped) {
            // Back on a page that loads (or the one still shown after a failed load): show it again.
            if (this.loadError()) this.loadError.set(null);
        } else if (e instanceof NavigationError) {
            const err = this.loadError();
            if (err?.id !== e.id) return;
            // Legacy changed the address bar and the title before loading the page, so they show the page
            // that failed (a reload then retries it).
            const replace = err.initial || this.lastStart.replace || this.lastStart.trigger === 'popstate';
            if (replace) this.location.replaceState(err.url);
            else this.location.go(err.url);
            const first = err.url.split('?')[0].split('#')[0].replace(/^\//, '').split('/')[0];
            const label = first === 'account' ? 'My account' : NAV_ITEMS.find((n) => n.path === first)?.label;
            if (label) this.title.setTitle(`${label} · SUSKII Admin`);
        }
    }

    private go(url: string, replaceUrl: boolean): void {
        const same = this.router.serializeUrl(this.router.parseUrl(url)) === this.router.url;
        if (same && !this.loadError()) {
            this.refreshes.update((n) => n + 1);
            this.refreshed.next();
        } else if (same) {
            // After a failed load the address bar shows the failed page, not the router's: navigate for real.
            void this.router.navigateByUrl(url, { replaceUrl, onSameUrlNavigation: 'reload' });
        } else void this.router.navigateByUrl(url, { replaceUrl });
    }
}
