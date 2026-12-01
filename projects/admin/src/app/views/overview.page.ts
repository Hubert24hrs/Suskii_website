/** Executive overview: KPIs, trends and platform status for the selected platforms, period and data kind. */
import { Component, computed, DestroyRef, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { compactMoney, dateTime, downloadCsv, label, num, PLATFORM_COLOR, PLATFORM_LABEL } from '../core/format';
import { AdmChart, type ChartSpec } from '../ui/charts';
import { CURRENCY_NOTE, filterQs, OPS } from '../ui/ops';
import { UI } from '../ui/ui';
import { dayValue, type MoneyMap, type OverviewData } from './overview.types';

const STATUS_COLOR: Record<string, string> = { completed: '#067647', pending: '#DC6803', failed: '#B42318', refunded: '#667085', reversed: '#98A2B3', cancelled: '#D0D5DD' };

function amountHint(map: MoneyMap | null): string {
    const parts = Object.entries(map ?? {}).filter(([, v]) => v).map(([c, v]) => compactMoney(v, c));
    return parts.length ? `Refunded: ${parts.join(' · ')}` : 'No completed refunds';
}

@Component({
    selector: 'adm-overview-page',
    host: { class: 'adm-page' },
    imports: [UI, OPS, AdmChart],
    template: `
<adm-page-head [title]="'Overview'" subtitle="Company-wide performance across the SUSKII platforms.">
    @if (data(); as d) {
        <span class="adm-kpi__hint" [title]="dateTime(d.generatedAt)">Updated {{ dateTime(d.generatedAt) }} · UTC</span>
        <button class="btn btn--ghost btn--sm" type="button" (click)="reload()"><svg admIcon="refresh" cls="icon icon--sm"></svg>Refresh</button>
        <button class="btn btn--ghost btn--sm" type="button" (click)="exportCsv(d)"><svg admIcon="download" cls="icon icon--sm"></svg>Export CSV</button>
    }
</adm-page-head>
<div>
    @if (error(); as e) {
        <adm-filter-bar />
        <adm-error-state [error]="e" [retryable]="true" (retry)="reload()" />
    } @else if (view(); as v) {
        <adm-filter-bar [scope]="v.scope" />
        <adm-scope-banners [scope]="v.scope" />
        <div class="adm-grid adm-grid--kpi">
            <adm-kpi [value]="num(v.m.totalUsers)" hint="Registered customers on the selected platforms"><span>Total users <adm-demo-chip [scope]="v.scope" /></span></adm-kpi>
            <adm-kpi label="New users" [value]="num(v.m.newUsers)" hint="Registered in this period" />
            <adm-kpi label="Total transactions" [value]="num(v.m.totalTransactions)" hint="Payments of any status" />
            <adm-kpi label="Completed transactions" [value]="num(v.m.completedTransactions)" />
            <adm-kpi label="Failed transactions" [value]="num(v.m.failedTransactions)" />
            <adm-kpi label="Pending payments" [value]="num(v.m.pendingPayments)" hint="Not counted as revenue" />
            <adm-kpi label="Gross transaction value" [money]="v.m.grossTransactionValue ?? {}" [restricted]="!v.finance" hint="Completed payments only" />
            <adm-kpi label="Platform revenue" [money]="v.m.platformRevenue ?? {}" [restricted]="!v.finance" hint="Fees on completed payments only" />
            <adm-kpi label="Refunds" [value]="num(v.m.refunds)" [hint]="v.refundHint" />
            <adm-kpi label="Commissions" [money]="v.m.commissions ?? {}" [restricted]="!v.finance" />
            <adm-kpi label="Marketplace orders" [value]="num(v.m.marketplaceOrders)" />
            <adm-kpi label="Active errands" [value]="num(v.m.activeErrands)" [hint]="v.errandHint" />
            <adm-kpi label="Travel bookings" [value]="num(v.m.travelBookings)" />
            <adm-kpi label="Pending disputes" [value]="num(v.m.pendingDisputes)" />
        </div>

        @if (v.charts; as c) {
            <div class="adm-grid adm-grid--2 adm-section-gap">
                <section class="adm-card">
                    <div class="adm-card__head"><div><h2>Transaction trend</h2><p>Payments per day, by platform</p></div></div>
                    <adm-chart [spec]="c.transactionTrend" />
                </section>
                @if (revenueCurrencies(); as currencies) {
                    <section class="adm-card">
                        <div class="adm-card__head">
                            <div><h2>Revenue trend</h2><p>Fees on completed payments, per currency</p></div>
                            @if (currencies.length >= 2) {
                                <select class="adm-select" aria-label="Currency" (change)="revenueCurrency.set($any($event.target).value)">
                                    @for (cur of currencies; track cur) {<option [value]="cur">{{ cur }}</option>}
                                </select>
                            }
                        </div>
                        <div>
                            @if (revenueSpec(); as spec) {<adm-chart [spec]="spec" />}
                            @else {<p class="adm-kpi__hint">No completed payments in this period.</p>}
                        </div>
                    </section>
                } @else {
                    <section class="adm-card">
                        <div class="adm-card__head"><div><h2>Revenue trend</h2></div></div>
                        <p class="adm-kpi__hint">Revenue is visible to finance roles only.</p>
                    </section>
                }
            </div>

            <div class="adm-grid adm-grid--3 adm-section-gap">
                <section class="adm-card">
                    <div class="adm-card__head"><div><h2>Platform comparison</h2><p>Payments in period</p></div></div>
                    <adm-chart [spec]="c.platformComparison" />
                </section>
                <section class="adm-card">
                    <div class="adm-card__head"><div><h2>Transaction status</h2><p>Share of payments by status</p></div></div>
                    <adm-chart [spec]="c.statusDistribution" />
                </section>
                @if (contributionCurrencies(); as currencies) {
                    <section class="adm-card">
                        <div class="adm-card__head">
                            <div><h2>Revenue contribution</h2><p>By platform, per currency</p></div>
                            @if (currencies.length >= 2) {
                                <select class="adm-select" aria-label="Currency" (change)="contributionCurrency.set($any($event.target).value)">
                                    @for (cur of currencies; track cur) {<option [value]="cur">{{ cur }}</option>}
                                </select>
                            }
                        </div>
                        <div>
                            @if (contributionSpec(); as spec) {<adm-chart [spec]="spec" />}
                            @else {<p class="adm-kpi__hint">No revenue in this period.</p>}
                        </div>
                    </section>
                }
            </div>

            <div class="adm-grid adm-grid--2 adm-section-gap">
                <section class="adm-card">
                    <div class="adm-card__head"><div><h2>User growth</h2><p>Cumulative new customers in period</p></div></div>
                    <adm-chart [spec]="c.userGrowth" />
                </section>
                <section class="adm-card">
                    <div class="adm-card__head"><div><h2>Orders, errands and bookings</h2><p>Created per day</p></div></div>
                    <adm-chart [spec]="c.ordersAndBookings" />
                </section>
            </div>
        } @else {
            <div class="adm-card adm-section-gap">
                <h2 style="font-size: 1rem; margin-bottom: 6px">No platform data yet</h2>
                <p>Figures appear here once a platform is connected and has completed a successful synchronisation. Nothing is estimated or invented in the meantime.</p>
                @if (ctx.can('integrations.read')) {<p style="margin-top: 10px"><a class="btn btn--dark btn--sm" href="/admin/integrations">Open Integrations</a></p>}
            </div>
        }

        <div class="adm-card__head adm-section-gap"><h2>Platform status</h2><p>{{ currencyNote }}</p></div>
        <adm-source-list [scope]="v.scope" />
    } @else {
        <div class="adm-grid adm-grid--kpi"><adm-skeleton cls="adm-skel--kpi" [count]="8" /></div>
        <div class="adm-section-gap"><adm-skeleton cls="adm-skel--chart" /></div>
    }
</div>`,
})
export class OverviewPage {
    private readonly api = inject(Api);
    protected readonly ctx = inject(AdminContext);
    protected readonly num = num;
    protected readonly dateTime = dateTime;
    protected readonly currencyNote = CURRENCY_NOTE;

    protected readonly data = signal<OverviewData | null>(null);
    protected readonly error = signal<unknown>(null);
    private readonly refresh = signal(0);
    private seq = 0;

    protected readonly view = computed(() => {
        const d = this.data();
        if (!d) return null;
        const { metrics: m, charts, scope } = d;
        const finance = m.grossTransactionValue !== null;
        const noData = !scope.platforms.length;
        const days = charts.transactionTrend.map((x) => x.day);
        const byPlatform = (rows: OverviewData['charts']['userGrowth'], key: (p: string) => string) =>
            scope.platforms.map((p) => ({ name: PLATFORM_LABEL[p], color: PLATFORM_COLOR[p], values: rows.map((r) => dayValue(r, key(p))) }));
        return {
            m, scope, finance,
            refundHint: finance ? amountHint(m.refundAmount) : null,
            errandHint: `${num(m.errandRequests)} errand requests in period`,
            charts: noData ? null : {
                transactionTrend: { type: 'line', title: 'Transaction trend', labels: days, series: byPlatform(charts.transactionTrend, (p) => p) } as ChartSpec,
                platformComparison: {
                    type: 'bars', title: 'Platform comparison',
                    rows: charts.platformComparison.map((p) => ({ name: PLATFORM_LABEL[p.platform], color: PLATFORM_COLOR[p.platform], value: p.transactions })),
                } as ChartSpec,
                statusDistribution: {
                    type: 'donut', title: 'Transaction status distribution', centerLabel: 'Payments',
                    items: charts.statusDistribution.map((s) => ({ name: label(s.status), color: STATUS_COLOR[s.status], value: s.count })),
                } as ChartSpec,
                userGrowth: { type: 'line', title: 'User growth', labels: days, series: byPlatform(charts.userGrowth, (p) => `${p}_cumulative`) } as ChartSpec,
                ordersAndBookings: {
                    type: 'line', title: 'Orders, errands and bookings', labels: days, kind: 'bar',
                    series: [
                        { name: 'Marketplace orders', color: PLATFORM_COLOR['marketplace'], values: charts.ordersAndBookings.map((x) => x.orders) },
                        { name: 'Errand requests', color: PLATFORM_COLOR['errands'], values: charts.ordersAndBookings.map((x) => x.errands) },
                        { name: 'Travel bookings', color: PLATFORM_COLOR['travel_tour'], values: charts.ordersAndBookings.map((x) => x.bookings) },
                    ],
                } as ChartSpec,
            },
        };
    });

    /** Currencies of the revenue trend; null when the trend is withheld (no finance access). */
    protected readonly revenueCurrencies = computed(() => {
        const t = this.data()?.charts.revenueTrend;
        return t ? Object.keys(t) : null;
    });
    protected readonly revenueCurrency = linkedSignal<string | undefined>(() => this.revenueCurrencies()?.[0]);
    protected readonly revenueSpec = computed<ChartSpec | null>(() => {
        const c = this.revenueCurrency();
        const d = this.data();
        const trend = d?.charts.revenueTrend;
        if (!c || !d || !trend?.[c]) return null;
        return {
            type: 'line', title: `Platform revenue (${c})`, labels: d.charts.transactionTrend.map((x) => x.day),
            format: (v: number) => compactMoney(v, c),
            series: [{ name: `Revenue (${c})`, color: '#4F46E5', values: trend[c].map((x) => x.value) }],
        };
    });

    /** Currencies of the revenue contribution; null when withheld. */
    protected readonly contributionCurrencies = computed(() => {
        const t = this.data()?.charts.revenueContribution;
        return t ? Object.keys(t) : null;
    });
    protected readonly contributionCurrency = linkedSignal<string | undefined>(() => this.contributionCurrencies()?.[0]);
    protected readonly contributionSpec = computed<ChartSpec | null>(() => {
        const c = this.contributionCurrency();
        const contrib = this.data()?.charts.revenueContribution;
        if (!c || !contrib?.[c]) return null;
        return {
            type: 'donut', title: `Revenue contribution (${c})`, centerLabel: c, format: (v: number) => compactMoney(v, c),
            items: contrib[c].map((x) => ({ name: PLATFORM_LABEL[x.platform], color: PLATFORM_COLOR[x.platform], value: x.value })),
        };
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => this.seq++);
        effect(() => {
            const q = this.ctx.query();
            this.refresh();
            untracked(() => void this.load(q));
        });
    }

    /** Refresh / Try again: reload the page with the same filters (legacy navigate to the same URL). */
    protected reload(): void { this.refresh.update((n) => n + 1); }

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

    protected exportCsv(data: OverviewData): void {
        const m = data.metrics;
        const rows: { metric: string; value: unknown; currency: string }[] = [];
        const push = (metric: string, value: unknown, currency = '') => rows.push({ metric, value, currency });
        for (const key of ['totalUsers', 'newUsers', 'totalTransactions', 'completedTransactions', 'failedTransactions', 'pendingPayments', 'refunds', 'marketplaceOrders', 'activeErrands', 'errandRequests', 'travelBookings', 'pendingDisputes']) push(key, m[key]);
        for (const key of ['grossTransactionValue', 'platformRevenue', 'refundAmount', 'commissions', 'pendingPaymentsAmount']) {
            const map = m[key] as MoneyMap | null;
            if (map) for (const [c, v] of Object.entries(map)) push(`${key} (minor units)`, v, c);
        }
        const kind = data.scope.kind === 'demo' ? 'DEMO-' : '';
        downloadCsv(`suskii-${kind}overview-${data.range.preset}-${new Date().toISOString().slice(0, 10)}.csv`,
            [{ label: 'Metric', key: 'metric' }, { label: 'Value', key: 'value' }, { label: 'Currency', key: 'currency' }, { label: 'Data', csv: () => data.scope.kind }], rows);
    }
}
