/** Operational analytics: growth, activity and conversion trends across platforms. */
import { Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { label, num, pct, PLATFORM_COLOR, PLATFORM_LABEL } from '../core/format';
import { AdmChart, type ChartSpec } from '../ui/charts';
import { filterQs, OPS } from '../ui/ops';
import { UI } from '../ui/ui';
import { dayValue, type OverviewData } from './overview.types';

@Component({
    selector: 'adm-analytics-page',
    host: { class: 'adm-page' },
    imports: [UI, OPS, AdmChart],
    template: `
<adm-page-head [title]="'Analytics'" subtitle="Growth and activity trends. All figures come from synchronised platform data." />
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" />
    } @else if (view(); as v) {
        <adm-filter-bar [scope]="v.scope" />
        <adm-scope-banners [scope]="v.scope" />
        @if (v.charts; as c) {
            <div class="adm-grid adm-grid--kpi">
                <adm-kpi [value]="pct(v.m.completedTransactions, v.m.totalTransactions)" [hint]="v.successHint"><span>Payment success rate <adm-demo-chip [scope]="v.scope" /></span></adm-kpi>
                <adm-kpi label="Payment failure rate" [value]="pct(v.m.failedTransactions, v.m.totalTransactions)" />
                <adm-kpi label="New users" [value]="num(v.m.newUsers)" [hint]="v.usersHint" />
                <adm-kpi label="Refund rate" [value]="pct(v.m.refunds, v.m.completedTransactions)" hint="Refunds per completed payment" />
                <adm-kpi label="Active errands" [value]="num(v.m.activeErrands)" />
                <adm-kpi label="Travel bookings" [value]="num(v.m.travelBookings)" />
            </div>

            <div class="adm-grid adm-grid--2 adm-section-gap">
                <section class="adm-card"><div class="adm-card__head"><h2>New users per day</h2></div><adm-chart [spec]="c.newUsers" /></section>
                <section class="adm-card"><div class="adm-card__head"><h2>Payments per day</h2></div><adm-chart [spec]="c.payments" /></section>
                <section class="adm-card"><div class="adm-card__head"><h2>Activity mix</h2></div><adm-chart [spec]="c.activityMix" /></section>
                <section class="adm-card"><div class="adm-card__head"><h2>Completed payments by platform</h2></div><adm-chart [spec]="c.completedByPlatform" /></section>
            </div>

            <section class="adm-card adm-section-gap">
                <div class="adm-card__head"><h2>Payment status breakdown</h2></div>
                @if (v.status.length) {
                    <div class="adm-table-wrap">
                        <table class="adm-table">
                            <thead><tr><th scope="col">Status</th><th class="num" scope="col">Payments</th><th class="num" scope="col">Share</th></tr></thead>
                            <tbody>
                                @for (r of v.status; track r.status) {
                                    <tr><td>{{ label(r.status) }}</td><td class="num">{{ num(r.count) }}</td><td class="num">{{ pct(r.count, v.m.totalTransactions) }}</td></tr>
                                }
                            </tbody>
                        </table>
                    </div>
                } @else {
                    <adm-empty [title]="'Nothing to show'" text="Try changing the filters." />
                }
            </section>
        } @else {
            <div class="adm-card"><p>Analytics become available once at least one platform is connected and synchronised.</p></div>
        }
    } @else {
        <adm-skeleton cls="adm-skel--chart" [count]="2" />
    }
</div>`,
})
export class AnalyticsPage {
    private readonly api = inject(Api);
    private readonly ctx = inject(AdminContext);
    protected readonly num = num;
    protected readonly pct = pct;
    protected readonly label = label;

    protected readonly data = signal<OverviewData | null>(null);
    protected readonly error = signal<unknown>(null);
    private seq = 0;

    protected readonly view = computed(() => {
        const d = this.data();
        if (!d) return null;
        const { metrics: m, charts, scope } = d;
        const days = charts.transactionTrend.map((x) => x.day);
        const byPlatform = (rows: OverviewData['charts']['userGrowth']) =>
            scope.platforms.map((p) => ({ name: PLATFORM_LABEL[p], color: PLATFORM_COLOR[p], values: rows.map((r) => dayValue(r, p)) }));
        return {
            m, scope,
            status: charts.statusDistribution,
            successHint: `${num(m.completedTransactions)} of ${num(m.totalTransactions)} payments completed`,
            usersHint: `${num(m.totalUsers)} customers in total`,
            charts: !scope.platforms.length ? null : {
                newUsers: { type: 'line', title: 'New users per day', labels: days, kind: 'bar', series: byPlatform(charts.userGrowth) } as ChartSpec,
                payments: { type: 'line', title: 'Payments per day', labels: days, stacked: true, series: byPlatform(charts.transactionTrend) } as ChartSpec,
                activityMix: {
                    type: 'donut', title: 'Activity mix', centerLabel: 'Created',
                    items: [
                        { name: 'Marketplace orders', color: PLATFORM_COLOR['marketplace'], value: m.marketplaceOrders },
                        { name: 'Errand requests', color: PLATFORM_COLOR['errands'], value: m.errandRequests },
                        { name: 'Travel bookings', color: PLATFORM_COLOR['travel_tour'], value: m.travelBookings },
                    ],
                } as ChartSpec,
                completedByPlatform: {
                    type: 'bars', title: 'Completed payments by platform',
                    rows: charts.platformComparison.map((p) => ({ name: PLATFORM_LABEL[p.platform], color: PLATFORM_COLOR[p.platform], value: p.completed })),
                } as ChartSpec,
            },
        };
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => this.seq++);
        effect(() => {
            const q = this.ctx.query();
            untracked(() => void this.load(q));
        });
    }

    private async load(q: URLSearchParams): Promise<void> {
        const id = ++this.seq;
        this.data.set(null);
        this.error.set(null);
        try {
            const d = await this.api.get<OverviewData>(`/api/overview?${filterQs(q)}`);
            if (id !== this.seq) return;
            this.data.set(d);
        } catch (e) {
            if (id !== this.seq) return;
            this.error.set(e);
        }
    }
}
