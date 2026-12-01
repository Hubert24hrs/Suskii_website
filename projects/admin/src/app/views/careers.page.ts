/** Job applications received through the careers pages. Job openings themselves are edited in the CMS. */
import { Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { Toasts } from '../core/feedback.service';
import { dateTime, label } from '../core/format';
import { UI } from '../ui/ui';

const STATUSES = ['new', 'reviewing', 'shortlisted', 'rejected', 'hired'];

interface Application {
    id: string; job_slug: string; job_title: string | null; created_at: string; name: string; email: string; phone: string | null;
    profile_url: string | null; cover_letter: string | null; status: string; notes: string | null; has_resume: boolean;
}
interface ApplicationList { items: Application[]; total: number; page: number; pageSize: number }

@Component({
    selector: 'adm-careers-page',
    host: { class: 'adm-page' },
    imports: [UI],
    template: `
<adm-page-head title="Careers & Applications" subtitle="Applications submitted for job openings published on the website.">
    @if (ctx.can('cms.read')) {<a class="btn btn--ghost btn--sm" href="/admin/cms?collection=job">Manage job openings</a>}
</adm-page-head>
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" [retryable]="true" (retry)="reload()" />
    } @else if (data(); as d) {
        <div class="adm-tabs" role="tablist">
            @for (t of tabs; track t[0]) {
                <button type="button" role="tab" [attr.aria-selected]="String(t[0] === status())" (click)="ctx.setQuery({ status: t[0] || null, page: null })">{{ t[1] }}</button>
            }
        </div>
        <adm-banner kind="info">Applications contain personal data. Download CVs only when needed; every download is recorded in the audit log.</adm-banner>
        @if (!d.items.length) {
            <adm-empty title="No applications" text="Applications appear here when a published job opening accepts applications." icon="careers" />
        } @else {
            <div class="adm-table-wrap">
                <table class="adm-table">
                    <thead><tr>
                        <th scope="col">Received</th><th scope="col">Applicant</th><th scope="col">Email</th>
                        <th scope="col">Position</th><th scope="col">CV</th><th scope="col">Status</th>
                    </tr></thead>
                    <tbody>
                        @for (r of d.items; track r.id) {
                            <tr class="is-clickable" tabindex="0" (click)="open(r)" (keydown.enter)="open(r)">
                                <td>{{ dateTime(r.created_at) }}</td>
                                <td>{{ r.name }}</td>
                                <td class="muted">{{ r.email }}</td>
                                <td>{{ r.job_title ?? r.job_slug }}</td>
                                <td>{{ r.has_resume ? 'Attached' : '—' }}</td>
                                <td><adm-pill [status]="r.status" /></td>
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
    @let profile = safeProfile(r);
    <adm-modal [title]="r.name + ' — ' + (r.job_title ?? r.job_slug)" [wide]="true" (closed)="selected.set(null)">
        <div class="adm-form">
            <dl class="adm-kv">
                <dt>Received</dt><dd>{{ dateTime(r.created_at) }}</dd>
                <dt>Email</dt><dd><a [href]="'mailto:' + r.email">{{ r.email }}</a></dd>
                <dt>Phone</dt><dd>{{ r.phone || '—' }}</dd>
                <dt>Profile</dt><dd>@if (profile) {<a [href]="profile" target="_blank" rel="noopener noreferrer">{{ profile }}</a>} @else {—}</dd>
                <dt>CV</dt><dd>@if (r.has_resume) {<a class="btn btn--ghost btn--sm" [href]="'/api/applications/' + r.id + '/resume'"><svg admIcon="download" cls="icon icon--sm"></svg>Download PDF</a>} @else {Not provided}</dd>
            </dl>
            @if (r.cover_letter) {
                <div>
                    <div class="adm-kpi__label" style="margin-bottom: 6px">Cover letter</div>
                    <div class="adm-code" style="white-space: pre-wrap; word-break: normal">{{ r.cover_letter }}</div>
                </div>
            }
            <div class="adm-field">
                <label for="app-status">Status</label>
                <select #st id="app-status" class="adm-select" [disabled]="!manage">
                    @for (s of statuses; track s) {<option [value]="s" [selected]="s === r.status">{{ label(s) }}</option>}
                </select>
            </div>
            <div class="adm-field">
                <label for="app-notes">Notes</label>
                <textarea #notes id="app-notes" class="adm-textarea" [disabled]="!manage" maxlength="4000" placeholder="Internal notes" [value]="r.notes ?? ''"></textarea>
            </div>
        </div>
        <div modal-actions>
            <button class="btn btn--ghost" type="button" (click)="selected.set(null)">Close</button>
            @if (manage) {
                <button class="btn btn--dark" type="button" [disabled]="saving()" (click)="save(r, st.value, notes.value)">Save</button>
            }
        </div>
    </adm-modal>
}`,
})
export class CareersPage {
    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    protected readonly ctx = inject(AdminContext);
    protected readonly statuses = STATUSES;
    protected readonly tabs: [string, string][] = [['', 'All'], ...STATUSES.map((s): [string, string] => [s, label(s)])];
    protected readonly dateTime = dateTime;
    protected readonly label = label;
    protected readonly String = String;

    protected readonly data = signal<ApplicationList | null>(null);
    protected readonly error = signal<unknown>(null);
    protected readonly status = signal('');
    protected readonly page = signal(1);
    protected readonly selected = signal<Application | null>(null);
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
        let data: ApplicationList;
        try {
            data = await this.api.get<ApplicationList>(`/api/applications?page=${page}${status ? `&status=${status}` : ''}`);
        } catch (e) {
            if (!this.alive || seq !== this.seq) return;
            this.data.set(null);
            this.error.set(e);
            return;
        }
        if (!this.alive || seq !== this.seq) return;
        this.status.set(status);
        this.page.set(page);
        this.error.set(null);
        this.data.set(data);
        const id = q.get('id');
        const focus = id ? data.items.find((x) => x.id === id) : undefined;
        if (focus) this.open(focus);
    }

    protected open(r: Application): void {
        this.canManage.set(this.ctx.can('careers.manage'));
        this.saving.set(false);
        this.selected.set(r);
    }

    /** Only https profile links are shown as links. */
    protected safeProfile(r: Application): string | null {
        return r.profile_url && /^https:\/\//i.test(r.profile_url) ? r.profile_url : null;
    }

    protected async save(r: Application, status: string, notes: string): Promise<void> {
        this.saving.set(true);
        try {
            await this.api.patch(`/api/applications/${r.id}`, { status, notes });
            this.toasts.show('Application updated.', 'ok');
            this.selected.set(null);
            this.reload();
        } catch (e) {
            this.toasts.show((e as Error).message, 'error');
        } finally {
            this.saving.set(false);
        }
    }
}
