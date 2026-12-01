/** Central notifications: sync failures, new inquiries, applications, content awaiting review. */
import { Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { Toasts } from '../core/feedback.service';
import { dateTime } from '../core/format';
import { UI } from '../ui/ui';

interface Notification { id: string; title: string; body: string | null; severity: string | null; link: string | null; read: boolean; created_at: string }
interface NotificationList { items: Notification[]; unread: number }

@Component({
    selector: 'adm-notifications-page',
    host: { class: 'adm-page' },
    imports: [UI],
    template: `
<adm-page-head title="Notifications" subtitle="Alerts for your role. Only notifications you are allowed to see are listed.">
    <button class="btn btn--ghost btn--sm" type="button" [disabled]="markAllDisabled()" (click)="markAll()">Mark all as read</button>
</adm-page-head>
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" [retryable]="true" (retry)="load()" />
    } @else if (data(); as d) {
        @if (!d.items.length) {
            <div class="adm-card"><adm-empty title="No notifications" text="You are all caught up." icon="notifications" /></div>
        } @else {
            <div class="adm-card" style="padding: 8px">
                @for (n of d.items; track n.id) {
                    <a class="adm-notif" [class.is-unread]="!n.read" [href]="n.link || '/admin/notifications'" (click)="open(n)">
                        <div style="display: flex; justify-content: space-between; gap: 10px; align-items: center"><strong>{{ n.title }}</strong><adm-pill [status]="n.severity || 'info'" /></div>
                        @if (n.body) {<p style="font-size: .85rem; margin: 4px 0">{{ n.body }}</p>}
                        <small>{{ dateTime(n.created_at) }}</small>
                    </a>
                }
            </div>
        }
    } @else {
        <adm-skeleton cls="adm-skel--row" [count]="6" />
    }
</div>`,
})
export class NotificationsPage {
    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    private readonly ctx = inject(AdminContext);
    protected readonly dateTime = dateTime;

    protected readonly data = signal<NotificationList | null>(null);
    protected readonly error = signal<unknown>(null);
    protected readonly markAllDisabled = signal(false);
    private seq = 0;
    private alive = true;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.alive = false));
        // Legacy re-rendered the view on every navigate(), including to the URL already shown (the bell's
        // "View all notifications", the sidebar link, an item without a link): reload from the skeleton then.
        effect(() => {
            this.ctx.query();
            untracked(() => {
                this.data.set(null);
                this.error.set(null);
                this.markAllDisabled.set(false);
                void this.load();
            });
        });
    }

    protected async load(): Promise<void> {
        const seq = ++this.seq;
        let data: NotificationList;
        try {
            data = await this.api.get<NotificationList>('/api/admin/notifications');
        } catch (e) {
            if (this.alive && seq === this.seq) this.error.set(e);
            return;
        }
        if (!this.alive || seq !== this.seq) return;
        this.markAllDisabled.set(!data.unread);
        this.data.set(data);
        this.error.set(null);
    }

    /** Marks the item read; the root click handler routes the link (a link to this page reloads it via ctx.query()). */
    protected open(n: Notification): void {
        if (!n.read) this.api.post('/api/admin/notifications/read', { ids: [n.id] }).catch(() => {});
    }

    protected async markAll(): Promise<void> {
        try {
            await this.api.post('/api/admin/notifications/read', { all: true });
            this.toasts.show('All notifications marked as read.', 'ok');
            void this.load();
        } catch (e) {
            this.toasts.show((e as Error).message, 'error');
        }
    }
}
