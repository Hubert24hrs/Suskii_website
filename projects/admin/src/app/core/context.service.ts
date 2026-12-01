import { computed, inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { Session } from './session.service';

/**
 * What every admin page needs, matching the legacy view context: the signed-in user, permission checks,
 * the shared URL filters (?platform=&range=&from=&to=&data=&page=…) and navigation.
 * Pages react to `query()`: setQuery() updates the address bar (replacing history) and every page
 * that reads query() reloads, exactly as the legacy admin re-rendered the view.
 */
@Injectable({ providedIn: 'root' })
export class AdminContext {
    private readonly router = inject(Router);
    private readonly session = inject(Session);
    readonly me = this.session.me;

    private readonly url = toSignal(
        this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map(() => this.router.url)),
        { initialValue: this.router.url },
    );
    /** Current query string, as URLSearchParams (a new object whenever the URL changes). */
    readonly query = computed(() => {
        const u = this.url();
        const i = u.indexOf('?');
        return new URLSearchParams(i >= 0 ? u.slice(i + 1).split('#')[0] : '');
    });

    can(perm: string): boolean { return this.session.can(perm); }

    /** Patch the query string; null/undefined/'' removes a key. */
    setQuery(patch: Record<string, string | number | null | undefined>): void {
        const q = new URLSearchParams(this.query());
        for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === undefined || v === '') q.delete(k);
            else q.set(k, String(v));
        }
        const path = this.router.url.split('?')[0].split('#')[0];
        void this.router.navigateByUrl(`${path}${q.toString() ? `?${q}` : ''}`, { replaceUrl: true });
    }

    /** Navigate to an admin URL ("/admin/…" or a path inside the admin). */
    navigate(url: string, opts: { replace?: boolean } = {}): void {
        void this.router.navigateByUrl(url.replace(/^\/admin(?=\/|$)/, '') || '/', { replaceUrl: !!opts.replace });
    }
}
