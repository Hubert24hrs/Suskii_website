import { Component, computed, HostListener, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterOutlet } from '@angular/router';
import { Dialogs, Toasts } from './core/feedback.service';
import { Session } from './core/session.service';
import { AdmModal } from './ui/ui';
import { MediaPickerHost } from './views/media-picker';

/**
 * Root: the router outlet plus app-wide toasts and confirm/prompt dialogs, and the screen shown when
 * the deployment has no admin database. Links to "/admin/…" are handled by the router, as before.
 */
@Component({
    selector: 'adm-root',
    imports: [RouterOutlet, AdmModal, FormsModule, MediaPickerHost],
    template: `
    @if (session.status() === 'unavailable') {
        <div class="adm-auth">
            <div class="adm-auth__card">
                <div class="adm-auth__brand"><img src="/assets/brand/suskii-logo-sm.webp" alt="" width="99" height="112"><div><strong>SUSKII</strong><span>Central administration</span></div></div>
                <h1>The admin is not set up yet</h1>
                <p class="adm-lead">The admin database is not configured on this deployment.</p>
                <p>Connect a PostgreSQL database (DATABASE_URL), redeploy, then create the first administrator. See docs/DEPLOYMENT.md.</p>
                <p style="margin-top: 16px"><a class="btn btn--ghost" href="/" target="_self">Back to the website</a></p>
            </div>
        </div>
    } @else {
        <router-outlet />
    }
    @if (toasts.items().length) {
        <div class="adm-toasts" role="status" aria-live="polite">
            @for (t of toasts.items(); track t.id) {<div class="adm-toast adm-toast--{{ t.kind }}">{{ t.message }}</div>}
        </div>
    }
    @if (dialogs.confirmState(); as c) {
        <adm-modal [title]="c.opts.title" (closed)="finishConfirm(false)">
            <div class="adm-form">
                <p>{{ c.opts.message }}</p>
                @if (c.opts.requireText) {
                    <div class="adm-field"><label for="adm-confirm-text">Type "{{ c.opts.requireText }}" to confirm</label>
                        <input id="adm-confirm-text" class="adm-input" autocomplete="off" [attr.aria-label]="'Type ' + c.opts.requireText + ' to confirm'" [(ngModel)]="confirmText"></div>
                }
            </div>
            <div modal-actions>
                <button class="btn btn--ghost" type="button" (click)="finishConfirm(false)">Cancel</button>
                <button class="btn {{ c.opts.danger ? 'btn--danger' : 'btn--dark' }}" type="button" (click)="finishConfirm(true)">{{ c.opts.confirmLabel || 'Confirm' }}</button>
            </div>
        </adm-modal>
    }
    <adm-media-picker-host />
    @if (dialogs.promptState(); as p) {
        <adm-modal [title]="p.opts.title" (closed)="finishPrompt(null)">
            <div class="adm-form"><p>{{ p.opts.message }}</p>
                <div class="adm-field"><label for="adm-prompt-text">{{ p.opts.label || 'Note' }}</label>
                    <textarea id="adm-prompt-text" class="adm-textarea" [attr.maxlength]="p.opts.maxlength || 300" [(ngModel)]="promptText"></textarea></div>
            </div>
            <div modal-actions>
                <button class="btn btn--ghost" type="button" (click)="finishPrompt(null)">Cancel</button>
                <button class="btn btn--dark" type="button" (click)="finishPrompt(promptText.trim())">{{ p.opts.confirmLabel || 'Send' }}</button>
            </div>
        </adm-modal>
    }`,
})
export class AdminRoot {
    protected readonly session = inject(Session);
    protected readonly toasts = inject(Toasts);
    protected readonly dialogs = inject(Dialogs);
    private readonly router = inject(Router);
    protected confirmText = '';
    protected promptText = '';

    /** Plain links to /admin/… stay inside the app (same as the legacy click interceptor). */
    @HostListener('document:click', ['$event'])
    onClick(e: MouseEvent): void {
        const a = (e.target as Element | null)?.closest?.('a[href^="/admin"]') as HTMLAnchorElement | null;
        if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0 || e.defaultPrevented) return;
        e.preventDefault();
        void this.router.navigateByUrl(a.getAttribute('href')!.replace(/^\/admin(?=\/|$|\?)/, '') || '/');
    }

    protected finishConfirm(ok: boolean): void {
        const c = this.dialogs.confirmState();
        if (!c) return;
        if (ok && c.opts.requireText && this.confirmText.trim() !== c.opts.requireText) {
            this.toasts.show(`Type "${c.opts.requireText}" exactly to confirm.`, 'error');
            return;
        }
        this.dialogs.confirmState.set(null);
        this.confirmText = '';
        c.resolve(ok);
    }

    protected finishPrompt(v: string | null): void {
        const p = this.dialogs.promptState();
        if (!p) return;
        this.dialogs.promptState.set(null);
        this.promptText = '';
        p.resolve(v);
    }
}
