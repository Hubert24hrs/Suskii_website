/** Contact inquiries submitted through the website's contact form. */
import { Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { Toasts } from '../core/feedback.service';
import { dateTime, label } from '../core/format';
import { UI } from '../ui/ui';

const STATUSES = ['new', 'in_progress', 'resolved', 'spam'];

interface Inquiry {
    id: string; created_at: string; name: string; email: string; phone: string | null; topic: string; message: string;
    status: string; notes: string | null; assigned_to: string | null; assigned_name: string | null;
}
interface InquiryList { items: Inquiry[]; total: number; page: number; pageSize: number; counts: { status: string; n: number }[] }

@Component({
    selector: 'adm-inquiries-page',
    host: { class: 'adm-page' },
    imports: [UI],
    template: `
<adm-page-head title="Contact Inquiries" subtitle="Messages sent through the website contact form." />
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" [retryable]="true" (retry)="reload()" />
    } @else if (data(); as d) {
        <div class="adm-tabs" role="tablist">
            @for (t of tabs; track t[0]) {
                <button type="button" role="tab" [attr.aria-selected]="String(t[0] === status())" (click)="ctx.setQuery({ status: t[0] || null, page: null })">{{ t[1] }}{{ t[0] && counts()[t[0]] ? ' (' + counts()[t[0]] + ')' : '' }}</button>
            }
        </div>
        @if (!d.items.length) {
            <adm-empty title="No inquiries" [text]="status() ? 'Nothing with this status.' : 'Messages from the website contact form will appear here.'" icon="inquiries" />
        } @else {
            <div class="adm-table-wrap">
                <table class="adm-table">
                    <thead><tr>
                        <th scope="col">Received</th><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Topic</th>
                        <th scope="col">Message</th><th scope="col">Status</th><th scope="col">Assigned</th>
                    </tr></thead>
                    <tbody>
                        @for (r of d.items; track r.id) {
                            <tr class="is-clickable" tabindex="0" (click)="open(r)" (keydown.enter)="open(r)">
                                <td>{{ dateTime(r.created_at) }}</td>
                                <td>{{ r.name }}</td>
                                <td class="muted">{{ r.email }}</td>
                                <td>{{ label(r.topic) }}</td>
                                <td>{{ r.message.length > 90 ? r.message.slice(0, 90) + '…' : r.message }}</td>
                                <td><adm-pill [status]="r.status" /></td>
                                <td class="muted">{{ r.assigned_name ?? '—' }}</td>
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
        <adm-skeleton cls="adm-skel--row" [count]="8" />
    }
</div>
@if (selected(); as r) {
    @let manage = canManage();
    <adm-modal [title]="'Inquiry from ' + r.name" [wide]="true" (closed)="selected.set(null)">
        <div class="adm-form">
            <dl class="adm-kv">
                <dt>Received</dt><dd>{{ dateTime(r.created_at) }}</dd>
                <dt>Email</dt><dd><a [href]="'mailto:' + r.email">{{ r.email }}</a></dd>
                <dt>Phone</dt><dd>{{ r.phone || '—' }}</dd>
                <dt>Topic</dt><dd>{{ label(r.topic) }}</dd>
                <dt>Assigned to</dt><dd>{{ r.assigned_name ?? 'Nobody' }}</dd>
            </dl>
            <div class="adm-code" style="white-space: pre-wrap; word-break: normal">{{ r.message }}</div>
            @if (!manage) {
                <adm-banner kind="info">You can read inquiries but not change them.</adm-banner>
            }
            <div class="adm-field">
                <label for="inq-status">Status</label>
                <select #st id="inq-status" class="adm-select" [disabled]="!manage">
                    @for (s of statuses; track s) {<option [value]="s" [selected]="s === r.status">{{ label(s) }}</option>}
                </select>
            </div>
            <div class="adm-field">
                <label for="inq-notes">Notes</label>
                <textarea #notes id="inq-notes" class="adm-textarea" [disabled]="!manage" maxlength="4000" placeholder="Internal notes (not sent to the customer)" [value]="r.notes ?? ''"></textarea>
            </div>
            <label class="adm-check"><input #assign type="checkbox" [checked]="!!r.assigned_to" [disabled]="!manage">Assigned to me</label>
        </div>
        <div modal-actions>
            <button class="btn btn--ghost" type="button" (click)="selected.set(null)">Close</button>
            @if (manage) {
                <button class="btn btn--ghost" type="button" (click)="reply(r)">Reply by email</button>
                <button class="btn btn--dark" type="button" [disabled]="saving()" (click)="save(r, st.value, notes.value, assign.checked)">Save</button>
            }
        </div>
    </adm-modal>
}`,
})
export class InquiriesPage {
    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    protected readonly ctx = inject(AdminContext);
    protected readonly statuses = STATUSES;
    protected readonly tabs: [string, string][] = [['', 'All'], ...STATUSES.map((s): [string, string] => [s, label(s)])];
    protected readonly dateTime = dateTime;
    protected readonly label = label;
    protected readonly String = String;

    protected readonly data = signal<InquiryList | null>(null);
    protected readonly error = signal<unknown>(null);
    protected readonly status = signal('');
    protected readonly page = signal(1);
    protected readonly counts = signal<Record<string, number>>({});
    protected readonly selected = signal<Inquiry | null>(null);
    protected readonly canManage = signal(false);
    protected readonly saving = signal(false);
    private seq = 0;
    private alive = true;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.alive = false));
        effect(() => {
            const q = this.ctx.query();
            untracked(() => {
                this.data.set(null);
                this.error.set(null);
                void this.load(q);
            });
        });
    }

    /** Retry and refresh after a save reload in place, without the loading skeleton (as legacy load()). */
    protected reload(): void { void this.load(this.ctx.query()); }

    private async load(q: URLSearchParams): Promise<void> {
        const seq = ++this.seq;
        const s = q.get('status');
        const status = s && STATUSES.includes(s) ? s : '';
        const page = Math.max(1, Number(q.get('page')) || 1);
        let data: InquiryList;
        try {
            data = await this.api.get<InquiryList>(`/api/inquiries?page=${page}${status ? `&status=${status}` : ''}`);
        } catch (e) {
            if (!this.alive || seq !== this.seq) return;
            this.data.set(null);
            this.error.set(e);
            return;
        }
        if (!this.alive || seq !== this.seq) return;
        this.status.set(status);
        this.page.set(page);
        this.counts.set(Object.fromEntries(data.counts.map((c) => [c.status, c.n])));
        this.error.set(null);
        this.data.set(data);
        const id = q.get('id');
        const focus = id ? data.items.find((x) => x.id === id) : undefined;
        if (focus) this.open(focus);
    }

    protected open(r: Inquiry): void {
        this.canManage.set(this.ctx.can('inquiries.manage'));
        this.saving.set(false);
        this.selected.set(r);
    }

    protected reply(r: Inquiry): void {
        location.href = `mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent('Re: your message to SUSKII')}`;
    }

    protected async save(r: Inquiry, status: string, notes: string, assignToMe: boolean): Promise<void> {
        this.saving.set(true);
        try {
            await this.api.patch(`/api/inquiries/${r.id}`, { status, notes, assignToMe });
            this.toasts.show('Inquiry updated.', 'ok');
            this.selected.set(null);
            this.reload();
        } catch (e) {
            this.toasts.show((e as Error).message, 'error');
        } finally {
            this.saving.set(false);
        }
    }
}
