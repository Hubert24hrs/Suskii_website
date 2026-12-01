import { afterNextRender, Component, effect, ElementRef, inject, Injector, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Api, ApiError } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { Session } from '../core/session.service';
import { UI, type BannerKind } from '../ui/ui';

/** Sign-in, two-factor, password recovery and first-administrator setup screens (legacy admin/views/auth.js). */

type AuthMode = 'login' | 'forgot' | 'reset' | 'setup';
type View = 'loading' | 'notConfigured' | 'needsSetup' | 'login' | 'forgot' | 'reset' | 'setup' | 'mfa';
interface Alert { kind: BannerKind; text: string }

const BRAND = '<div class="adm-auth__brand"><img src="/assets/brand/suskii-logo-sm.webp" alt="" width="99" height="112"><div><strong>SUSKII</strong><span>Central administration</span></div></div>';
const ALERT = '<div class="adm-auth__alert" aria-live="assertive" #alertHost>@for (a of alerts(); track $index) {<adm-banner [kind]="a.kind">{{ a.text }}</adm-banner>}</div>';
const SUBMIT_OPEN = '<button class="btn btn--dark adm-auth__submit" type="submit" [disabled]="busy()">';
const PW_HELP = 'At least 12 characters, using three of: lowercase, uppercase, numbers, symbols.';
const TOTP_HELP = 'The 6-digit code from your authenticator app.';
const RECOVERY_HELP = 'One of the recovery codes you saved when you turned on two-factor authentication. Each code works once.';

/** Only allow redirects back into the admin itself. */
function safeNext(raw: string | null): string {
    return raw && /^\/admin\/[a-z0-9\-/?=&%._]*$/i.test(raw) && !raw.startsWith('//') ? raw : '/admin/overview';
}

@Component({
    selector: 'adm-auth-page',
    host: { class: 'adm-page' },
    imports: [UI],
    template: `
    <div class="adm-auth">
        @switch (view()) {
            @case ('notConfigured') {
                <div class="adm-auth__card">${BRAND}
                    <h1>The admin is not set up yet</h1>
                    <adm-banner kind="warn">{{ notConfiguredMessage() }}</adm-banner>
                    <p>Connect a PostgreSQL database (DATABASE_URL) and redeploy. See docs/DEPLOYMENT.md.</p>
                </div>
            }
            @case ('needsSetup') {
                <div class="adm-auth__card">${BRAND}
                    <h1>Create the first administrator</h1>
                    <p class="adm-lead">No administrator exists yet.</p>
                    @if (bootstrapEnabled()) {
                        <a class="btn btn--dark" href="/admin/setup">Continue to setup</a>
                    } @else {
                        <p>Run \`npm run admin:create\` on a trusted machine with the production DATABASE_URL, or set ADMIN_BOOTSTRAP_TOKEN to enable one-time browser setup.</p>
                    }
                </div>
            }
            @case ('login') {
                <div class="adm-auth__card">${BRAND}
                    <h1>Sign in</h1>
                    ${ALERT}
                    <form class="adm-form" (submit)="login($event, email, password)">
                        <div class="adm-field"><label for="adm-auth-email">Email</label><input #email id="adm-auth-email" class="adm-input" type="email" name="email" autocomplete="username" required maxlength="254" autofocus></div>
                        <div class="adm-field"><label for="adm-auth-password">Password</label><input #password id="adm-auth-password" class="adm-input" type="password" name="password" autocomplete="current-password" required maxlength="256"></div>
                        ${SUBMIT_OPEN}Sign in</button>
                        <a class="adm-auth__link" href="/admin/forgot">Forgot your password?</a>
                    </form>
                </div>
            }
            @case ('forgot') {
                <div class="adm-auth__card">${BRAND}
                    <h1>Reset your password</h1>
                    <p class="adm-lead">We will send a reset link that is valid for 30 minutes.</p>
                    ${ALERT}
                    <form class="adm-form" (submit)="forgot($event, email)">
                        <div class="adm-field"><label for="adm-auth-email">Email</label><input #email id="adm-auth-email" class="adm-input" type="email" autocomplete="username" required maxlength="254" autofocus></div>
                        ${SUBMIT_OPEN}Send reset link</button>
                        <a class="adm-auth__link" href="/admin/login">Back to sign in</a>
                    </form>
                </div>
            }
            @case ('reset') {
                <div class="adm-auth__card">${BRAND}
                    <h1>Choose a new password</h1>
                    ${ALERT}
                    @if (resetToken()) {
                        <form class="adm-form" (submit)="reset($event, pw, pw2)">
                            <div class="adm-field"><label for="adm-auth-pw">New password</label><input #pw id="adm-auth-pw" class="adm-input" type="password" autocomplete="new-password" required minlength="12" maxlength="256" autofocus><small>${PW_HELP}</small></div>
                            <div class="adm-field"><label for="adm-auth-pw2">Confirm new password</label><input #pw2 id="adm-auth-pw2" class="adm-input" type="password" autocomplete="new-password" required minlength="12" maxlength="256"></div>
                            ${SUBMIT_OPEN}Set password</button>
                        </form>
                    } @else {
                        <adm-banner kind="error">This reset link is incomplete. Request a new one.</adm-banner>
                    }
                </div>
            }
            @case ('setup') {
                <div class="adm-auth__card">${BRAND}
                    <h1>Create the first administrator</h1>
                    ${ALERT}
                    <form class="adm-form" (submit)="setup($event, token, name, email, pw)">
                        <div class="adm-field"><label for="adm-auth-token">Setup token</label><input #token id="adm-auth-token" class="adm-input" type="password" autocomplete="off" required><small>The ADMIN_BOOTSTRAP_TOKEN configured on the server. It only works while no administrator exists.</small></div>
                        <div class="adm-field"><label for="adm-auth-name">Your name</label><input #name id="adm-auth-name" class="adm-input" type="text" autocomplete="name" required maxlength="120"></div>
                        <div class="adm-field"><label for="adm-auth-email">Email</label><input #email id="adm-auth-email" class="adm-input" type="email" autocomplete="username" required maxlength="254"></div>
                        <div class="adm-field"><label for="adm-auth-pw">Password</label><input #pw id="adm-auth-pw" class="adm-input" type="password" autocomplete="new-password" required minlength="12"><small>${PW_HELP}</small></div>
                        ${SUBMIT_OPEN}Create Super Admin</button>
                    </form>
                </div>
            }
            @case ('mfa') {
                <div class="adm-auth__card">${BRAND}
                    <h1>Two-factor authentication</h1>
                    ${ALERT}
                    <form class="adm-form" (submit)="verifyMfa($event, code)">
                        <div class="adm-field"><label for="adm-auth-code">{{ useRecovery() ? 'Recovery code' : 'Authentication code' }}</label><input #code id="adm-auth-code" class="adm-input" [attr.inputmode]="useRecovery() ? 'text' : 'numeric'" autocomplete="one-time-code" [attr.pattern]="useRecovery() ? null : '[0-9 ]*'" [attr.maxlength]="useRecovery() ? 20 : 8" required autofocus><small>{{ useRecovery() ? '${RECOVERY_HELP}' : '${TOTP_HELP}' }}</small></div>
                        ${SUBMIT_OPEN}Verify</button>
                        <button class="adm-auth__link adm-linkbtn" type="button" (click)="toggleRecovery()">{{ useRecovery() ? 'Use an authenticator code instead' : 'Use a recovery code instead' }}</button>
                        <a class="adm-auth__link" href="/admin/login" (click)="startAgain($event)">Start again</a>
                    </form>
                </div>
            }
        }
    </div>`,
})
export class AuthPage {
    private readonly api = inject(Api);
    private readonly session = inject(Session);
    private readonly ctx = inject(AdminContext);
    private readonly router = inject(Router);
    private readonly injector = inject(Injector);
    private readonly mode = inject(ActivatedRoute).snapshot.data['mode'] as AuthMode;

    protected readonly view = signal<View>('loading');
    protected readonly alerts = signal<Alert[]>([]);
    protected readonly busy = signal(false);
    protected readonly notConfiguredMessage = signal('');
    protected readonly bootstrapEnabled = signal(false);
    protected readonly resetToken = signal('');
    protected readonly useRecovery = signal(false);

    private readonly alertHost = viewChild<ElementRef<HTMLElement>>('alertHost');
    private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('code');

    /** The "next" target and MFA challenge of the current sign-in. */
    private next: string | null = null;
    private challenge = '';
    /** Incremented on every (re)render so late responses of an earlier render are ignored. */
    private generation = 0;

    constructor() {
        // The legacy admin re-rendered the screen on every navigation, including query-only changes.
        effect(() => {
            const q = this.ctx.query();
            untracked(() => void this.init(q));
        });
    }

    private async init(q: URLSearchParams): Promise<void> {
        const gen = ++this.generation;
        this.alerts.set([]);
        this.busy.set(false);
        this.useRecovery.set(false);
        this.view.set('loading');

        if (this.mode === 'login') {
            let setup: { needsSetup?: boolean; bootstrapEnabled?: boolean } | null = null;
            try { setup = await this.api.get('/api/setup/status'); } catch (e) {
                if (gen !== this.generation) return;
                if (e instanceof ApiError && e.status === 503) {
                    this.notConfiguredMessage.set(e.message);
                    this.view.set('notConfigured');
                    return;
                }
            }
            if (gen !== this.generation) return;
            if (setup?.needsSetup) {
                this.bootstrapEnabled.set(!!setup.bootstrapEnabled);
                this.view.set('needsSetup');
                return;
            }
            this.next = q.get('next');
            const alerts: Alert[] = [];
            if (q.get('signedOut')) alerts.push({ kind: 'ok', text: 'You have been signed out.' });
            if (q.get('reset')) alerts.push({ kind: 'ok', text: 'Your password was changed. Sign in with the new password.' });
            this.alerts.set(alerts);
            this.view.set('login');
            return;
        }

        if (this.mode === 'forgot') { this.view.set('forgot'); return; }

        if (this.mode === 'reset') {
            this.resetToken.set(q.get('token') ?? '');
            this.view.set('reset');
            // Remove the token from the address bar and history as soon as it has been read.
            afterNextRender(() => history.replaceState(history.state, '', '/admin/reset'), { injector: this.injector });
            return;
        }

        if (this.mode === 'setup') this.view.set('setup');
    }

    /** Legacy wire(): disables the submit button while the handler runs and shows its error in the alert region. */
    private async wire(e: Event, handler: () => Promise<void>): Promise<void> {
        e.preventDefault();
        if (this.busy()) return;
        this.busy.set(true);
        this.alerts.set([]);
        try {
            await handler();
        } catch (err) {
            this.alerts.set([{ kind: 'error', text: err instanceof ApiError ? err.message : 'Something went wrong. Please try again.' }]);
            afterNextRender(() => (this.alertHost()?.nativeElement.querySelector('[role=alert]') as HTMLElement | null)?.focus?.(), { injector: this.injector });
        } finally {
            this.busy.set(false);
        }
    }

    private async onSignedIn(next: string): Promise<void> {
        await this.session.load();
        this.ctx.navigate(next || '/admin/overview', { replace: true });
    }

    private showMfa(challenge: string, next: string | null): void {
        this.generation++;
        this.challenge = challenge;
        this.next = next;
        this.useRecovery.set(false);
        this.alerts.set([]);
        this.view.set('mfa');
        afterNextRender(() => this.codeInput()?.nativeElement.focus(), { injector: this.injector });
    }

    protected login(e: Event, email: HTMLInputElement, password: HTMLInputElement): void {
        void this.wire(e, async () => {
            const res = await this.api.post<{ mfaRequired?: boolean; challenge?: string }>('/api/auth/login', { email: email.value, password: password.value });
            password.value = '';
            if (res.mfaRequired) return this.showMfa(res.challenge ?? '', this.next);
            await this.onSignedIn(safeNext(this.next));
        });
    }

    protected forgot(e: Event, email: HTMLInputElement): void {
        void this.wire(e, async () => {
            const res = await this.api.post<{ message: string }>('/api/auth/password/forgot', { email: email.value });
            this.alerts.set([{ kind: 'ok', text: res.message }]);
        });
    }

    protected reset(e: Event, pw: HTMLInputElement, pw2: HTMLInputElement): void {
        void this.wire(e, async () => {
            if (pw.value !== pw2.value) throw new ApiError(400, 'mismatch', 'The two passwords do not match.');
            await this.api.post('/api/auth/password/reset', { token: this.resetToken(), password: pw.value });
            location.assign('/admin/login?reset=1');
        });
    }

    protected setup(e: Event, token: HTMLInputElement, name: HTMLInputElement, email: HTMLInputElement, pw: HTMLInputElement): void {
        void this.wire(e, async () => {
            await this.api.post('/api/setup', { token: token.value, name: name.value, email: email.value, password: pw.value });
            const res = await this.api.post<{ mfaRequired?: boolean; challenge?: string }>('/api/auth/login', { email: email.value, password: pw.value });
            if (res.mfaRequired) return this.showMfa(res.challenge ?? '', null);
            await this.onSignedIn('/admin/account?mfa=recommended');
        });
    }

    protected verifyMfa(e: Event, code: HTMLInputElement): void {
        void this.wire(e, async () => {
            const body = this.useRecovery()
                ? { challenge: this.challenge, recoveryCode: code.value }
                : { challenge: this.challenge, code: code.value.replace(/\s/g, '') };
            await this.api.post('/api/auth/mfa', body);
            await this.onSignedIn(safeNext(this.next));
        });
    }

    protected toggleRecovery(): void {
        this.useRecovery.update((v) => !v);
        const input = this.codeInput()?.nativeElement;
        if (input) input.value = '';
        afterNextRender(() => this.codeInput()?.nativeElement.focus(), { injector: this.injector });
    }

    /** "Start again" goes back to the sign-in form, also when the address is already /admin/login. */
    protected startAgain(e: MouseEvent): void {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        if (this.router.url === '/login') void this.init(this.ctx.query());
        else this.ctx.navigate('/admin/login');
    }
}
