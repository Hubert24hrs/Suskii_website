/** Append-only audit log of sign-ins and every sensitive change. */
import { Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { type CsvColumn, dateTime, downloadCsv, label } from '../core/format';
import { UI } from '../ui/ui';

interface AuditEntry {
    id: string; at: string; actor_email: string | null; action: string; outcome: string;
    target_type: string | null; target_id: string | null; ip: string | null; metadata: unknown;
}
interface AuditList { items: AuditEntry[]; total: number; page: number; pageSize: number }

const OUTCOMES: [string, string][] = [['', 'Any outcome'], ['success', 'Success'], ['failure', 'Failure']];

const CSV_COLUMNS: CsvColumn<AuditEntry>[] = [
    { label: 'Time', csv: (r) => r.at },
    { label: 'Administrator', csv: (r) => r.actor_email },
    { label: 'Action', key: 'action' },
    { label: 'Outcome', csv: (r) => r.outcome },
    { label: 'Target', csv: (r) => `${r.target_type ?? ''} ${r.target_id ?? ''}` },
    { label: 'IP', key: 'ip' },
    { label: 'Details', csv: (r) => JSON.stringify(r.metadata ?? {}) },
];

@Component({
    selector: 'adm-audit-page',
    host: { class: 'adm-page' },
    imports: [UI],
    template: `
<adm-page-head title="Audit Logs" subtitle="Who did what, and when. Entries cannot be edited or deleted from the admin." />
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" />
    } @else if (data(); as d) {
        @let q = query();
        <div class="adm-filters">
            <input #action class="adm-input" placeholder="Action starts with… (e.g. cms., auth.login)" [value]="q.get('action') || ''" aria-label="Action" (keydown.enter)="apply(action, actor, outcome)">
            <input #actor class="adm-input" placeholder="Administrator email" [value]="q.get('actor') || ''" aria-label="Administrator email" (keydown.enter)="apply(action, actor, outcome)">
            <select #outcome class="adm-select" aria-label="Outcome" (change)="apply(action, actor, outcome)">
                @for (o of outcomes; track o[0]) {<option [value]="o[0]" [selected]="q.get('outcome') === o[0]">{{ o[1] }}</option>}
            </select>
            <button class="btn btn--ghost btn--sm" type="button" (click)="apply(action, actor, outcome)">Filter</button>
            <button class="btn btn--ghost btn--sm" type="button" (click)="exportPage(d)"><svg admIcon="download" cls="icon icon--sm"></svg>Export page</button>
        </div>
        @if (!d.items.length) {
            <adm-empty title="Nothing to show" text="Try changing the filters." />
        } @else {
            <div class="adm-table-wrap">
                <table class="adm-table">
                    <thead><tr>
                        <th scope="col">Time</th><th scope="col">Administrator</th><th scope="col">Action</th>
                        <th scope="col">Outcome</th><th scope="col">Target</th><th scope="col">IP</th>
                    </tr></thead>
                    <tbody>
                        @for (r of d.items; track r.id) {
                            <tr class="is-clickable" tabindex="0" (click)="selected.set(r)" (keydown.enter)="selected.set(r)">
                                <td>{{ dateTime(r.at) }}</td>
                                <td>{{ r.actor_email ?? 'System' }}</td>
                                <td class="mono">{{ dash(r.action) }}</td>
                                <td><adm-pill [status]="r.outcome" /></td>
                                <td class="muted">{{ r.target_type ? label(r.target_type) + ' ' + (r.target_id ?? '') : '—' }}</td>
                                <td class="mono muted">{{ r.ip ?? '—' }}</td>
                            </tr>
                        }
                    </tbody>
                </table>
            </div>
        }
        @if (d.total > d.pageSize) {
            <adm-pager [page]="page()" [pageSize]="d.pageSize" [total]="d.total" (pageChange)="ctx.setQuery({ page: $event })" />
        }
    } @else {
        <adm-skeleton cls="adm-skel--row" [count]="10" />
    }
</div>
@if (selected(); as r) {
    <adm-modal [title]="r.action" (closed)="selected.set(null)">
        <div>
            <dl class="adm-kv">
                <dt>Time</dt><dd>{{ dateTime(r.at) }}</dd>
                <dt>Administrator</dt><dd>{{ r.actor_email ?? 'System' }}</dd>
                <dt>Outcome</dt><dd>{{ r.outcome }}</dd>
                <dt>Target</dt><dd>{{ (r.target_type ?? '—') + ' ' + (r.target_id ?? '') }}</dd>
                <dt>IP address</dt><dd>{{ r.ip ?? '—' }}</dd>
            </dl>
            <pre class="adm-code adm-section-gap">{{ json(r.metadata) }}</pre>
        </div>
    </adm-modal>
}`,
})
export class AuditPage {
    private readonly api = inject(Api);
    protected readonly ctx = inject(AdminContext);
    protected readonly dateTime = dateTime;
    protected readonly label = label;
    protected readonly outcomes = OUTCOMES;

    protected readonly query = signal(new URLSearchParams());
    protected readonly page = signal(1);
    protected readonly data = signal<AuditList | null>(null);
    protected readonly error = signal<unknown>(null);
    protected readonly selected = signal<AuditEntry | null>(null);
    private seq = 0;
    private alive = true;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.alive = false));
        effect(() => {
            const q = this.ctx.query();
            untracked(() => void this.load(q));
        });
    }

    private async load(q: URLSearchParams): Promise<void> {
        const seq = ++this.seq;
        const page = Math.max(1, Number(q.get('page')) || 1);
        this.query.set(q);
        this.page.set(page);
        this.data.set(null);
        this.error.set(null);
        const params = new URLSearchParams({ page: String(page) });
        for (const k of ['action', 'actor', 'outcome']) if (q.get(k)) params.set(k, q.get(k)!);
        try {
            const data = await this.api.get<AuditList>(`/api/admin/audit-logs?${params}`);
            if (!this.alive || seq !== this.seq) return;
            this.data.set(data);
        } catch (e) {
            if (!this.alive || seq !== this.seq) return;
            this.error.set(e);
        }
    }

    protected apply(action: HTMLInputElement, actor: HTMLInputElement, outcome: HTMLSelectElement): void {
        const patch = { action: action.value.trim() || null, actor: actor.value.trim() || null, outcome: outcome.value || null, page: null };
        // Legacy setQuery() always re-rendered the view (so "Filter" also refreshed the log); the Angular
        // router ignores a navigation to the same URL, so reload here when the query does not change.
        const current = this.ctx.query();
        const next = new URLSearchParams(current);
        for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v); }
        if (next.toString() === current.toString()) void this.load(current);
        else this.ctx.setQuery(patch);
    }

    protected exportPage(d: AuditList): void {
        downloadCsv(`suskii-audit-page${this.page()}.csv`, CSV_COLUMNS, d.items);
    }

    protected dash(v: unknown): unknown { return v ?? '—'; }
    protected json(v: unknown): string { return JSON.stringify(v ?? {}, null, 2); }
}
