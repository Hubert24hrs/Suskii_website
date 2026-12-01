/**
 * Corporate CMS: website sections, news and careers, with the Draft → Pending Review → Approved →
 * Published → Archived workflow, revision history, scheduling and live preview.
 * Forms are generated from the server's content schema, so the editor always matches what the site renders.
 */
import { Component, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { Api, ApiError } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { Dialogs, Toasts } from '../core/feedback.service';
import { ago, dateTime } from '../core/format';
import { UI } from '../ui/ui';
import { CmsForm, cmsFieldId, type CmsFieldDef } from './cms-form';

const STEPS: [string, string][] = [['draft', 'Draft'], ['pending_review', 'Pending review'], ['approved', 'Approved'], ['published', 'Published']];
const COLLECTIONS: [string, string][] = [['section', 'Website sections'], ['news', 'News'], ['job', 'Careers']];

interface SectionDef { key: string; title: string; group: string; description: string; fields: CmsFieldDef[] }
interface CmsSchema { sections: SectionDef[]; collections: Record<string, CmsFieldDef[]> }
interface ListItem { id: string; key: string; title: string; status: string; hasUnpublishedChanges: boolean; isLive: boolean; publishedAt: string | null }
interface Entry {
    id: string; collection: string; key: string; title: string; status: string; version: number;
    draft: Record<string, unknown> | null; published: Record<string, unknown> | null;
    updated_at: string; published_at: string | null; publish_at: string | null;
}
interface Revision { id: string; version: number; note: string | null; status: string; created_at: string; author_name: string | null }

let schemaCache: CmsSchema | null = null;

function slugify(s: string): string {
    return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
}

type SideRow = { kind: 'group'; group: string } | { kind: 'item'; item: ListItem };
type SideState =
    | { kind: 'loading' }
    | { kind: 'cleared' }
    | { kind: 'error'; error: unknown }
    | { kind: 'list'; canCreate: boolean; empty: { title: string; text: string } | null; rows: SideRow[]; currentId: string | undefined };

interface WorkflowButton { id: string; text: string; kind: 'ghost' | 'dark' | 'danger'; title?: string; run: () => Promise<void> | void }
interface EditorView {
    id: string; entry: Entry; revisions: Revision[]; def: SectionDef | null; fields: CmsFieldDef[]; values: Record<string, unknown>;
    canEdit: boolean; canEditPerm: boolean; hasUnpublished: boolean; publicPath: string; buttons: WorkflowButton[];
    reload: () => Promise<void>;
}
type MainState = { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'empty' } | { kind: 'editor'; view: EditorView };
type Alert = { kind: 'error'; text: string } | { kind: 'reload' };

interface CreateDialog { collection: string; title: string; fields: CmsFieldDef[]; values: Record<string, unknown>; slugId: string; slugHelp: string }
interface ScheduleDialog { id: string; min: string; value: string; onPick: (iso: string) => Promise<void> }

@Component({
    selector: 'adm-cms-page',
    host: { class: 'adm-page' },
    imports: [UI, CmsForm],
    template: `
<adm-page-head [title]="'Corporate CMS'" subtitle="Edit the corporate website. Changes go live only after they are approved and published.">
    @if (can('cms.publish')) {<button class="btn btn--ghost btn--sm" type="button" (click)="rebuild()"><svg admIcon="refresh" cls="icon icon--sm"></svg>Republish site</button>}
    <a class="btn btn--ghost btn--sm" href="/" target="_blank" rel="noopener"><svg admIcon="external" cls="icon icon--sm"></svg>View website</a>
</adm-page-head>
<div class="adm-tabs" role="tablist">
    @for (c of COLLECTIONS; track c[0]) {<button type="button" role="tab" [attr.aria-selected]="c[0] === collection() ? 'true' : 'false'" (click)="selectCollection(c[0])">{{ c[1] }}</button>}
</div>
<div class="adm-split">
    <aside class="adm-card adm-sidepanel">
        @if (side(); as s) {
            @if (s.kind === 'loading') {<adm-skeleton cls="adm-skel--row" [count]="6" />}
            @else if (s.kind === 'error') {<adm-error-state [error]="s.error" />}
            @else if (s.kind === 'list') {
                @if (s.canCreate) {<button class="btn btn--dark btn--sm" type="button" style="width: 100%; margin-bottom: 10px" (click)="openCreate()"><svg admIcon="plus" cls="icon icon--sm"></svg>{{ collection() === 'news' ? 'New article' : 'New job opening' }}</button>}
                @if (s.empty; as e) {<adm-empty [title]="e.title" [text]="e.text" />}
                <div class="adm-entry-list">
                    @for (r of s.rows; track $index) {
                        @if (r.kind === 'group') {<div class="adm-nav__group" style="color: var(--muted); padding: 10px 10px 4px">{{ r.group }}</div>}
                        @else {<button type="button" [attr.aria-current]="r.item.id === s.currentId ? 'true' : 'false'" (click)="ctx.setQuery({ entry: r.item.id })"><span>{{ r.item.title }}<small>{{ r.item.hasUnpublishedChanges ? 'Unpublished changes' : r.item.isLive ? 'Live · ' + ago(r.item.publishedAt) : 'Not published' }}</small></span><adm-pill [status]="r.item.status" /></button>}
                    }
                </div>
            }
        }
    </aside>
    <div class="adm-card">
        @if (main(); as m) {
            @if (m.kind === 'loading') {<adm-skeleton cls="adm-skel--chart" />}
            @else if (m.kind === 'error') {<adm-error-state [error]="m.error" />}
            @else if (m.kind === 'empty') {<adm-empty [title]="'Nothing selected'" text="Choose an item on the left, or create a new one." icon="cms" />}
            @else {
                @let ed = m.view;
                <div class="adm-card__head">
                    <div><h2>{{ ed.entry.title }}</h2><p>{{ ed.def ? ed.def.description : ed.publicPath }}</p></div>
                    <div class="adm-actions">
                        <a class="btn btn--ghost btn--sm" [href]="'/api/cms/preview/' + ed.id" target="_blank" rel="noopener" title="Preview the saved draft"><svg admIcon="eye" cls="icon icon--sm"></svg>Preview draft</a>
                        @if (ed.entry.published) {<a class="btn btn--ghost btn--sm" [href]="ed.publicPath" target="_blank" rel="noopener"><svg admIcon="external" cls="icon icon--sm"></svg>Live page</a>}
                    </div>
                </div>
                <div class="adm-workflow" aria-label="Workflow status">
                    @if (ed.entry.status === 'archived') {<span class="adm-step is-current">Archived</span>}
                    @else {
                        @for (st of STEPS; track st[0]; let i = $index) {@if (i) {<span aria-hidden="true">→</span>}<span class="adm-step" [class.is-current]="st[0] === ed.entry.status" [attr.aria-current]="st[0] === ed.entry.status ? 'step' : null">{{ st[1] }}</span>}
                    }
                </div>
                <div class="adm-kpi__hint" style="margin: 8px 0 14px">{{ 'Version ' + ed.entry.version + ' · Last saved ' + dateTime(ed.entry.updated_at) }}{{ ed.entry.published_at ? ' · Published ' + dateTime(ed.entry.published_at) : ' · Never published' }}@if (ed.entry.publish_at) {<strong>{{ ' · Scheduled for ' + dateTime(ed.entry.publish_at) }}</strong>}</div>
                @if (ed.entry.published && ed.hasUnpublished) {<adm-banner kind="info">The live site shows the last published version. This draft has changes that are not public yet.</adm-banner>}
                @if (!ed.canEdit && ed.entry.status === 'archived') {<adm-banner kind="warn">This entry is archived. Restore it to edit or publish it again.</adm-banner>}
                @if (!ed.canEditPerm) {<adm-banner kind="info">You can view this content but not edit it.</adm-banner>}
                <div aria-live="polite">
                    @for (a of alerts(); track $index) {
                        @if (a.kind === 'error') {<adm-banner kind="error">{{ a.text }}</adm-banner>}
                        @else {<button class="btn btn--ghost btn--sm" type="button" (click)="ed.reload()">Reload latest version</button>}
                    }
                </div>
                <div class="adm-actions" style="margin-bottom: 16px">
                    @for (b of ed.buttons; track b.id) {<button class="btn btn--{{ b.kind }} btn--sm" type="button" [attr.title]="b.title ?? null" [disabled]="usedButtons().has(b.id)" (click)="runButton(b)">{{ b.text }}</button>}
                </div>
                <adm-cms-form #editorForm [fields]="ed.fields" [values]="ed.values" [disabled]="!ed.canEdit" (changed)="markDirty(ed, true)" />
                <div class="adm-actions" style="position: sticky; bottom: 0; background: #fff; padding: 12px 0; margin-top: 12px; border-top: 1px solid var(--line)">
                    <button class="btn btn--dark btn--sm" type="button" [disabled]="saveDisabled()" (click)="save(ed)">Save draft</button><span class="adm-kpi__hint">{{ dirty() ? 'Unsaved changes' : '' }}</span>
                </div>
                <details class="adm-section-gap">
                    <summary style="cursor: pointer; font-weight: 700">Revision history ({{ ed.revisions.length }})</summary>
                    <ul class="adm-revisions" style="margin-top: 10px">
                        @for (r of ed.revisions; track r.id) {
                            <li>
                                <div><strong>v{{ r.version }} · {{ r.note || r.status }}</strong><div class="adm-kpi__hint" style="margin-top: 0">{{ dateTime(r.created_at) }} · {{ r.author_name ?? 'System' }}</div></div>
                                <div class="adm-actions"><adm-pill [status]="r.status" />@if (ed.canEditPerm && ed.entry.status !== 'archived' && r.version !== ed.entry.version) {<button class="btn btn--ghost btn--sm" type="button" (click)="restoreRevision(ed, r)">Restore</button>}</div>
                            </li>
                        }
                    </ul>
                </details>
            }
        }
    </div>
</div>

@if (create(); as cr) {
    <adm-modal [title]="cr.title" [wide]="true" (closed)="closeCreate(cr)">
        <div class="adm-form">
            <div>@for (msg of createAlerts(); track $index) {<adm-banner kind="error">{{ msg }}</adm-banner>}</div>
            <div class="adm-field"><label [for]="cr.slugId">URL slug</label><input #slugEl class="adm-input" [id]="cr.slugId" required maxlength="80" pattern="[a-z0-9-]+" [value]="slug()" (input)="onSlugInput(slugEl.value)"><small>{{ cr.slugHelp }}</small></div>
            <adm-cms-form #createForm [fields]="cr.fields" [values]="cr.values" (changed)="onCreateChange($event.key, $event.value)" />
        </div>
        <div modal-actions>
            <button class="btn btn--ghost" type="button" (click)="closeCreate(cr)">Cancel</button>
            <button class="btn btn--dark" type="button" [disabled]="createBusy()" (click)="submitCreate(cr)">Create draft</button>
        </div>
    </adm-modal>
}

@if (schedule(); as sc) {
    <adm-modal [title]="'Schedule publication'" (closed)="closeSchedule(sc)">
        <div class="adm-form">
            <div class="adm-field"><label [for]="sc.id">Publish at (your local time)</label><input #when type="datetime-local" class="adm-input" [id]="sc.id" [min]="sc.min" [value]="sc.value"><small>Scheduled content is published by the background job, which runs at least daily (more often if configured). It goes live on the first run after this time.</small></div>
        </div>
        <div modal-actions>
            <button class="btn btn--ghost" type="button" (click)="closeSchedule(sc)">Cancel</button>
            <button class="btn btn--dark" type="button" [disabled]="scheduleBusy()" (click)="confirmSchedule(sc, when.value)">Schedule</button>
        </div>
    </adm-modal>
}`,
})
export class CmsPage {
    protected readonly ctx = inject(AdminContext);
    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    private readonly dialogs = inject(Dialogs);
    private readonly injector = inject(Injector);

    protected readonly STEPS = STEPS;
    protected readonly COLLECTIONS = COLLECTIONS;
    protected readonly dateTime = dateTime;
    protected readonly ago = ago;

    protected readonly collection = computed(() => {
        const c = this.ctx.query().get('collection');
        return c === 'news' || c === 'job' ? c : 'section';
    });
    protected readonly side = signal<SideState>({ kind: 'loading' });
    protected readonly main = signal<MainState>({ kind: 'loading' });

    // Editor state (reset whenever an entry is rendered).
    protected readonly dirty = signal(false);
    protected readonly saveDisabled = signal(true);
    protected readonly alerts = signal<Alert[]>([]);
    /** Workflow buttons that were clicked stay disabled until the editor is rendered again (legacy behaviour). */
    protected readonly usedButtons = signal<ReadonlySet<string>>(new Set());
    private readonly editorForm = viewChild<CmsForm>('editorForm');

    // Create dialog (news / jobs).
    protected readonly create = signal<CreateDialog | null>(null);
    protected readonly createAlerts = signal<string[]>([]);
    protected readonly createBusy = signal(false);
    protected readonly slug = signal('');
    private slugTouched = false;
    private readonly createForm = viewChild<CmsForm>('createForm');

    // Schedule dialog.
    protected readonly schedule = signal<ScheduleDialog | null>(null);
    protected readonly scheduleBusy = signal(false);

    private token = 0;

    constructor() {
        effect(() => {
            const q = this.ctx.query();
            untracked(() => void this.render(q));
        });
    }

    protected can(perm: string): boolean { return this.ctx.can(perm); }

    protected selectCollection(k: string): void {
        this.ctx.setQuery({ collection: k === 'section' ? null : k, entry: null });
    }

    private async render(q: URLSearchParams): Promise<void> {
        const token = ++this.token;
        const isCurrent = () => token === this.token;
        const collection = this.collection();
        this.side.set({ kind: 'loading' });
        this.main.set({ kind: 'loading' });

        try {
            schemaCache ??= await this.api.get<CmsSchema>('/api/cms/schema');
        } catch (e) {
            if (isCurrent()) { this.main.set({ kind: 'error', error: e }); this.side.set({ kind: 'cleared' }); }
            return;
        }
        const schema = schemaCache;

        const loadList = async (selectId: string | null): Promise<ListItem[] | undefined> => {
            let items: ListItem[];
            try {
                ({ items } = await this.api.get<{ items: ListItem[] }>(`/api/cms/entries?collection=${collection}`));
            } catch (e) {
                if (isCurrent()) this.side.set({ kind: 'error', error: e });
                return undefined;
            }
            if (!isCurrent()) return undefined;
            const groupOf = (it: ListItem) => schema.sections.find((s) => s.key === it.key)?.group;
            const sorted = collection === 'section'
                ? [...items].sort((a, b) => schema.sections.findIndex((s) => s.key === a.key) - schema.sections.findIndex((s) => s.key === b.key))
                : items;
            const rows: SideRow[] = [];
            let lastGroup: string | null | undefined = null;
            for (const it of sorted) {
                if (collection === 'section' && groupOf(it) !== lastGroup) { lastGroup = groupOf(it); rows.push({ kind: 'group', group: lastGroup ?? '' }); }
                rows.push({ kind: 'item', item: it });
            }
            this.side.set({
                kind: 'list',
                canCreate: collection !== 'section' && this.ctx.can('cms.edit'),
                empty: items.length ? null : {
                    title: collection === 'news' ? 'No articles yet' : 'No job openings yet',
                    text: collection === 'news' ? 'Published articles appear at /news.' : 'Published openings appear at /careers.',
                },
                rows,
                currentId: selectId ?? sorted[0]?.id,
            });
            return sorted;
        };

        const items = await loadList(q.get('entry'));
        if (!items || !isCurrent()) return;
        const selected = q.get('entry') ?? items[0]?.id;
        if (!selected) { this.main.set({ kind: 'empty' }); return; }
        await this.renderEditor(schema, selected, isCurrent, async () => { await loadList(selected); });
    }

    private async renderEditor(schema: CmsSchema, id: string, isCurrent: () => boolean, refreshList: () => Promise<void>): Promise<void> {
        this.main.set({ kind: 'loading' });
        let data: { entry: Entry; revisions: Revision[] };
        try {
            data = await this.api.get(`/api/cms/entries/${id}`);
        } catch (e) {
            if (isCurrent()) this.main.set({ kind: 'error', error: e });
            return;
        }
        if (!isCurrent()) return;
        const { entry, revisions } = data;
        const def = entry.collection === 'section' ? schema.sections.find((s) => s.key === entry.key) ?? null : null;
        const fields = def ? def.fields : schema.collections[entry.collection];
        const canEditPerm = this.ctx.can('cms.edit');
        const canEdit = canEditPerm && entry.status !== 'archived';
        const publicPath = entry.collection === 'news' ? `/news/${entry.key}` : entry.collection === 'job' ? `/careers/${entry.key}` : '/';
        const reload = async () => { await this.renderEditor(schema, id, isCurrent, refreshList); await refreshList(); };
        const s = entry.status;
        const canSelfPublish = this.ctx.can('cms.review') && this.ctx.can('cms.publish');
        const hasUnpublished = entry.published === null || JSON.stringify(entry.draft) !== JSON.stringify(entry.published);

        const view: EditorView = {
            id, entry, revisions, def, fields, values: structuredClone(entry.draft ?? {}),
            canEdit, canEditPerm, hasUnpublished, publicPath, buttons: [], reload,
        };
        const act = async (action: string, body: unknown, success: string) => {
            this.clearAlerts(view);
            try {
                const res = await this.api.post<{ rebuild?: { message: string; triggered: boolean } | null }>(`/api/cms/entries/${id}/${action}`, body ?? {});
                this.toasts.show(success, 'ok');
                if (res.rebuild) this.toasts.show(res.rebuild.message, res.rebuild.triggered ? 'ok' : 'info', 8000);
                await reload();
            } catch (e) { this.addAlert(view, { kind: 'error', text: (e as Error).message }); }
        };

        const buttons: WorkflowButton[] = [];
        const btn = (text: string, run: () => Promise<void> | void, kind: WorkflowButton['kind'] = 'ghost', title?: string) => buttons.push({ id: text, text, kind, title, run });
        if (s === 'draft' && this.ctx.can('cms.edit') && hasUnpublished) btn('Submit for review', () => act('submit', {}, 'Submitted for review.'));
        if (s === 'pending_review' && this.ctx.can('cms.review')) {
            btn('Approve', () => act('approve', {}, 'Approved.'), 'dark');
            btn('Request changes', async () => {
                const note = await this.dialogs.prompt({ title: 'Request changes', message: 'Tell the author what to change (optional).', label: 'Note', confirmLabel: 'Send', maxlength: 300 });
                if (note !== null) await act('reject', { note }, 'Sent back to draft.');
            });
        }
        // Mirrors the server rule: approved content, or content published in one step by someone who may both review and publish.
        const publishable = s !== 'archived' && hasUnpublished && (s === 'approved' || canSelfPublish);
        if (this.ctx.can('cms.publish') && publishable) {
            btn(s === 'approved' ? 'Publish now' : 'Approve & publish', async () => {
                if (await this.dialogs.confirm({ title: 'Publish to the live website?', message: `“${entry.title}” will be visible to everyone at ${publicPath}.`, confirmLabel: 'Publish' })) await act('publish', {}, 'Published.');
            }, 'dark', s !== 'approved' ? 'You have review and publish rights, so you can approve and publish in one step.' : undefined);
            if (!entry.publish_at) btn('Schedule…', () => this.openSchedule((publishAt) => act('schedule', { publishAt }, 'Scheduled.')));
        }
        if (entry.publish_at && this.ctx.can('cms.publish')) btn('Cancel schedule', () => act('unschedule', {}, 'Schedule cancelled.'));
        if (entry.collection !== 'section' && entry.published && this.ctx.can('cms.publish') && s !== 'archived') {
            btn('Unpublish', async () => {
                if (await this.dialogs.confirm({ title: 'Unpublish?', message: `${publicPath} will stop being available.`, confirmLabel: 'Unpublish', danger: true })) await act('unpublish', {}, 'Unpublished.');
            });
        }
        if (entry.collection !== 'section' && this.ctx.can('cms.delete')) {
            if (s !== 'archived') {
                btn('Archive', async () => {
                    if (await this.dialogs.confirm({ title: 'Archive this entry?', message: 'Archived entries are removed from the website but kept with their history.', confirmLabel: 'Archive', danger: true })) await act('archive', {}, 'Archived.');
                });
            } else {
                btn('Restore', () => act('restore', {}, 'Restored as a draft.'));
                btn('Delete permanently…', async () => {
                    if (!(await this.dialogs.confirm({ title: 'Delete permanently?', message: 'This removes the entry and its revision history. This cannot be undone.', confirmLabel: 'Delete', danger: true, requireText: entry.key }))) return;
                    try {
                        await this.api.delete(`/api/cms/entries/${id}`);
                        this.toasts.show('Deleted.', 'ok');
                        this.ctx.setQuery({ entry: null });
                    } catch (e) { this.addAlert(view, { kind: 'error', text: (e as Error).message }); }
                }, 'danger');
            }
        }
        if (entry.collection === 'section' && this.ctx.can('cms.edit')) {
            btn('Reset to original…', async () => {
                if (await this.dialogs.confirm({ title: 'Reset this section?', message: 'The draft is replaced with the website’s original content for this section. The live site does not change until you publish.', confirmLabel: 'Reset draft' })) await act('reset', {}, 'Draft reset to the original content.');
            });
        }
        view.buttons = buttons;

        this.dirty.set(false);
        this.saveDisabled.set(true);
        this.alerts.set([]);
        this.usedButtons.set(new Set());
        this.main.set({ kind: 'editor', view });
    }

    private isShown(view: EditorView): boolean {
        const m = this.main();
        return m.kind === 'editor' && m.view === view;
    }
    private clearAlerts(view: EditorView): void { if (this.isShown(view)) this.alerts.set([]); }
    private addAlert(view: EditorView, a: Alert): void { if (this.isShown(view)) this.alerts.update((list) => [...list, a]); }

    protected markDirty(view: EditorView, v: boolean): void {
        this.dirty.set(v);
        this.saveDisabled.set(!v || !view.canEdit);
    }

    protected async save(view: EditorView): Promise<void> {
        const form = this.editorForm();
        if (!form) return;
        this.clearAlerts(view);
        this.saveDisabled.set(true);
        try {
            await this.api.put(`/api/cms/entries/${view.id}`, { data: form.value(), version: view.entry.version });
            this.markDirty(view, false);
            this.toasts.show('Draft saved. Submit it for review when it is ready.', 'ok');
            await view.reload();
        } catch (e) {
            if (!this.isShown(view)) return;
            this.saveDisabled.set(false);
            this.addAlert(view, { kind: 'error', text: (e as Error).message });
            form.markError((e as ApiError).details?.field);
            if (e instanceof ApiError && e.status === 409) this.addAlert(view, { kind: 'reload' });
        }
    }

    protected async runButton(b: WorkflowButton): Promise<void> {
        if (this.dirty()) {
            if (!(await this.dialogs.confirm({ title: 'Unsaved changes', message: 'Save your draft first, or continue without your unsaved edits?', confirmLabel: 'Continue without saving' }))) return;
            // Let the 'Unsaved changes' dialog close before the action's own confirm opens, so that confirm is a
            // fresh dialog that focuses its own first control (Cancel, or the type-to-confirm input), as in legacy.
            await new Promise<void>((resolve) => afterNextRender(() => resolve(), { injector: this.injector }));
        }
        this.usedButtons.update((set) => new Set(set).add(b.id));
        await b.run();
    }

    protected async restoreRevision(view: EditorView, r: Revision): Promise<void> {
        if (!(await this.dialogs.confirm({ title: `Restore version ${r.version}?`, message: 'Its content becomes a new draft. Nothing changes on the live site until it is published.', confirmLabel: 'Restore as draft' }))) return;
        try {
            await this.api.post(`/api/cms/entries/${view.entry.id}/restore-revision`, { revisionId: r.id });
            this.toasts.show(`Version ${r.version} restored as a draft.`, 'ok');
            void view.reload();
        } catch (e) { this.toasts.show((e as Error).message, 'error'); }
    }

    protected async rebuild(): Promise<void> {
        const ok = await this.dialogs.confirm({ title: 'Republish the website?', message: 'This rebuilds the public site from the currently published content. Drafts are not included.', confirmLabel: 'Republish' });
        if (!ok) return;
        try {
            const res = await this.api.post<{ message: string; triggered: boolean }>('/api/cms/rebuild');
            this.toasts.show(res.message, res.triggered ? 'ok' : 'info', 7000);
        } catch (e) { this.toasts.show((e as Error).message, 'error'); }
    }

    // ─── Create dialog ───

    protected openCreate(): void {
        const schema = schemaCache;
        if (!schema) return;
        const collection = this.collection();
        const fields = schema.collections[collection];
        const values = Object.fromEntries(fields.map((f) => [f.key,
            f.type === 'boolean' ? collection === 'job' && f.key === 'applyOpen'
                : f.type === 'date' && f.key === 'date' ? new Date().toISOString().slice(0, 10)
                    : f.type === 'image' ? null : '']));
        this.slug.set('');
        this.slugTouched = false;
        this.createAlerts.set([]);
        this.createBusy.set(false);
        this.create.set({
            collection, fields, values, slugId: cmsFieldId(),
            title: collection === 'news' ? 'New article' : 'New job opening',
            slugHelp: `Public address: /${collection === 'news' ? 'news' : 'careers'}/<slug>. Lowercase letters, numbers and hyphens.`,
        });
    }

    protected closeCreate(cr: CreateDialog): void { if (this.create() === cr) this.create.set(null); }

    protected onSlugInput(v: string): void {
        this.slugTouched = true;
        this.slug.set(v);
    }

    protected onCreateChange(key: string, v: unknown): void {
        if (key === 'title' && !this.slugTouched) this.slug.set(slugify(String(v ?? '')));
    }

    protected async submitCreate(cr: CreateDialog): Promise<void> {
        const form = this.createForm();
        if (!form) return;
        this.createAlerts.set([]);
        this.createBusy.set(true);
        try {
            const { entry } = await this.api.post<{ entry: { id: string } }>('/api/cms/entries', { collection: cr.collection, slug: this.slug().trim(), data: form.value() });
            this.toasts.show('Draft created. It is not public until it is published.', 'ok');
            this.ctx.setQuery({ entry: entry.id });
            this.closeCreate(cr);
        } catch (e) {
            this.createAlerts.update((list) => [...list, (e as Error).message]);
            form.markError((e as ApiError).details?.field);
        } finally {
            this.createBusy.set(false);
        }
    }

    // ─── Schedule dialog ───

    private openSchedule(onPick: (iso: string) => Promise<void>): void {
        const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
        this.scheduleBusy.set(false);
        this.schedule.set({ id: cmsFieldId(), min: local(new Date(Date.now() + 5 * 60_000)), value: local(new Date(Date.now() + 3600_000)), onPick });
    }

    protected closeSchedule(sc: ScheduleDialog): void { if (this.schedule() === sc) this.schedule.set(null); }

    protected async confirmSchedule(sc: ScheduleDialog, value: string): Promise<void> {
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) { this.toasts.show('Choose a date and time.', 'error'); return; }
        this.scheduleBusy.set(true);
        try {
            await sc.onPick(d.toISOString());
            this.closeSchedule(sc);
        } finally {
            this.scheduleBusy.set(false);
        }
    }
}
