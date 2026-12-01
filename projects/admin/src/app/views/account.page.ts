/** The signed-in administrator's own security: password, two-factor authentication and sessions. */
import { Component, computed, DestroyRef, effect, inject, signal, untracked, type WritableSignal } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { Dialogs, Toasts } from '../core/feedback.service';
import { Session } from '../core/session.service';
import { dateTime } from '../core/format';
import { type BannerKind, UI } from '../ui/ui';

interface AuthSession { id: string; created_at: string; last_seen_at: string; expires_at: string; ip: string | null; user_agent: string | null; current: boolean }
interface MfaSetup { secret: string; uri: string; qr: string }
interface SetupState { res: MfaSetup; codeId: string; alert: WritableSignal<string | null>; busy: WritableSignal<boolean> }
interface DisableState { pwId: string; alert: WritableSignal<string | null>; busy: WritableSignal<boolean> }

let seq = 0;
const fid = (): string => `f-a${(++seq).toString(36)}`;

/** "Chrome on Windows" from a user agent string. */
export function describeAgent(ua: string | null | undefined = ''): string {
    const s = ua === undefined ? '' : String(ua);
    const browser = /Edg\//.test(s) ? 'Edge' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : 'Browser';
    const os = /iPhone|iPad/.test(s) ? 'iOS' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /Mac OS X/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : '';
    return os ? `${browser} on ${os}` : browser;
}

@Component({
    selector: 'adm-account-page',
    host: { class: 'adm-page' },
    imports: [UI],
    template: `
<adm-page-head title="My account" [subtitle]="head().subtitle" />
@if (head().required) {<adm-banner kind="warn">Your role requires two-factor authentication. Set it up below to continue using the admin.</adm-banner>}
@if (head().recommended) {<adm-banner kind="info">Welcome. As a Super Admin, please turn on two-factor authentication now.</adm-banner>}

<div class="adm-grid adm-grid--2">
    <section class="adm-card">
        <div class="adm-card__head"><h2>Password</h2></div>
        <form class="adm-form" (submit)="changePassword($event, pwCurrent, pwNext, pwAgain)">
            <div>@if (pwAlert(); as a) {<adm-banner [kind]="a.kind">{{ a.text }}</adm-banner>}</div>
            <div class="adm-field"><label [attr.for]="ids.current">Current password</label><input #pwCurrent class="adm-input" type="password" autocomplete="current-password" [id]="ids.current"></div>
            <div class="adm-field"><label [attr.for]="ids.next">New password</label><input #pwNext class="adm-input" type="password" autocomplete="new-password" minlength="12" [id]="ids.next"><small>At least 12 characters, using three of: lowercase, uppercase, numbers, symbols. Not your email address.</small></div>
            <div class="adm-field"><label [attr.for]="ids.again">Confirm new password</label><input #pwAgain class="adm-input" type="password" autocomplete="new-password" [id]="ids.again"></div>
            <div class="adm-actions"><button class="btn btn--dark btn--sm" type="submit">Change password</button></div>
        </form>
    </section>
    <section class="adm-card">
        <div class="adm-card__head"><h2>Two-factor authentication</h2><span class="adm-state adm-state--{{ mfaOn() ? 'connected' : 'not_configured' }}">{{ mfaOn() ? 'On' : 'Off' }}</span></div>
        @if (mfaOn()) {
            <p>Signing in requires a code from your authenticator app, or one of your recovery codes.</p>
            <div class="adm-actions adm-section-gap"><button class="btn btn--ghost btn--sm" type="button" (click)="openDisable()">Turn off two-factor</button></div>
        } @else {
            <p>Protect your account with a 6-digit code from an authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password.</p>
            <div class="adm-actions adm-section-gap"><button class="btn btn--dark btn--sm" type="button" (click)="setup()">Set up two-factor</button></div>
        }
    </section>
</div>

<section class="adm-card adm-section-gap">
    <div class="adm-card__head"><div><h2>Active sessions</h2><p>Devices currently signed in to your account.</p></div></div>
    @if (sessionsError(); as e) {
        <adm-error-state [error]="e" />
    } @else if (sessions(); as list) {
        @if (!list.length) {
            <adm-empty title="Nothing to show" text="Try changing the filters." />
        } @else {
            <div class="adm-table-wrap"><table class="adm-table">
                <thead><tr><th scope="col">Device</th><th scope="col">IP address</th><th scope="col">Signed in</th><th scope="col">Last active</th><th scope="col"></th></tr></thead>
                <tbody>
                    @for (s of list; track s.id) {
                        <tr>
                            <td><span [attr.title]="s.user_agent ?? ''">{{ describeAgent(s.user_agent) }}@if (s.current) {<strong>{{ ' · this device' }}</strong>}</span></td>
                            <td class="mono muted">{{ s.ip ?? '—' }}</td>
                            <td>{{ dateTime(s.created_at) }}</td>
                            <td>{{ dateTime(s.last_seen_at) }}</td>
                            <td>@if (!s.current) {<button class="btn btn--ghost btn--sm" type="button" (click)="signOut(s, $event)">Sign out</button>}</td>
                        </tr>
                    }
                </tbody>
            </table></div>
        }
    }
</section>

@if (setupState(); as st) {
    <adm-modal title="Set up two-factor authentication" (closed)="setupState.set(null)">
        <div class="adm-form">
            <p>1. Scan this QR code with your authenticator app.</p>
            <img [src]="st.res.qr" alt="QR code for your authenticator app" width="220" height="220" style="margin: 0 auto; border: 1px solid var(--line); border-radius: 12px">
            <details><summary>Can’t scan? Enter this key instead</summary><code class="adm-code" style="display: block; margin-top: 6px">{{ st.res.secret }}</code></details>
            <p>2. Enter the 6-digit code it shows.</p>
            <div>@if (st.alert(); as msg) {<adm-banner kind="error">{{ msg }}</adm-banner>}</div>
            <div class="adm-field"><label [attr.for]="st.codeId">Code</label><input #mfaCode class="adm-input" inputmode="numeric" autocomplete="one-time-code" maxlength="8" [id]="st.codeId"></div>
        </div>
        <div modal-actions>
            <button class="btn btn--ghost" type="button" (click)="setupState.set(null)">Cancel</button>
            <button class="btn btn--dark" type="button" [disabled]="st.busy()" (click)="enable(st, mfaCode.value)">Turn on</button>
        </div>
    </adm-modal>
}

@if (disableState(); as st) {
    <adm-modal title="Turn off two-factor authentication?" (closed)="disableState.set(null)">
        <div class="adm-form">
            <adm-banner kind="warn">Your account will be protected by your password only. If your role requires two-factor authentication you will be asked to set it up again.</adm-banner>
            <div>@if (st.alert(); as msg) {<adm-banner kind="error">{{ msg }}</adm-banner>}</div>
            <div class="adm-field"><label [attr.for]="st.pwId">Confirm with your password</label><input #mfaPw class="adm-input" type="password" autocomplete="current-password" [id]="st.pwId"></div>
        </div>
        <div modal-actions>
            <button class="btn btn--ghost" type="button" (click)="disableState.set(null)">Cancel</button>
            <button class="btn btn--danger" type="button" [disabled]="st.busy()" (click)="disable(st, mfaPw.value)">Turn off</button>
        </div>
    </adm-modal>
}

@if (recovery(); as codes) {
    <adm-modal title="Save your recovery codes" (closed)="recovery.set(null)">
        <div class="adm-form">
            <adm-banner kind="warn">Each code lets you sign in once if you lose your phone. They are shown only now — store them in a password manager.</adm-banner>
            <pre class="adm-code" style="font-size: 1rem; letter-spacing: .05em">{{ codes }}</pre>
            <div class="adm-actions"><button class="btn btn--ghost btn--sm" type="button" (click)="copyCodes(codes)">Copy codes</button></div>
        </div>
        <div modal-actions>
            <button class="btn btn--dark" type="button" (click)="savedCodes()">I have saved them</button>
        </div>
    </adm-modal>
}`,
})
export class AccountPage {
    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    private readonly dialogs = inject(Dialogs);
    private readonly session = inject(Session);
    private readonly ctx = inject(AdminContext);
    protected readonly dateTime = dateTime;
    protected readonly describeAgent = describeAgent;
    protected readonly ids = { current: fid(), next: fid(), again: fid() };

    /** Header and banners, drawn from the session as it was when the page rendered (as the legacy view). */
    protected readonly head = computed(() => {
        const reason = this.ctx.query().get('mfa');
        const me = untracked(this.ctx.me);
        return {
            subtitle: me ? `${me.user.name} · ${me.user.email}` : '',
            required: reason === 'required' || !!me?.mfaEnrollmentRequired,
            recommended: reason === 'recommended' && !me?.user.mfaEnabled,
        };
    });
    protected readonly mfaOn = computed(() => !!this.ctx.me()?.user.mfaEnabled);

    protected readonly pwAlert = signal<{ kind: BannerKind; text: string } | null>(null);
    protected readonly sessions = signal<AuthSession[] | null>(null);
    protected readonly sessionsError = signal<unknown>(null);
    protected readonly setupState = signal<SetupState | null>(null);
    protected readonly disableState = signal<DisableState | null>(null);
    protected readonly recovery = signal<string | null>(null);
    private token = 0;
    private alive = true;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.alive = false));
        effect(() => {
            this.ctx.query();
            untracked(() => void this.loadSessions());
        });
    }

    // ─── Password ───
    protected async changePassword(e: Event, current: HTMLInputElement, next: HTMLInputElement, again: HTMLInputElement): Promise<void> {
        e.preventDefault();
        this.pwAlert.set(null);
        if (next.value !== again.value) {
            this.pwAlert.set({ kind: 'error', text: 'The new passwords do not match.' });
            return;
        }
        try {
            await this.api.post('/api/auth/password/change', { current: current.value, next: next.value });
            current.value = next.value = again.value = '';
            this.pwAlert.set({ kind: 'ok', text: 'Password changed. Your other sessions were signed out.' });
        } catch (err) {
            this.pwAlert.set({ kind: 'error', text: (err as Error).message });
        }
    }

    // ─── Two-factor ───
    protected async setup(): Promise<void> {
        let res: MfaSetup;
        try {
            res = await this.api.post<MfaSetup>('/api/auth/mfa/setup');
        } catch (e) {
            this.toasts.show((e as Error).message, 'error');
            return;
        }
        if (!this.alive) return;
        this.setupState.set({ res, codeId: fid(), alert: signal(null), busy: signal(false) });
    }

    protected async enable(st: SetupState, code: string): Promise<void> {
        st.alert.set(null);
        st.busy.set(true);
        try {
            const out = await this.api.post<{ recoveryCodes: string[] }>('/api/auth/mfa/enable', { code: code.replace(/\s/g, '') });
            // Update the session so the shell no longer forces enrolment (the legacy view mutated it in place).
            this.session.me.update((me) => (me ? { ...me, user: { ...me.user, mfaEnabled: true }, mfaEnrollmentRequired: false } : me));
            if (this.setupState() === st) this.setupState.set(null);
            this.recovery.set(out.recoveryCodes.join('\n'));
        } catch (e) {
            st.alert.set((e as Error).message);
        } finally {
            st.busy.set(false);
        }
    }

    protected openDisable(): void {
        this.disableState.set({ pwId: fid(), alert: signal(null), busy: signal(false) });
    }

    protected async disable(st: DisableState, password: string): Promise<void> {
        st.busy.set(true);
        try {
            await this.api.post('/api/auth/mfa/disable', { password });
            this.session.me.update((me) => (me ? { ...me, user: { ...me.user, mfaEnabled: false } } : me));
            this.toasts.show('Two-factor authentication turned off.', 'ok');
            if (this.disableState() === st) this.disableState.set(null);
            if (this.session.me()?.privileged) location.reload();
        } catch (e) {
            st.alert.set((e as Error).message);
        } finally {
            st.busy.set(false);
        }
    }

    protected copyCodes(text: string): void {
        navigator.clipboard?.writeText(text).then(() => this.toasts.show('Copied.', 'ok'), () => {});
    }

    protected savedCodes(): void {
        this.recovery.set(null);
        this.toasts.show('Two-factor authentication is on.', 'ok');
        if (location.search.includes('mfa=required')) location.assign('/admin/overview');
    }

    // ─── Sessions ───
    private async loadSessions(): Promise<void> {
        const t = ++this.token;
        this.sessions.set(null);
        this.sessionsError.set(null);
        try {
            const data = await this.api.get<{ sessions: AuthSession[] }>('/api/auth/sessions');
            if (!this.alive || t !== this.token) return;
            this.sessions.set(data.sessions);
        } catch (e) {
            if (!this.alive || t !== this.token) return;
            this.sessionsError.set(e);
        }
    }

    protected async signOut(s: AuthSession, e: Event): Promise<void> {
        e.stopPropagation();
        if (!(await this.dialogs.confirm({ title: 'Sign out this device?', message: 'It will need to sign in again.', confirmLabel: 'Sign out' }))) return;
        try {
            await this.api.delete(`/api/auth/sessions/${s.id}`);
            this.toasts.show('Session ended.', 'ok');
            void this.loadSessions();
        } catch (err) {
            this.toasts.show((err as Error).message, 'error');
        }
    }
}
