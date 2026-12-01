/** Platform management: connection state, what each platform's API supports, and where to act. */
import { Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { ago, label, PLATFORM_COLOR } from '../core/format';
import type { Scope } from '../ui/ops';
import { UI } from '../ui/ui';

const LINKS: Record<string, [string, string][]> = {
    marketplace: [['Orders', '/admin/orders'], ['Sellers', '/admin/providers?platform=marketplace'], ['Payments', '/admin/payments?platform=marketplace']],
    errands: [['Errand requests', '/admin/errands'], ['Providers', '/admin/providers?platform=errands'], ['Payments', '/admin/payments?platform=errands']],
    travel_tour: [['Bookings', '/admin/bookings'], ['Customers', '/admin/customers?platform=travel_tour'], ['Payments', '/admin/payments?platform=travel_tour']],
};
const MANAGEMENT: Partial<Record<string, string[]>> = {
    marketplace: ['Approve seller', 'Suspend listing', 'Moderate reviews'],
    errands: ['Approve provider', 'Reassign errand', 'Set service areas'],
    travel_tour: ['Publish package', 'Manage availability', 'Cancel booking'],
};

interface PlatformsOverview { scope: Scope; capabilities?: Record<string, string[]> }
interface Integration { platform: string; lastHealthAt: string | null; lastHealthOk: boolean | null; apiUrl: string | null }

@Component({
    selector: 'adm-platforms-page',
    host: { class: 'adm-page' },
    imports: [UI],
    template: `
<adm-page-head [title]="'Platform Management'" subtitle="Each SUSKII platform keeps its own database and operations. This page shows how each is connected to the central admin." />
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" />
    } @else if (overview(); as o) {
        <div class="adm-grid adm-grid--3">
            @for (s of o.scope.sources; track s.platform) {
                @let i = byPlatform()[s.platform];
                <section class="adm-card adm-plat" [style.border-top]="'4px solid ' + colors[s.platform]">
                    <div class="adm-plat__head"><div><strong>{{ s.name }}</strong><small style="color: var(--muted)">Mode: {{ label(s.mode) }}</small></div></div>
                    <div><adm-state-badge [state]="s.state" /></div>
                    <dl class="adm-plat__meta">
                        <dt>Status</dt><dd>{{ s.reason || '—' }}</dd>
                        <dt>Last health check</dt><dd>{{ i?.lastHealthAt ? ago(i!.lastHealthAt) + ' · ' + (i!.lastHealthOk ? 'OK' : 'Failed') : '—' }}</dd>
                        <dt>Last successful sync</dt><dd>{{ s.lastSyncAt ? ago(s.lastSyncAt) : 'Never' }}</dd>
                        @if (i) {<dt>API base URL</dt><dd>{{ i.apiUrl || 'Not set' }}</dd>}
                    </dl>
                    <div>
                        <div class="adm-kpi__label" style="margin-bottom: 6px">Data this platform provides</div>
                        <div class="adm-tags">@for (c of o.capabilities?.[s.platform] ?? []; track $index) {<span class="adm-tag">{{ label(c) }}</span>}</div>
                    </div>
                    <div class="adm-actions">
                        @for (l of links(s.platform); track l[1]) {<a class="btn btn--ghost btn--sm" [href]="l[1]">{{ l[0] }}</a>}
                        @if (ctx.can('integrations.read')) {<a class="btn btn--dark btn--sm" [href]="'/admin/integrations?platform=' + s.platform">Integration settings</a>}
                    </div>
                    <div>
                        <div class="adm-kpi__label" style="margin-bottom: 6px">Management actions</div>
                        <div class="adm-actions">
                            @for (t of management[s.platform] ?? []; track t) {<button class="btn btn--ghost btn--sm" type="button" disabled title="Not available: this platform has not exposed a management API for this yet.">{{ t }}</button>}
                        </div>
                        <small class="adm-kpi__hint">Disabled until the platform provides an API for it. Use the platform’s own admin in the meantime.</small>
                    </div>
                </section>
            }
        </div>
    } @else {
        <adm-skeleton cls="adm-skel--chart" />
    }
</div>`,
})
export class PlatformsPage {
    private readonly api = inject(Api);
    protected readonly ctx = inject(AdminContext);
    protected readonly label = label;
    protected readonly ago = ago;
    protected readonly colors = PLATFORM_COLOR;
    protected readonly management = MANAGEMENT;

    protected readonly overview = signal<PlatformsOverview | null>(null);
    protected readonly byPlatform = signal<Record<string, Integration>>({});
    protected readonly error = signal<unknown>(null);
    private seq = 0;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.seq++);
        // Reload on creation and on every same-URL navigation (legacy re-rendered the page each time).
        effect(() => {
            this.ctx.query();
            untracked(() => void this.load());
        });
    }

    private async load(): Promise<void> {
        const id = ++this.seq;
        this.overview.set(null);
        this.error.set(null);
        try {
            const [overview, integrations] = await Promise.all([
                this.api.get<PlatformsOverview>('/api/overview?range=30d'),
                this.ctx.can('integrations.read') ? this.api.get<{ integrations: Integration[] }>('/api/integrations') : Promise.resolve(null),
            ]);
            if (id !== this.seq) return;
            this.byPlatform.set(Object.fromEntries((integrations?.integrations ?? []).map((i) => [i.platform, i])));
            this.overview.set(overview);
        } catch (e) {
            if (id !== this.seq) return;
            this.error.set(e);
        }
    }

    /** Links to the records pages; Payments needs finance access. */
    protected links(platform: string): [string, string][] {
        return (LINKS[platform] ?? []).filter(([, href]) => !['/admin/payments'].includes(href.split('?')[0]) || this.ctx.can('finance.read'));
    }
}
