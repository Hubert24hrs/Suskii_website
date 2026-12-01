/** Organisation and security settings, plus a read-only view of how this deployment is configured. */
import { Component, DestroyRef, effect, inject, signal, untracked, type WritableSignal } from '@angular/core';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { Toasts } from '../core/feedback.service';
import { dateTime } from '../core/format';
import { UI } from '../ui/ui';

interface SettingsData {
    settings: {
        general: { organisationName: string; supportEmail: string; reportingTimezone: string };
        security: { idleMinutes: number; requireMfaForPrivileged: boolean };
    };
    lastRebuild: { at: string; reason?: string | null } | null;
    environment: { appEnv: string; siteOrigin: string; database: boolean; storage: boolean; email: boolean; deployHook: boolean };
}

const ZONES = ['UTC', 'Africa/Kigali', 'Africa/Lagos'];

@Component({
    selector: 'adm-settings-page',
    host: { class: 'adm-page' },
    imports: [UI],
    template: `
<adm-page-head title="Settings" subtitle="Organisation details, security policy and deployment status." />
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" />
    } @else if (data(); as d) {
        @let general = d.settings.general;
        @let security = d.settings.security;
        @let env = d.environment;
        <div class="adm-grid adm-grid--2">
            <section class="adm-card">
                <div class="adm-card__head"><h2>Organisation</h2></div>
                <div class="adm-form">
                    <div class="adm-field">
                        <label for="set-org">Organisation name</label>
                        <input #org id="set-org" class="adm-input" maxlength="80" [value]="general.organisationName" [disabled]="!manage()">
                    </div>
                    <div class="adm-field">
                        <label for="set-support">Support email</label>
                        <input #support id="set-support" class="adm-input" type="email" maxlength="254" [value]="general.supportEmail" [disabled]="!manage()">
                    </div>
                    <div class="adm-field">
                        <label for="set-tz">Reporting time zone</label>
                        <select #tz id="set-tz" class="adm-select" [disabled]="!manage()">
                            @for (z of zones; track z) {<option [value]="z" [selected]="z === general.reportingTimezone">{{ z }}</option>}
                        </select>
                        <small>Dashboards currently report in UTC; this records the preferred zone for exports and future reports.</small>
                    </div>
                    <div class="adm-actions">
                        <button class="btn btn--dark btn--sm" type="button" [disabled]="savingGeneral() || !manage()"
                            (click)="save('general', { organisationName: org.value, supportEmail: support.value, reportingTimezone: tz.value }, savingGeneral)">Save</button>
                    </div>
                </div>
            </section>
            <section class="adm-card">
                <div class="adm-card__head"><h2>Security policy</h2></div>
                <div class="adm-form">
                    <div class="adm-field">
                        <label for="set-idle">Sign out after inactivity (minutes)</label>
                        <input #idle id="set-idle" class="adm-input" type="number" min="5" max="480" [value]="security.idleMinutes" [disabled]="!manage()">
                        <small>Sessions also end 12 hours after sign-in regardless of activity.</small>
                    </div>
                    <label class="adm-check"><input #mfa type="checkbox" [checked]="security.requireMfaForPrivileged" [disabled]="!manage()">Require two-factor authentication for privileged roles</label>
                    <small class="adm-kpi__hint">When on, administrators with privileged roles must set up two-factor authentication before they can use the admin.</small>
                    <div class="adm-actions">
                        <button class="btn btn--dark btn--sm" type="button" [disabled]="savingSecurity() || !manage()"
                            (click)="save('security', { idleMinutes: Number(idle.value), requireMfaForPrivileged: mfa.checked }, savingSecurity)">Save</button>
                    </div>
                </div>
            </section>
        </div>
        <section class="adm-card adm-section-gap">
            <div class="adm-card__head"><h2>Deployment</h2><p>Read-only. These are set as server environment variables (see docs/DEPLOYMENT.md).</p></div>
            <dl class="adm-kv">
                <dt>Environment</dt><dd>{{ env.appEnv }}</dd>
                <dt>Public site address</dt><dd>{{ env.siteOrigin }}</dd>
                <dt>Database</dt><dd><span class="adm-state adm-state--{{ env.database ? 'connected' : 'not_configured' }}">{{ env.database ? 'Configured' : 'Not configured' }}</span></dd>
                <dt>File storage (media, CVs)</dt><dd><span class="adm-state adm-state--{{ env.storage ? 'connected' : 'not_configured' }}">{{ env.storage ? 'Configured' : 'Not configured' }}</span></dd>
                <dt>Outgoing email</dt><dd><span class="adm-state adm-state--{{ env.email ? 'connected' : 'not_configured' }}">{{ env.email ? 'Configured' : 'Not configured — reset and invite links are shown to Super Admins instead' }}</span></dd>
                <dt>Website rebuild hook</dt><dd><span class="adm-state adm-state--{{ env.deployHook ? 'connected' : 'not_configured' }}">{{ env.deployHook ? 'Configured' : 'Not configured — published content goes live on the next deployment' }}</span></dd>
                <dt>Last website rebuild</dt><dd>{{ d.lastRebuild ? dateTime(d.lastRebuild.at) + ' · ' + (d.lastRebuild.reason ?? '') : 'Never' }}</dd>
            </dl>
            @if (!env.storage && env.appEnv === 'production') {
                <adm-banner kind="warn">Uploads and CV submissions are disabled until BLOB_READ_WRITE_TOKEN is configured.</adm-banner>
            }
        </section>
    } @else {
        <adm-skeleton cls="adm-skel--chart" />
    }
</div>`,
})
export class SettingsPage {
    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    private readonly ctx = inject(AdminContext);
    protected readonly zones = ZONES;
    protected readonly dateTime = dateTime;
    protected readonly Number = Number;

    protected readonly data = signal<SettingsData | null>(null);
    protected readonly error = signal<unknown>(null);
    protected readonly manage = signal(false);
    protected readonly savingGeneral = signal(false);
    protected readonly savingSecurity = signal(false);
    private seq = 0;
    private alive = true;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.alive = false));
        // Legacy re-rendered the view on every navigate(), including to the URL already shown: the skeleton
        // returns and the forms are rebuilt from the saved values (unsaved edits are discarded).
        effect(() => {
            this.ctx.query();
            untracked(() => {
                this.data.set(null);
                this.error.set(null);
                void this.load();
            });
        });
    }

    private async load(): Promise<void> {
        const seq = ++this.seq;
        try {
            const data = await this.api.get<SettingsData>('/api/admin/settings');
            if (!this.alive || seq !== this.seq) return;
            this.manage.set(this.ctx.can('settings.manage'));
            this.data.set(data);
        } catch (e) { if (this.alive && seq === this.seq) this.error.set(e); }
    }

    protected async save(key: 'general' | 'security', value: Record<string, unknown>, busy: WritableSignal<boolean>): Promise<void> {
        busy.set(true);
        try {
            await this.api.put(`/api/admin/settings/${key}`, value);
            this.toasts.show('Settings saved.', 'ok');
        } catch (e) { this.toasts.show((e as Error).message, 'error'); } finally { busy.set(false); }
    }
}
