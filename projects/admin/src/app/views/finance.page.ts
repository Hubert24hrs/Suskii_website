/** Financial reports: per-currency and per-platform figures built only from completed payments. */
import { Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { compactMoney, type CsvColumn, downloadCsv, money, num, PLATFORM_COLOR, PLATFORM_LABEL } from '../core/format';
import { AdmChart, type ChartSpec } from '../ui/charts';
import { CURRENCY_NOTE, filterQs, OPS } from '../ui/ops';
import { UI } from '../ui/ui';
import type { OverviewData } from './overview.types';

interface CurrencyRow { currency: string; gtv: number; revenue: number; refunds: number; commissions: number; pending: number }
interface PlatformRow { platform: string; currency: string; transactions: number; completed: number; gtv: number | null; revenue: number | null }

type MoneyKey<T> = { [K in keyof T]: T[K] extends number | null ? K : never }[keyof T] & string;
const mcol = <T extends { currency: string }>(labelText: string, key: MoneyKey<T>): CsvColumn<T> => ({ label: labelText, csv: (r) => r[key] });

const CURRENCY_COLS: CsvColumn<CurrencyRow>[] = [
    { label: 'Currency', key: 'currency' }, mcol('Gross transaction value', 'gtv'), mcol('Platform revenue', 'revenue'),
    mcol('Refunded', 'refunds'), mcol('Commissions', 'commissions'), mcol('Pending (not revenue)', 'pending'),
];
const PLATFORM_COLS: CsvColumn<PlatformRow>[] = [
    { label: 'Platform', csv: (r) => r.platform }, { label: 'Currency', key: 'currency' },
    { label: 'Payments', csv: (r) => r.transactions }, { label: 'Completed', csv: (r) => r.completed },
    mcol('Gross transaction value', 'gtv'), mcol('Platform revenue', 'revenue'),
];
const PAYOUT_REPORTS = ['Payout report', 'Settlement reconciliation', 'Tax summary'];

@Component({
    selector: 'adm-finance-page',
    host: { class: 'adm-page' },
    imports: [UI, OPS, AdmChart],
    template: `
<adm-page-head [title]="'Financial Reports'" subtitle="Gross transaction value, platform revenue, refunds and commissions by currency and platform." />
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" />
    } @else if (view(); as v) {
        <adm-filter-bar [scope]="v.scope" />
        <adm-scope-banners [scope]="v.scope" />
        <div class="adm-banner adm-banner--info"><svg admIcon="info"></svg><div>Revenue counts platform fees on completed payments only. Pending, failed, refunded and reversed payments are excluded. {{ currencyNote }}</div></div>

        <section class="adm-card">
            <div class="adm-card__head">
                <div><h2>By currency <adm-demo-chip [scope]="v.scope" /></h2><p>{{ v.period }}</p></div>
                <button class="btn btn--ghost btn--sm" type="button" [disabled]="!v.byCurrency.length" (click)="exportCurrency(v.byCurrency)"><svg admIcon="download" cls="icon icon--sm"></svg>Export CSV</button>
            </div>
            @if (v.byCurrency.length) {
                <div class="adm-table-wrap">
                    <table class="adm-table">
                        <thead><tr>
                            <th scope="col">Currency</th><th class="num" scope="col">Gross transaction value</th><th class="num" scope="col">Platform revenue</th>
                            <th class="num" scope="col">Refunded</th><th class="num" scope="col">Commissions</th><th class="num" scope="col">Pending (not revenue)</th>
                        </tr></thead>
                        <tbody>
                            @for (r of v.byCurrency; track r.currency) {
                                <tr>
                                    <td>{{ r.currency }}</td>
                                    <td class="num">{{ money(r.gtv, r.currency) }}</td>
                                    <td class="num">{{ money(r.revenue, r.currency) }}</td>
                                    <td class="num">{{ money(r.refunds, r.currency) }}</td>
                                    <td class="num">{{ money(r.commissions, r.currency) }}</td>
                                    <td class="num">{{ money(r.pending, r.currency) }}</td>
                                </tr>
                            }
                        </tbody>
                    </table>
                </div>
            } @else {
                <adm-empty [title]="'Nothing to show'" text="Try changing the filters." />
            }
        </section>

        <section class="adm-card adm-section-gap">
            <div class="adm-card__head">
                <h2>By platform</h2>
                <button class="btn btn--ghost btn--sm" type="button" [disabled]="!v.platRows.length" (click)="exportPlatform(v.platRows)"><svg admIcon="download" cls="icon icon--sm"></svg>Export CSV</button>
            </div>
            @if (v.platRows.length) {
                <div class="adm-table-wrap">
                    <table class="adm-table">
                        <thead><tr>
                            <th scope="col">Platform</th><th scope="col">Currency</th><th class="num" scope="col">Payments</th><th class="num" scope="col">Completed</th>
                            <th class="num" scope="col">Gross transaction value</th><th class="num" scope="col">Platform revenue</th>
                        </tr></thead>
                        <tbody>
                            @for (r of v.platRows; track $index) {
                                <tr>
                                    <td>{{ names[r.platform] || '—' }}</td>
                                    <td>{{ r.currency }}</td>
                                    <td class="num">{{ num(r.transactions) }}</td>
                                    <td class="num">{{ num(r.completed) }}</td>
                                    <td class="num">{{ money(r.gtv, r.currency) }}</td>
                                    <td class="num">{{ money(r.revenue, r.currency) }}</td>
                                </tr>
                            }
                        </tbody>
                    </table>
                </div>
            } @else {
                <adm-empty [title]="'Nothing to show'" text="Try changing the filters." />
            }
        </section>

        @if (v.dailyRevenue.length) {
            <div class="adm-grid adm-grid--2 adm-section-gap">
                @for (r of v.dailyRevenue; track r.currency) {
                    <section class="adm-card"><div class="adm-card__head"><h2>Daily revenue ({{ r.currency }})</h2></div><adm-chart [spec]="r.spec" /></section>
                }
            </div>
        }

        <section class="adm-card adm-section-gap">
            <h2 style="font-size: 1rem; margin-bottom: 6px">Settlement, payouts and reconciliation</h2>
            <p class="adm-kpi__hint">Payout and settlement reports need each platform’s payout API, which has not been provided yet. Until then these reports are unavailable rather than estimated.</p>
            <div class="adm-actions" style="margin-top: 10px">
                @for (t of payoutReports; track t) {<button class="btn btn--ghost btn--sm" type="button" disabled title="Requires platform payout APIs">{{ t }}</button>}
            </div>
        </section>
    } @else {
        <adm-skeleton cls="adm-skel--chart" />
    }
</div>`,
})
export class FinancePage {
    private readonly api = inject(Api);
    private readonly ctx = inject(AdminContext);
    protected readonly num = num;
    protected readonly money = money;
    protected readonly names = PLATFORM_LABEL;
    protected readonly currencyNote = CURRENCY_NOTE;
    protected readonly payoutReports = PAYOUT_REPORTS;

    protected readonly data = signal<OverviewData | null>(null);
    protected readonly error = signal<unknown>(null);
    private seq = 0;

    protected readonly view = computed(() => {
        const d = this.data();
        if (!d) return null;
        const { metrics: m, charts, scope, currencies } = d;
        const allCurrencies = [...new Set([...currencies, ...Object.keys(m.refundAmount ?? {}), ...Object.keys(m.commissions ?? {}), ...Object.keys(m.pendingPaymentsAmount ?? {})])].sort();
        const byCurrency: CurrencyRow[] = allCurrencies.map((c) => ({
            currency: c,
            gtv: m.grossTransactionValue?.[c] ?? 0, revenue: m.platformRevenue?.[c] ?? 0, refunds: m.refundAmount?.[c] ?? 0,
            commissions: m.commissions?.[c] ?? 0, pending: m.pendingPaymentsAmount?.[c] ?? 0,
        }));
        const platRows: PlatformRow[] = charts.platformComparison.flatMap((p): PlatformRow[] => {
            const cs = [...new Set([...Object.keys(p.gtv), ...Object.keys(p.revenue)])].sort();
            return cs.length ? cs.map((c) => ({ platform: p.platform, currency: c, transactions: p.transactions, completed: p.completed, gtv: p.gtv[c] ?? 0, revenue: p.revenue[c] ?? 0 }))
                : [{ platform: p.platform, currency: '', transactions: p.transactions, completed: p.completed, gtv: null, revenue: null }];
        });
        const trend = charts.revenueTrend;
        const dailyRevenue = trend && Object.keys(trend).length
            ? Object.entries(trend).map(([c, series]) => ({
                currency: c,
                spec: {
                    type: 'line', title: `Daily revenue in ${c}`, labels: series.map((x) => x.day), format: (v: number) => compactMoney(v, c),
                    series: [{ name: c, color: PLATFORM_COLOR['travel_tour'], values: series.map((x) => x.value) }],
                } as ChartSpec,
            }))
            : [];
        return {
            scope, byCurrency, platRows, dailyRevenue,
            period: `${d.range.preset === 'custom' ? 'Custom period' : `Period: ${d.range.preset}`} · UTC`,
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

    private demoPrefix(): string { return this.data()?.scope.kind === 'demo' ? 'DEMO-' : ''; }

    protected exportCurrency(rows: CurrencyRow[]): void {
        downloadCsv(`suskii-${this.demoPrefix()}finance-by-currency.csv`, CURRENCY_COLS, rows);
    }

    protected exportPlatform(rows: PlatformRow[]): void {
        downloadCsv(`suskii-${this.demoPrefix()}finance-by-platform.csv`, PLATFORM_COLS, rows);
    }
}
