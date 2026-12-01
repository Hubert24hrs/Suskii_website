/**
 * Read-only record tables mirrored from the platforms (transactions, orders, errands, bookings, people, disputes).
 * Management actions stay disabled until the owning platform exposes an API for them; the central admin never
 * changes platform records (or marks payments successful) on its own.
 */
import { Component, computed, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { type CsvColumn, dateOnly, dateTime, downloadCsv, label, money, PLATFORM_LABEL } from '../core/format';
import type { NavItem } from '../nav';
import { CURRENCY_NOTE, filterQs, OPS, type Scope } from '../ui/ops';
import { UI } from '../ui/ui';

/** A mirrored platform record (shape varies by resource). */
export type RecordRow = Record<string, any>;

/** What a table cell shows: plain text, the record reference, a platform chip or a status pill. */
type Cell =
    | { kind: 'text'; text: string }
    | { kind: 'id'; text: string; title: string | null }
    | { kind: 'platform'; platform: string }
    | { kind: 'pill'; status: unknown };

interface Col {
    label: string;
    key?: string;
    render?: (r: RecordRow) => Cell | string;
    num?: boolean;
    mono?: boolean;
    muted?: boolean;
    csv?: (r: RecordRow) => unknown;
}

const amount = (r: RecordRow): string => (r['amountMinor'] === null || r['amountMinor'] === undefined ? '—' : money(r['amountMinor'], r['currency']));
const id = (r: RecordRow): Cell => ({ kind: 'id', text: String(r['sourceId'] ?? ''), title: r['sourceId'] ?? null });
const plat = (r: RecordRow): Cell => ({ kind: 'platform', platform: r['platform'] });
const pill = (s: unknown): Cell => ({ kind: 'pill', status: s });
const related = (r: RecordRow): string => (r['relatedId'] ? `${label(r['relatedType'])} ${r['relatedId']}` : '—');

const TRANSACTIONS: Col[] = [
    { label: 'Reference', render: id, mono: true }, { label: 'Platform', render: plat }, { label: 'Type', render: (r) => label(r['type']) },
    { label: 'Status', render: (r) => pill(r['status']) }, { label: 'Amount', render: amount, num: true, csv: (r) => r['amountMinor'] },
    { label: 'Platform fee', render: (r) => money(r['feeMinor'], r['currency']), num: true, csv: (r) => r['feeMinor'] }, { label: 'Currency', key: 'currency' },
    { label: 'Method', key: 'method', muted: true }, { label: 'Related', render: related, muted: true },
    { label: 'Date', render: (r) => dateTime(r['occurredAt']), csv: (r) => r['occurredAt'] },
];
const ORDERS: Col[] = [
    { label: 'Order', render: id, mono: true }, { label: 'Platform', render: plat }, { label: 'Title', key: 'title' }, { label: 'Status', render: (r) => pill(r['status']) },
    { label: 'Amount', render: amount, num: true, csv: (r) => r['amountMinor'] }, { label: 'Currency', key: 'currency' }, { label: 'Customer', key: 'customerId', mono: true, muted: true },
    { label: 'Seller', key: 'providerId', mono: true, muted: true }, { label: 'Created', render: (r) => dateTime(r['createdAt']), csv: (r) => r['createdAt'] },
];
const USERS: Col[] = [
    { label: 'ID', render: id, mono: true }, { label: 'Platform', render: plat }, { label: 'Name', key: 'displayName' }, { label: 'Email', key: 'emailMasked', muted: true },
    { label: 'Country', key: 'country' }, { label: 'Status', render: (r) => (r['status'] ? pill(r['status']) : '—'), csv: (r) => r['status'] },
    { label: 'Verification', render: (r) => (r['verification'] ? pill(r['verification']) : '—'), csv: (r) => r['verification'] },
    { label: 'Registered', render: (r) => dateOnly(r['registeredAt']), csv: (r) => r['registeredAt'] },
];
const PAYMENTS = TRANSACTIONS.filter((c) => c.label !== 'Type');

const COLS: Record<string, Col[]> = {
    transactions: TRANSACTIONS,
    orders: ORDERS,
    bookings: [
        { label: 'Booking', render: id, mono: true }, { label: 'Package', key: 'title' }, { label: 'Status', render: (r) => pill(r['status']) },
        { label: 'Amount', render: amount, num: true, csv: (r) => r['amountMinor'] }, { label: 'Currency', key: 'currency' },
        { label: 'Travel date', render: (r) => dateOnly(r['travelDate']), csv: (r) => r['travelDate'] },
        { label: 'Customer', key: 'customerId', mono: true, muted: true }, { label: 'Booked', render: (r) => dateTime(r['createdAt']), csv: (r) => r['createdAt'] },
    ],
    users: USERS,
    disputes: [
        { label: 'Dispute', render: id, mono: true }, { label: 'Platform', render: plat }, { label: 'Status', render: (r) => pill(r['status']) }, { label: 'Reason', key: 'reason' },
        { label: 'Amount', render: amount, num: true, csv: (r) => r['amountMinor'] }, { label: 'Currency', key: 'currency' },
        { label: 'Related', render: related, muted: true }, { label: 'Opened', render: (r) => dateTime(r['openedAt']), csv: (r) => r['openedAt'] },
        { label: 'Resolved', render: (r) => dateTime(r['resolvedAt']), csv: (r) => r['resolvedAt'] },
    ],
    payments: PAYMENTS,
    commissions: PAYMENTS,
    refunds: PAYMENTS.filter((c) => c.label !== 'Platform fee'),
    requests: ORDERS.map((c) => (c.label === 'Order' ? { ...c, label: 'Request' } : c.label === 'Seller' ? { ...c, label: 'Provider' } : c)),
    providers: [...USERS.slice(0, 2), { label: 'Type', render: (r) => label(r['kind']) }, ...USERS.slice(2)],
};

const TX_STATUSES = ['completed', 'pending', 'failed', 'refunded', 'reversed', 'cancelled'];
const USER_STATUSES = ['active', 'suspended', 'inactive'];
const STATUSES: Record<string, string[]> = {
    transactions: TX_STATUSES,
    orders: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'completed', 'cancelled'],
    requests: ['open', 'accepted', 'in_progress', 'completed', 'cancelled'],
    bookings: ['pending', 'confirmed', 'completed', 'cancelled'],
    users: USER_STATUSES,
    disputes: ['open', 'under_review', 'resolved', 'rejected'],
    payments: TX_STATUSES, commissions: TX_STATUSES, refunds: TX_STATUSES, providers: USER_STATUSES,
};

/** Operations the brief lists but no platform API currently provides; shown disabled, never simulated. */
const UNSUPPORTED_ACTIONS: Record<string, string[]> = {
    transactions: ['Issue refund', 'Reverse transaction'], payments: ['Issue refund', 'Retry payment'], refunds: ['Approve refund', 'Reject refund'],
    commissions: ['Adjust commission'], orders: ['Cancel order', 'Update status'], requests: ['Reassign provider', 'Cancel request'],
    bookings: ['Cancel booking', 'Change travel date'], users: ['Suspend account', 'Verify account'], providers: ['Suspend', 'Approve verification'],
    disputes: ['Resolve dispute', 'Escalate'],
};

const TITLES: Record<string, [string, string]> = {
    transactions: ['Transactions', 'Every payment, refund and commission mirrored from the platforms.'],
    orders: ['Orders', 'Marketplace orders.'],
    requests: ['Errands', 'Errand requests from the Errands platform.'],
    bookings: ['Travel & Bookings', 'Bookings from the Travel & Tour platform.'],
    users: ['Customers', 'Customers registered on each platform. Personal data stays on the platforms; emails are masked.'],
    providers: ['Sellers & Providers', 'Marketplace sellers and Errands service providers.'],
    payments: ['Payments', 'Payment status exactly as reported by each platform.'],
    commissions: ['Commissions', 'Platform commissions earned.'],
};

const MONEY_RESOURCES = ['transactions', 'payments', 'commissions', 'refunds'];
const UNSUPPORTED_TITLE = 'Not available: the platform API does not provide this operation yet.';

interface RecordsResponse { items: RecordRow[]; total: number; pageSize: number; scope: Scope; unsupported?: string[] }

/** Same rendering as the legacy table() cell: render(r) or r[key], with "—" for null/undefined. */
function toCell(c: Col, r: RecordRow): Cell {
    const v = c.render ? c.render(r) : r[c.key ?? ''];
    if (v === null || v === undefined) return { kind: 'text', text: '—' };
    if (typeof v === 'object' && 'kind' in v) return v as Cell;
    return { kind: 'text', text: v === false ? '' : String(v) };
}

function formatValue(k: string, v: unknown, r: RecordRow): string {
    if (v === null || v === undefined || v === '') return '—';
    if (k === 'platform') return PLATFORM_LABEL[v as string] ?? String(v);
    if (/Minor$/.test(k)) return `${money(v as number, r['currency'])} (${v} minor units)`;
    if (/At$|Date$/.test(k)) return dateTime(v);
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    return String(v);
}

/**
 * The records list for one resource: filters, scope warnings, toolbar (disabled management actions, CSV export),
 * table, pager and the read-only detail modal. Used by the records pages and by Refunds & Disputes.
 */
@Component({
    selector: 'adm-records-table',
    host: { class: 'adm-host' },
    imports: [UI, OPS],
    template: `
@if (error(); as e) {
    <adm-error-state [error]="e" [retryable]="true" (retry)="reload()" />
} @else if (data(); as d) {
    <adm-filter-bar [scope]="d.scope" [allowAllRange]="true">
        <select class="adm-select" aria-label="Status" (change)="ctx.setQuery({ status: $any($event.target).value || null, page: null })">
            <option value="">Any status</option>
            @for (s of statuses(); track s) {<option [value]="s" [selected]="q().get('status') === s">{{ label(s) }}</option>}
        </select>
        <input #search type="search" class="adm-input" placeholder="Search reference or name" [value]="q().get('q') || ''" aria-label="Search records"
            (keydown.enter)="ctx.setQuery({ q: search.value.trim() || null, page: null })">
        @if (hasCurrency()) {
            <input #cur class="adm-input" style="min-width: 90px; width: 90px" placeholder="Currency" maxlength="3" [value]="q().get('currency') || ''" aria-label="Currency code"
                (keydown.enter)="ctx.setQuery({ currency: cur.value.trim().toUpperCase() || null, page: null })">
        }
    </adm-filter-bar>
    <adm-scope-banners [scope]="d.scope" />

    @if (d.unsupported?.length) {
        <adm-banner kind="info">{{ unsupportedText(d.unsupported!) }}</adm-banner>
    }
    <div class="adm-card__head">
        <div class="adm-actions"><adm-demo-chip [scope]="d.scope" /><span class="adm-kpi__hint">{{ hint() }}</span></div>
        <div class="adm-actions">
            @for (a of actions(); track a) {<button class="btn btn--ghost btn--sm" type="button" disabled [title]="unsupportedTitle">{{ a }}</button>}
            <button class="btn btn--ghost btn--sm" type="button" [disabled]="!d.items.length" (click)="exportCsv(d)"><svg admIcon="download" cls="icon icon--sm"></svg>Export CSV</button>
        </div>
    </div>

    @if (rows().length) {
        <div class="adm-table-wrap">
            <table class="adm-table">
                <thead><tr>@for (c of cols(); track $index) {<th [class.num]="c.num" scope="col">{{ c.label }}</th>}</tr></thead>
                <tbody>
                    @for (row of rows(); track $index) {
                        <tr class="is-clickable" tabindex="0" (click)="open(row.r)" (keydown.enter)="open(row.r)">
                            @for (cell of row.cells; track $index; let i = $index) {
                                <td [class.num]="cols()[i].num" [class.mono]="cols()[i].mono" [class.muted]="cols()[i].muted">
                                    @switch (cell.kind) {
                                        @case ('id') {<span [attr.title]="$any(cell).title">{{ $any(cell).text }}</span>}
                                        @case ('platform') {<adm-platform-chip [platform]="$any(cell).platform" />}
                                        @case ('pill') {<adm-pill [status]="$any(cell).status" />}
                                        @default {<ng-container>{{ $any(cell).text }}</ng-container>}
                                    }
                                </td>
                            }
                        </tr>
                    }
                </tbody>
            </table>
        </div>
    } @else if (!d.scope.platforms.length) {
        <adm-empty [title]="'No connected platform data'" text="Records appear here after a platform is connected and synchronised in Integrations." icon="integrations" />
    } @else {
        <adm-empty [title]="'No records match'" text="Try a different period, status or search." />
    }
    @if (d.total > d.pageSize) {
        <adm-pager [page]="page()" [pageSize]="d.pageSize" [total]="d.total" (pageChange)="ctx.setQuery({ page: $event })" />
    }
} @else {
    <adm-skeleton cls="adm-skel--row" [count]="8" />
}

@if (detail(); as dt) {
    <adm-modal [title]="dt.title" [wide]="true" (closed)="detail.set(null)">
        <div>
            @if (dt.r['isDemo']) {
                <div class="adm-banner adm-banner--demo"><span class="adm-demo-chip">DEMO MODE</span><div>Synthetic record — not a real customer or transaction.</div></div>
            }
            <dl class="adm-kv">
                @for (kv of dt.kv; track $index) {<dt>{{ kv[0] }}</dt><dd>{{ kv[1] }}</dd>}
            </dl>
            @if (dt.attrs) {
                <div class="adm-section-gap"><h3 style="font-size: .9rem; margin-bottom: 6px">Original platform fields</h3><pre class="adm-code">{{ dt.attrs }}</pre></div>
            }
            <div class="adm-section-gap adm-actions">
                @for (a of dt.actions; track a) {<button class="btn btn--ghost btn--sm" type="button" disabled [title]="unsupportedTitle">{{ a }}</button>}
                <small class="adm-kpi__hint">Changes are made on the owning platform. The central admin does not modify platform records.</small>
            </div>
        </div>
    </adm-modal>
}`,
})
export class RecordsTable {
    private readonly api = inject(Api);
    protected readonly ctx = inject(AdminContext);
    readonly resource = input.required<string>();

    protected readonly label = label;
    protected readonly unsupportedTitle = UNSUPPORTED_TITLE;
    protected readonly q = this.ctx.query;
    protected readonly data = signal<RecordsResponse | null>(null);
    protected readonly error = signal<unknown>(null);
    protected readonly detail = signal<{ r: RecordRow; title: string; kv: [string, string][]; attrs: string | null; actions: string[] } | null>(null);
    /** The page number the current data was loaded for. */
    protected readonly page = signal(1);
    /** The resource the current data was loaded for. */
    private readonly loaded = signal('');
    private seq = 0;

    protected readonly cols = computed(() => COLS[this.loaded()] ?? COLS['transactions']);
    protected readonly statuses = computed(() => STATUSES[this.loaded()] ?? []);
    protected readonly actions = computed(() => UNSUPPORTED_ACTIONS[this.loaded()] ?? []);
    protected readonly hasCurrency = computed(() => !!COLS[this.loaded()]?.some((c) => c.label === 'Currency'));
    protected readonly hint = computed(() => (MONEY_RESOURCES.includes(this.loaded()) ? CURRENCY_NOTE : 'Read-only mirror of platform records.'));
    protected readonly rows = computed(() => {
        const cols = this.cols();
        return (this.data()?.items ?? []).map((r) => ({ r, cells: cols.map((c) => toCell(c, r)) }));
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => this.seq++);
        effect(() => {
            const q = this.ctx.query();
            const resource = this.resource();
            untracked(() => void this.load(q, resource));
        });
    }

    protected reload(): void {
        void this.load(this.ctx.query(), this.resource());
    }

    private async load(q: URLSearchParams, resource: string): Promise<void> {
        const id = ++this.seq;
        const page = Math.max(1, Number(q.get('page')) || 1);
        this.data.set(null);
        this.error.set(null);
        const qs = filterQs(q, { page, status: q.get('status'), currency: q.get('currency'), q: q.get('q') }, { defaultRange: 'all' });
        try {
            const d = await this.api.get<RecordsResponse>(`/api/records/${resource}?${qs}`);
            if (id !== this.seq) return;
            this.page.set(page);
            this.loaded.set(resource);
            this.data.set(d);
        } catch (e) {
            if (id !== this.seq) return;
            this.error.set(e);
        }
    }

    protected unsupportedText(platforms: string[]): string {
        const many = platforms.length > 1;
        return `${platforms.map((p) => PLATFORM_LABEL[p]).join(', ')} ${many ? 'do' : 'does'} not provide ${label(this.loaded())} data, so ${many ? 'they are' : 'it is'} not included here.`;
    }

    protected exportCsv(d: RecordsResponse): void {
        const columns: CsvColumn<RecordRow>[] = this.cols().map((c) => ({ label: c.label, csv: c.csv ?? ((r: RecordRow) => (c.key ? r[c.key] : r['sourceId'])) }));
        downloadCsv(`suskii-${d.scope.kind === 'demo' ? 'DEMO-' : ''}${this.loaded()}-page${this.page()}.csv`, columns, d.items);
    }

    protected open(r: RecordRow): void {
        const resource = this.loaded();
        const kv = Object.entries(r).filter(([k]) => k !== 'attributes')
            .map(([k, v]): [string, string] => [label(k.replace(/([A-Z])/g, ' $1').toLowerCase()), formatValue(k, v, r)]);
        const attrs = r['attributes'] && Object.keys(r['attributes']).length ? JSON.stringify(r['attributes'], null, 2) : null;
        this.detail.set({ r, title: `${label(resource)} ${r['sourceId']}`, kv, attrs, actions: UNSUPPORTED_ACTIONS[resource] ?? [] });
    }
}

/** A records page (Transactions, Orders, Errands, Bookings, Customers, Providers, Payments, Commissions). */
@Component({
    selector: 'adm-records-page',
    host: { class: 'adm-page' },
    imports: [UI, RecordsTable],
    template: `
<adm-page-head [title]="title" [subtitle]="subtitle" />
<div><adm-records-table [resource]="resource" /></div>`,
})
export class RecordsPage {
    private readonly item = inject(ActivatedRoute).snapshot.data['item'] as NavItem;
    protected readonly resource = this.item.resource ?? '';
    protected readonly title = (TITLES[this.resource] ?? [this.item.label, ''])[0];
    protected readonly subtitle = (TITLES[this.resource] ?? [this.item.label, ''])[1];
}
