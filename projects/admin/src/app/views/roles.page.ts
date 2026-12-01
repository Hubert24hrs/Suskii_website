/** Roles and the permission matrix. Built-in roles are fixed; custom roles can be created by Super Admins. */
import { Component, computed, DestroyRef, effect, inject, signal, untracked, type WritableSignal } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { Dialogs, Toasts } from '../core/feedback.service';
import { UI } from '../ui/ui';

interface Role {
    id: string;
    name: string;
    description: string;
    is_system: boolean;
    is_privileged: boolean;
    permissions: string[];
    members: number;
}
interface Permission { id: string; category: string; description: string }
interface RolesData { roles: Role[]; permissions: Permission[] }
interface EditorState { role: Role | null; permissions: Permission[]; ids: { name: string; desc: string }; alert: WritableSignal<string | null>; busy: WritableSignal<boolean> }

let seq = 0;
const fid = (): string => `f-r${(++seq).toString(36)}`;

@Component({
    selector: 'adm-roles-page',
    host: { class: 'adm-page' },
    imports: [UI],
    template: `
<adm-page-head title="Roles & Permissions" subtitle="What each role can see and do. Permissions are enforced by the server on every request.">
    @if (manage) {<button class="btn btn--dark btn--sm" type="button" (click)="openEditor(null)"><svg admIcon="plus" cls="icon icon--sm"></svg>New custom role</button>}
</adm-page-head>
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" [retryable]="true" (retry)="load()" />
    } @else if (data(); as d) {
        <div class="adm-table-wrap"><table class="adm-table adm-matrix">
            <thead><tr>
                <th scope="col">Permission</th>
                @for (r of d.roles; track r.id) {
                    <th scope="col" class="center" [attr.title]="r.description">{{ r.name }}<div style="font-weight: 500; text-transform: none; letter-spacing: 0">{{ r.members + ' member' + (r.members === 1 ? '' : 's') }}</div></th>
                }
            </tr></thead>
            <tbody>
                @for (c of categories(); track c) {
                    <tr><th scope="rowgroup" [attr.colspan]="d.roles.length + 1" style="background: #F4F5FA; position: static">{{ c }}</th></tr>
                    @for (p of byCategory(d.permissions, c); track p.id) {
                        <tr>
                            <td><strong style="font-size: .82rem">{{ p.description }}</strong><div class="adm-kpi__hint" style="margin-top: 0">{{ p.id }}</div></td>
                            @for (r of d.roles; track r.id) {
                                <td class="center" [attr.aria-label]="r.name + ': ' + (r.permissions.includes(p.id) ? 'allowed' : 'not allowed')">
                                    @if (r.permissions.includes(p.id)) {<svg admIcon="check" cls="icon icon--sm"></svg>} @else {<span aria-hidden="true" style="color: var(--line-strong)">—</span>}
                                </td>
                            }
                        </tr>
                    }
                }
            </tbody>
        </table></div>
        @if (manage && custom().length) {
            <section class="adm-card adm-section-gap">
                <div class="adm-card__head"><h2>Custom roles</h2></div>
                <div class="adm-grid" style="gap: 8px">
                    @for (r of custom(); track r.id) {
                        <div class="adm-actions" style="justify-content: space-between">
                            <span><strong>{{ r.name }}</strong>{{ ' · ' + r.permissions.length + ' permissions · ' + r.members + ' members' }}</span>
                            <div class="adm-actions">
                                <button class="btn btn--ghost btn--sm" type="button" (click)="openEditor(r)">Edit</button>
                                <button class="btn btn--ghost btn--sm" type="button" (click)="remove(r)"><svg admIcon="trash" cls="icon icon--sm"></svg></button>
                            </div>
                        </div>
                    }
                </div>
            </section>
        }
    } @else {
        <adm-skeleton cls="adm-skel--chart" />
    }
</div>

@if (editor(); as st) {
    <adm-modal [title]="st.role ? 'Edit ' + st.role.name : 'New custom role'" [wide]="true" (closed)="editor.set(null)">
        <div class="adm-form">
            <div>@if (st.alert(); as msg) {<adm-banner kind="error">{{ msg }}</adm-banner>}</div>
            <div class="adm-field"><label [attr.for]="st.ids.name">Name</label><input #roleName class="adm-input" maxlength="60" [value]="st.role?.name ?? ''" [disabled]="!!st.role" [id]="st.ids.name"></div>
            <div class="adm-field"><label [attr.for]="st.ids.desc">Description</label><input #roleDesc class="adm-input" maxlength="300" [value]="st.role?.description ?? ''" [disabled]="!!st.role" [id]="st.ids.desc"></div>
            <adm-banner kind="info">Roles that can manage administrators, roles, integrations, settings or publish content are privileged; only Super Admins can grant them.</adm-banner>
            <div #permBoxes class="adm-grid adm-grid--2" style="gap: 8px">
                @for (p of st.permissions; track p.id) {
                    <label class="adm-check"><input type="checkbox" [value]="p.id" [checked]="!!st.role?.permissions?.includes(p.id)"><span>{{ p.description }}<small style="display: block; color: var(--muted)">{{ p.category + ' · ' + p.id }}</small></span></label>
                }
            </div>
        </div>
        <div modal-actions>
            <button class="btn btn--ghost" type="button" (click)="editor.set(null)">Cancel</button>
            <button class="btn btn--dark" type="button" [disabled]="st.busy()" (click)="saveRole(st, roleName.value, roleDesc.value, permBoxes)">{{ st.role ? 'Save' : 'Create role' }}</button>
        </div>
    </adm-modal>
}`,
})
export class RolesPage {
    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    private readonly dialogs = inject(Dialogs);
    private readonly ctx = inject(AdminContext);

    protected readonly manage = this.ctx.can('roles.manage');
    protected readonly data = signal<RolesData | null>(null);
    protected readonly error = signal<unknown>(null);
    protected readonly editor = signal<EditorState | null>(null);
    protected readonly categories = computed(() => [...new Set((this.data()?.permissions ?? []).map((p) => p.category))]);
    protected readonly custom = computed(() => (this.data()?.roles ?? []).filter((r) => !r.is_system));
    private token = 0;
    private alive = true;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.alive = false));
        // The legacy view re-rendered (skeleton first, fresh data) whenever it was navigated to, even on the same URL.
        // Open editors survive, as legacy modals on document.body did.
        effect(() => {
            this.ctx.query();
            untracked(() => {
                this.data.set(null);
                this.error.set(null);
                void this.load();
            });
        });
    }

    protected byCategory(permissions: Permission[], c: string): Permission[] {
        return permissions.filter((p) => p.category === c);
    }

    protected async load(): Promise<void> {
        const t = ++this.token;
        let data: RolesData;
        try {
            data = await this.api.get<RolesData>('/api/admin/roles');
        } catch (e) {
            if (!this.alive || t !== this.token) return;
            // Legacy kept the last loaded data on a failed reload, so "New custom role" still opens the editor.
            this.error.set(e);
            return;
        }
        if (!this.alive || t !== this.token) return;
        this.error.set(null);
        this.data.set(data);
    }

    protected openEditor(role: Role | null): void {
        const d = this.data();
        if (!d) return; // legacy: nothing opens before the permissions have loaded
        this.editor.set({ role, permissions: d.permissions, ids: { name: fid(), desc: fid() }, alert: signal(null), busy: signal(false) });
    }

    protected async saveRole(st: EditorState, name: string, description: string, boxes: HTMLElement): Promise<void> {
        const perms = Array.from(boxes.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).filter((cb) => cb.checked).map((cb) => cb.value);
        st.busy.set(true);
        try {
            if (st.role) await this.api.put(`/api/admin/roles/${st.role.id}`, { permissions: perms });
            else await this.api.post('/api/admin/roles', { name, description, permissions: perms });
            this.toasts.show(st.role ? 'Role updated.' : 'Role created.', 'ok');
            void this.load();
            if (this.editor() === st) this.editor.set(null);
        } catch (e) {
            st.alert.set((e as Error).message);
        } finally {
            st.busy.set(false);
        }
    }

    protected async remove(r: Role): Promise<void> {
        if (!(await this.dialogs.confirm({ title: `Delete ${r.name}?`, message: 'Roles with members cannot be deleted.', confirmLabel: 'Delete', danger: true }))) return;
        try {
            await this.api.delete(`/api/admin/roles/${r.id}`);
            this.toasts.show('Role deleted.', 'ok');
            void this.load();
        } catch (e) {
            this.toasts.show((e as Error).message, 'error');
        }
    }
}
