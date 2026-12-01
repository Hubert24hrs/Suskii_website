/**
 * Administrators. There is no public sign-up: new administrators are invited here and set their own
 * password through a one-time link. Only Super Admins can grant privileged roles (enforced by the server).
 */
import { Component, computed, DestroyRef, effect, inject, input, signal, untracked, type WritableSignal } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { Dialogs, Toasts } from '../core/feedback.service';
import { ago, dateTime, label } from '../core/format';
import { UI } from '../ui/ui';

export interface AdminUser {
    id: string;
    email: string;
    name: string;
    status: string;
    mfa_enabled: boolean;
    last_login_at: string | null;
    created_at: string;
    locked_until: string | null;
    roles: string[];
}
export interface AdminRole {
    id: string;
    name: string;
    description: string;
    is_system: boolean;
    is_privileged: boolean;
    permissions: string[];
    members: number;
}

let seq = 0;
const fid = (): string => `f-${(++seq).toString(36)}`;

const isLocked = (u: AdminUser): boolean => !!u.locked_until && new Date(u.locked_until) > new Date();

/** Role checkboxes (legacy roleChecks()): privileged roles can only be granted by a Super Admin. */
@Component({
    selector: 'adm-users-role-checks',
    host: { class: 'adm-host' },
    template: `<div class="adm-grid" style="gap: 10px">
    @for (r of roles(); track r.id) {
        <label class="adm-check" style="align-items: flex-start"><input type="checkbox" [value]="r.id" [checked]="initial().includes(r.id)" [disabled]="r.is_privileged && !isSuper() && !initial().includes(r.id)" (change)="toggle(r.id, $event)"><span><strong>{{ r.name }}</strong>@if (r.is_privileged) {<span class="adm-tag" style="margin-left: 6px">Privileged</span>}<small style="display: block; color: var(--muted); font-weight: 500">{{ r.description }}</small></span></label>
    }
    @if (!isSuper()) {<small class="adm-kpi__hint">Only a Super Admin can grant privileged roles.</small>}
</div>`,
})
export class UsersRoleChecks {
    readonly roles = input.required<AdminRole[]>();
    readonly initial = input.required<string[]>();
    /** The checked role ids; mutated as boxes are toggled. */
    readonly selection = input.required<Set<string>>();
    readonly isSuper = input.required<boolean>();

    protected toggle(id: string, e: Event): void {
        if ((e.target as HTMLInputElement).checked) this.selection().add(id);
        else this.selection().delete(id);
    }
}

interface InviteState { roles: AdminRole[]; selection: Set<string>; ids: { name: string; email: string }; alert: WritableSignal<string | null>; busy: WritableSignal<boolean> }
interface EditState { u: AdminUser; roles: AdminRole[]; self: boolean; locked: boolean; selection: Set<string>; nameId: string; alerts: WritableSignal<string[]>; busy: WritableSignal<boolean> }
interface LinkModal { id: number; title: string; link: string; text: string }

@Component({
    selector: 'adm-users-page',
    host: { class: 'adm-page' },
    imports: [UI, UsersRoleChecks],
    template: `
<adm-page-head title="Administrators" subtitle="People who can sign in to the central admin.">
    @if (manage) {<button class="btn btn--dark btn--sm" type="button" (click)="openInvite()"><svg admIcon="plus" cls="icon icon--sm"></svg>Invite administrator</button>}
</adm-page-head>
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" [retryable]="true" (retry)="retry()" />
    } @else if (users(); as list) {
        @if (!list.length) {
            <adm-empty title="Nothing to show" text="Try changing the filters." />
        } @else {
            <div class="adm-table-wrap"><table class="adm-table">
                <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Roles</th><th scope="col">Status</th><th scope="col">Two-factor</th><th scope="col">Last sign-in</th></tr></thead>
                <tbody>
                    @for (u of list; track u.id) {
                        <tr [class.is-clickable]="manage" [attr.tabindex]="manage ? 0 : null" (click)="rowClick(u)" (keydown.enter)="rowClick(u)">
                            <td><span>{{ u.name }}@if (u.id === meId()) {<small class="adm-kpi__hint">{{ ' (you)' }}</small>}</span></td>
                            <td class="muted">{{ u.email }}</td>
                            <td><div class="adm-tags">
                                @for (r of u.roles; track r) {<span class="adm-tag">{{ roleName()[r] ?? r }}</span>} @empty {<span class="adm-kpi__hint">No role</span>}
                            </div></td>
                            <td><adm-pill [status]="locked(u) ? 'locked' : u.status" /></td>
                            <td>@if (u.mfa_enabled) {<adm-pill status="active" />} @else {<span class="adm-kpi__hint">Off</span>}</td>
                            <td class="muted">{{ u.last_login_at ? ago(u.last_login_at) : 'Never' }}</td>
                        </tr>
                    }
                </tbody>
            </table></div>
        }
    } @else {
        <adm-skeleton cls="adm-skel--row" [count]="6" />
    }
</div>

@if (inviting(); as st) {
    <adm-modal title="Invite administrator" [wide]="true" (closed)="inviting.set(null)">
        <div class="adm-form">
            <div>@if (st.alert(); as msg) {<adm-banner kind="error">{{ msg }}</adm-banner>}</div>
            <div class="adm-field"><label [attr.for]="st.ids.name">Full name</label><input #inviteName class="adm-input" maxlength="120" autocomplete="off" [id]="st.ids.name"></div>
            <div class="adm-field"><label [attr.for]="st.ids.email">Work email</label><input #inviteEmail class="adm-input" type="email" maxlength="254" autocomplete="off" [id]="st.ids.email"></div>
            <div class="adm-field"><span class="adm-field__label">Roles</span><adm-users-role-checks [roles]="st.roles" [initial]="[]" [selection]="st.selection" [isSuper]="isSuper()" /></div>
        </div>
        <div modal-actions>
            <button class="btn btn--ghost" type="button" (click)="inviting.set(null)">Cancel</button>
            <button class="btn btn--dark" type="button" [disabled]="st.busy()" (click)="sendInvite(st, inviteName.value, inviteEmail.value)">Send invitation</button>
        </div>
    </adm-modal>
}

@for (st of editors(); track st.nameId) {
    <adm-modal [title]="st.u.name" [wide]="true" (closed)="closeEdit(st)">
        <div class="adm-form">
            <div>@for (msg of st.alerts(); track $index) {<adm-banner kind="error">{{ msg }}</adm-banner>}</div>
            <dl class="adm-kv">
                <dt>Email</dt><dd>{{ st.u.email }}</dd>
                <dt>Created</dt><dd>{{ dateTime(st.u.created_at) }}</dd>
                <dt>Last sign-in</dt><dd>{{ dateTime(st.u.last_login_at) }}</dd>
                <dt>Two-factor</dt><dd>{{ st.u.mfa_enabled ? 'On' : 'Off' }}</dd>
                <dt>Status</dt><dd>{{ st.locked ? 'Locked until ' + dateTime(st.u.locked_until) : label(st.u.status) }}</dd>
            </dl>
            <div class="adm-field"><label [attr.for]="st.nameId">Name</label><input #editName class="adm-input" maxlength="120" [value]="st.u.name" [id]="st.nameId"></div>
            <div class="adm-field"><span class="adm-field__label">Roles</span><adm-users-role-checks [roles]="st.roles" [initial]="st.u.roles" [selection]="st.selection" [isSuper]="isSuper()" /></div>
            <div class="adm-actions">
                @if (st.locked) {<button class="btn btn--ghost btn--sm" type="button" (click)="unlock(st)">Unlock</button>}
                @if (st.u.status === 'active') {<button class="btn btn--ghost btn--sm" type="button" (click)="resetLink(st)">Create password reset link</button>}
                <button class="btn btn--ghost btn--sm" type="button" (click)="revokeSessions(st)">Revoke sessions</button>
                @if (!st.self) {<button class="btn btn--{{ st.u.status === 'active' ? 'danger' : 'ghost' }} btn--sm" type="button" (click)="toggleStatus(st)">{{ st.u.status === 'active' ? 'Disable account' : 'Enable account' }}</button>}
            </div>
        </div>
        <div modal-actions>
            <button class="btn btn--ghost" type="button" (click)="closeEdit(st)">Cancel</button>
            <button class="btn btn--dark" type="button" [disabled]="st.busy()" (click)="save(st, editName.value)">Save changes</button>
        </div>
    </adm-modal>
}

@for (m of links(); track m.id) {
    <adm-modal [title]="m.title" (closed)="closeLink(m)">
        <div class="adm-form">
            <adm-banner kind="warn">{{ m.text }}</adm-banner>
            <input class="adm-input" readonly [value]="m.link" (focus)="selectAll($event)">
            <button class="btn btn--ghost btn--sm" type="button" (click)="copy(m.link)">Copy link</button>
        </div>
    </adm-modal>
}`,
})
export class UsersPage {
    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    private readonly dialogs = inject(Dialogs);
    protected readonly ctx = inject(AdminContext);
    protected readonly ago = ago;
    protected readonly dateTime = dateTime;
    protected readonly label = label;

    protected readonly manage = this.ctx.can('users.manage');
    protected readonly meId = computed(() => this.ctx.me()?.user.id);
    protected readonly isSuper = computed(() => !!this.ctx.me()?.roles.includes('super_admin'));

    protected readonly users = signal<AdminUser[] | null>(null);
    private readonly roles = signal<AdminRole[] | null>(null);
    protected readonly roleName = computed(() => Object.fromEntries((this.roles() ?? []).map((r) => [r.id, r.name])) as Record<string, string | undefined>);
    protected readonly error = signal<unknown>(null);

    protected readonly inviting = signal<InviteState | null>(null);
    /**
     * Open administrator editors. Legacy modal() stacked a new modal over any already open, and every refresh
     * after an action reopened the ?id= editor on top, so the editors underneath (with their unsaved edits) survive.
     */
    protected readonly editors = signal<EditState[]>([]);
    protected readonly links = signal<LinkModal[]>([]);
    private linkSeq = 0;
    private token = 0;
    private alive = true;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.alive = false));
        // The legacy view re-rendered (skeleton first) whenever the URL changed; ?id= opens that administrator.
        effect(() => {
            const q = this.ctx.query();
            untracked(() => {
                this.users.set(null);
                this.error.set(null);
                void this.load(q.get('id'));
            });
        });
    }

    protected locked(u: AdminUser): boolean { return isLocked(u); }

    protected retry(): void { void this.load(); }

    /**
     * Loads users and roles; `focusId` (?id=) opens that administrator's editor (only when managing).
     * As in legacy load(), this also happens on the refresh after an action.
     */
    private async load(focusId: string | null = this.ctx.query().get('id')): Promise<void> {
        const t = ++this.token;
        let users: AdminUser[];
        let roles: AdminRole[];
        try {
            [{ users }, { roles }] = await Promise.all([
                this.api.get<{ users: AdminUser[] }>('/api/admin/users'),
                this.api.get<{ roles: AdminRole[] }>('/api/admin/roles'),
            ]);
        } catch (e) {
            if (!this.alive || t !== this.token) return;
            this.users.set(null);
            this.error.set(e);
            return;
        }
        if (!this.alive || t !== this.token) return;
        this.error.set(null);
        this.roles.set(roles);
        this.users.set(users);
        const focus = focusId ? users.find((u) => u.id === focusId) : undefined;
        if (focus && this.manage) this.openEdit(focus, roles);
    }

    protected rowClick(u: AdminUser): void {
        const roles = this.roles();
        if (this.manage && roles) this.openEdit(u, roles);
    }

    // ─── Invite ───
    protected openInvite(): void {
        const roles = this.roles();
        if (!roles) return; // legacy: nothing opens before the roles have loaded
        this.inviting.set({ roles, selection: new Set(), ids: { name: fid(), email: fid() }, alert: signal(null), busy: signal(false) });
    }

    protected async sendInvite(st: InviteState, name: string, email: string): Promise<void> {
        st.alert.set(null);
        st.busy.set(true);
        try {
            const res = await this.api.post<{ inviteLink: string | null }>('/api/admin/users', { name, email, roles: this.selected(st.roles, st.selection) });
            void this.load();
            if (res.inviteLink) {
                this.close(this.inviting, st);
                this.openLink('Share the invitation link', res.inviteLink, 'Email delivery is not configured, so send this one-time link to the new administrator through a secure channel. It expires in 72 hours and can be used once.');
                return;
            }
            this.toasts.show('Invitation sent by email.', 'ok');
            this.close(this.inviting, st);
        } catch (e) {
            st.alert.set((e as Error).message);
        } finally {
            st.busy.set(false);
        }
    }

    // ─── Edit ───
    private openEdit(u: AdminUser, roles: AdminRole[]): void {
        const st: EditState = {
            u, roles, self: u.id === this.meId(), locked: isLocked(u), selection: new Set(u.roles.filter((id) => roles.some((r) => r.id === id))),
            nameId: fid(), alerts: signal([]), busy: signal(false),
        };
        this.editors.update((list) => [...list, st]);
    }

    protected closeEdit(st: EditState): void { this.editors.update((list) => list.filter((x) => x !== st)); }

    private async doAction(st: EditState, fn: () => Promise<unknown>, success: string): Promise<boolean> {
        st.alerts.set([]);
        try {
            await fn();
            this.toasts.show(success, 'ok');
            void this.load();
            return true;
        } catch (e) {
            st.alerts.update((a) => [...a, (e as Error).message]);
            return false;
        }
    }

    protected unlock(st: EditState): void {
        void this.doAction(st, () => this.api.patch(`/api/admin/users/${st.u.id}`, { unlock: true }), 'Account unlocked.');
    }

    protected async resetLink(st: EditState): Promise<void> {
        try {
            const res = await this.api.post<{ link: string; expiresInMinutes: number }>(`/api/admin/users/${st.u.id}/reset-link`);
            this.openLink('Password reset link', res.link, `Send this one-time link to ${st.u.name} through a secure channel. It expires in ${res.expiresInMinutes} minutes.`);
        } catch (e) {
            st.alerts.update((a) => [...a, (e as Error).message]);
        }
    }

    protected async revokeSessions(st: EditState): Promise<void> {
        const ok = await this.dialogs.confirm({
            title: 'Sign out everywhere?',
            message: `All of ${st.self ? 'your other' : `${st.u.name}’s`} sessions will end immediately.`,
            confirmLabel: 'Sign out sessions',
        });
        if (ok) void this.doAction(st, () => this.api.post(`/api/admin/users/${st.u.id}/revoke-sessions`), 'Sessions revoked.');
    }

    protected async toggleStatus(st: EditState): Promise<void> {
        const u = st.u;
        const disabling = u.status === 'active';
        const ok = await this.dialogs.confirm({
            title: disabling ? `Disable ${u.name}?` : `Re-enable ${u.name}?`,
            message: disabling ? 'They are signed out immediately and cannot sign in until re-enabled.' : 'They will be able to sign in again.',
            confirmLabel: disabling ? 'Disable' : 'Enable',
            danger: disabling,
        });
        if (!ok) return;
        if (await this.doAction(st, () => this.api.patch(`/api/admin/users/${u.id}`, { status: disabling ? 'disabled' : 'active' }), disabling ? 'Administrator disabled.' : 'Administrator enabled.')) {
            this.closeEdit(st);
        }
    }

    protected async save(st: EditState, name: string): Promise<void> {
        const u = st.u;
        const body: { name?: string; roles?: string[] } = {};
        if (name.trim() !== u.name) body.name = name;
        const next = this.selected(st.roles, st.selection);
        if (next.slice().sort().join() !== u.roles.slice().sort().join()) body.roles = next;
        if (!Object.keys(body).length) {
            this.closeEdit(st);
            return;
        }
        st.busy.set(true);
        try {
            if (await this.doAction(st, () => this.api.patch(`/api/admin/users/${u.id}`, body), 'Administrator updated.')) this.closeEdit(st);
        } finally {
            st.busy.set(false);
        }
    }

    /** Checked role ids, in role order (as the legacy checkbox list). */
    private selected(roles: AdminRole[], selection: Set<string>): string[] {
        return roles.filter((r) => selection.has(r.id)).map((r) => r.id);
    }

    // ─── Link boxes ───
    private openLink(title: string, link: string, text: string): void {
        this.links.update((l) => [...l, { id: ++this.linkSeq, title, link, text }]);
    }

    protected closeLink(m: LinkModal): void { this.links.update((l) => l.filter((x) => x !== m)); }

    protected selectAll(e: Event): void { (e.target as HTMLInputElement).select(); }

    protected copy(link: string): void {
        navigator.clipboard?.writeText(link).then(() => this.toasts.show('Link copied.', 'ok'), () => {});
    }

    private close<T>(sig: WritableSignal<T | null>, st: T): void {
        if (sig() === st) sig.set(null);
    }
}
