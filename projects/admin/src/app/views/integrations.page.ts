/**
 * Integrations: connect each platform independently. Credentials are write-only — the browser only ever
 * sees whether a value is set and where it comes from. A platform shows "Connected" only after a real
 * health check succeeds against its API.
 */
import { Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../core/api.service';
import { AdminContext } from '../core/context.service';
import { Dialogs, Toasts } from '../core/feedback.service';
import { ago, dateTime, label, PLATFORM_LABEL } from '../core/format';
import { UI } from '../ui/ui';

const PLATFORMS = ['marketplace', 'errands', 'travel_tour'];
const SOURCE: Record<string, string> = { environment: 'Server environment variable', admin: 'Saved in the admin (encrypted)', none: 'Not set' };
const TABS: [string, string][] = [['status', 'Status'], ['config', 'Configuration'], ['secrets', 'Credentials'], ['webhooks', 'Webhooks'], ['history', 'Sync & event history']];
const EVENT_RESOURCE: Record<string, string> = { user: 'users', order: 'orders', request: 'requests', booking: 'bookings', payment: 'payments', refund: 'refunds', dispute: 'disputes', commission: 'commissions' };

interface SecretState { set: boolean; source: string; hint: string | null }
interface Integration {
    platform: string; name: string; mode: string; state: string; reason: string; enabled: boolean; capabilities: string[];
    apiUrl: string; apiUrlSource: string; authType: string; authHeader: string;
    credential: SecretState; webhookSecret: SecretState;
    overrides?: { endpoints?: Record<string, string>; healthPath?: string; pagination?: { style?: string } };
    timeoutMs: number; syncIntervalMinutes: number;
    lastHealthAt: string | null; lastHealthOk: boolean | null; lastHealthMessage: string | null;
    lastSyncAt: string | null; lastSyncOkAt: string | null;
}
interface Contract { name: string; endpoints: Record<string, string>; pagination: { style: string }; healthPath: string }
interface IntegrationsData {
    integrations: Integration[];
    contracts: Record<string, Contract>;
    webhook: { urlTemplate: string; events: string[]; toleranceSeconds: number };
    demoAllowed: boolean;
}
interface History {
    jobs: { id: string; started_at: string | null; resource: string; trigger: string | null; status: string; records_fetched: number | null; records_upserted: number | null; error: string | null }[];
    deliveries: { id: string; received_at: string; event_type: string | null; event_id: string | null; signature_valid: boolean; outcome: string; http_status: number | null; reason: string | null }[];
    events: { id: string; received_at: string; event_type: string | null; status: string; attempts: number | null; processed_at: string | null; error: string | null }[];
    logs: { id: string; at: string; level: string; message: string }[];
}
interface ConfigModel {
    mode: string; enabled: boolean; apiUrl: string; authType: string; authHeader: string;
    timeout: number | null; interval: number | null; endpoints: Record<string, string>; health: string; pagStyle: string;
}

@Component({
    selector: 'adm-integrations-page',
    host: { class: 'adm-page' },
    imports: [UI, FormsModule],
    template: `
<adm-page-head title="Integrations" subtitle="Connect SUSKII Marketplace, Errands and Travel & Tours to the central admin. Each platform keeps its own database." />
<div>
    @if (error(); as e) {
        <adm-error-state [error]="e" />
    } @else if (data(); as d) {
        <div class="adm-grid adm-grid--3">
            @for (it of d.integrations; track it.platform) {
                <button type="button" class="adm-card adm-plat" style="text-align: left" [style.outline]="it.platform === selected() ? '2px solid var(--ink)' : null"
                    [attr.aria-pressed]="String(it.platform === selected())" (click)="ctx.setQuery({ platform: it.platform })">
                    <div class="adm-plat__head"><strong>{{ it.name }}</strong></div>
                    <div><adm-state-badge [state]="it.state" /></div>
                    <dl class="adm-plat__meta">
                        <dt>Mode</dt><dd>{{ label(it.mode) }}</dd>
                        <dt>Status</dt><dd>{{ it.reason }}</dd>
                        <dt>Last sync</dt><dd>{{ it.lastSyncOkAt ? ago(it.lastSyncOkAt) : 'Never' }}</dd>
                    </dl>
                </button>
            }
        </div>
        @if (!selected()) {
            <div class="adm-card adm-section-gap">
                <p>Choose a platform above to configure it.</p>
                <p class="adm-kpi__hint">The endpoints listed for each platform are proposed contracts. Confirm them with each platform team before switching to live.</p>
            </div>
        } @else if (current(); as i) {
            <div class="adm-section-gap">
                <div class="adm-tabs" role="tablist">
                    @for (t of tabs; track t[0]) {
                        <button type="button" role="tab" [attr.aria-selected]="String(t[0] === tab())" (click)="ctx.setQuery({ tab: t[0] === 'status' ? null : t[0] })">{{ t[1] }}</button>
                    }
                </div>
                <div class="adm-card" role="tabpanel">
                    @switch (tab()) {
                        @case ('status') {
                            <div class="adm-card__head"><div><h2>{{ i.name }}</h2><p>{{ i.reason }}</p></div><adm-state-badge [state]="i.state" /></div>
                            @if (i.mode === 'demo') {
                                <div class="adm-banner adm-banner--demo"><span class="adm-demo-chip">DEMO MODE</span><div>This platform shows synthetic data so the admin can be evaluated. It is labelled everywhere and never mixed with live figures.</div></div>
                            }
                            @if (i.mode === 'not_configured') {
                                <adm-banner kind="info">Not configured. Add the API base URL and credentials under Configuration and Credentials, then switch the mode to Live.</adm-banner>
                            }
                            <dl class="adm-kv">
                                <dt>Mode</dt><dd>{{ label(i.mode) }}</dd>
                                <dt>Enabled</dt><dd>{{ i.enabled ? 'Yes' : 'No' }}</dd>
                                <dt>API base URL</dt><dd>{{ i.apiUrl || 'Not set' }}@if (i.apiUrl) {<small class="adm-kpi__hint"> · {{ source(i.apiUrlSource) }}</small>}</dd>
                                <dt>Authentication</dt><dd>{{ label(i.authType) }}{{ i.authType === 'api_key_header' ? ' (' + i.authHeader + ')' : '' }}</dd>
                                <dt>API credential</dt><dd>{{ i.credential.set ? source(i.credential.source) + ' · ' + i.credential.hint : 'Not set' }}</dd>
                                <dt>Webhook secret</dt><dd>{{ i.webhookSecret.set ? source(i.webhookSecret.source) + ' · ' + i.webhookSecret.hint : 'Not set' }}</dd>
                                <dt>Last health check</dt><dd>{{ healthText(i) }}</dd>
                                <dt>Last sync attempt</dt><dd>{{ dateTime(i.lastSyncAt) }}</dd>
                                <dt>Last successful sync</dt><dd>{{ dateTime(i.lastSyncOkAt) }}</dd>
                                <dt>Sync interval</dt><dd>{{ i.syncIntervalMinutes }} minutes (runs on the scheduled job)</dd>
                                <dt>Provides</dt><dd><div class="adm-tags">@for (c of i.capabilities; track c) {<span class="adm-tag">{{ label(c) }}</span>}</div></dd>
                            </dl>
                            <div class="adm-actions adm-section-gap">
                                <button class="btn btn--dark btn--sm" type="button" [disabled]="testing() || !manage() || i.mode === 'not_configured'" (click)="test(i)">Test connection</button>
                                <button class="btn btn--ghost btn--sm" type="button" [disabled]="syncing() || !ctx.can('integrations.sync') || i.mode !== 'live'" (click)="sync(i)"><svg admIcon="refresh" cls="icon icon--sm"></svg>Synchronise now</button>
                                @if (!manage()) {<small class="adm-kpi__hint">You can view integrations but not change them.</small>}
                            </div>
                            <div>@if (statusError(); as m) {<adm-banner kind="error">{{ m }}</adm-banner>}</div>
                        }
                        @case ('config') {
                            @let c = contract(d, i);
                            @let m = cfg();
                            @if (m) {
                                <div class="adm-form">
                                    <div>@if (formError(); as fe) {<adm-banner kind="error">{{ fe }}</adm-banner>}</div>
                                    <div class="adm-field">
                                        <label for="int-mode">Mode</label>
                                        <select id="int-mode" class="adm-select" [(ngModel)]="m.mode" [disabled]="!manage()">
                                            <option value="not_configured">Not configured</option>
                                            <option value="live">Live (real platform API)</option>
                                            @if (d.demoAllowed || i.mode === 'demo') {<option value="demo">Demo (synthetic data, clearly labelled)</option>}
                                        </select>
                                        <small>{{ d.demoAllowed ? 'Live connects to the real platform API. Demo is for evaluation only.' : 'Demo mode is disabled on this production deployment.' }}</small>
                                    </div>
                                    <label class="adm-check"><input type="checkbox" [(ngModel)]="m.enabled" [disabled]="!manage()">Integration enabled</label>
                                    <div class="adm-field">
                                        <label for="int-url">API base URL</label>
                                        <input id="int-url" class="adm-input" type="url" placeholder="https://api.example.com/v1" [(ngModel)]="m.apiUrl" [disabled]="!manage() || envUrl(i)">
                                        <small>{{ envUrl(i) ? 'Set by the server environment variable (' + i.apiUrl + '); change it there.' : 'Must use https://. The server environment variable takes precedence if set.' }}</small>
                                    </div>
                                    <div class="adm-grid adm-grid--2">
                                        <div class="adm-field">
                                            <label for="int-auth">Authentication</label>
                                            <select id="int-auth" class="adm-select" [(ngModel)]="m.authType" [disabled]="!manage()">
                                                @for (o of authTypes; track o[0]) {<option [value]="o[0]">{{ o[1] }}</option>}
                                            </select>
                                        </div>
                                        <div class="adm-field">
                                            <label for="int-header">API key header name</label>
                                            <input id="int-header" class="adm-input" maxlength="60" [(ngModel)]="m.authHeader" [disabled]="!manage()">
                                            <small>Only used with “API key header”.</small>
                                        </div>
                                    </div>
                                    <div class="adm-grid adm-grid--2">
                                        <div class="adm-field">
                                            <label for="int-timeout">Request timeout (ms)</label>
                                            <input id="int-timeout" class="adm-input" type="number" min="2000" max="30000" step="500" [(ngModel)]="m.timeout" [disabled]="!manage()">
                                        </div>
                                        <div class="adm-field">
                                            <label for="int-interval">Sync interval (minutes)</label>
                                            <input id="int-interval" class="adm-input" type="number" min="15" max="1440" [(ngModel)]="m.interval" [disabled]="!manage()">
                                        </div>
                                    </div>
                                    <details>
                                        <summary style="cursor: pointer; font-weight: 700">Advanced: endpoint paths</summary>
                                        <div class="adm-form" style="margin-top: 12px">
                                            <adm-banner kind="info">These are the proposed contract paths. Leave a field empty to use the default shown. Paths are relative to the base URL.</adm-banner>
                                            <div class="adm-field">
                                                <label for="int-health">Health check path</label>
                                                <input id="int-health" class="adm-input" [placeholder]="c.healthPath" [(ngModel)]="m.health" [disabled]="!manage()">
                                            </div>
                                            <div class="adm-field">
                                                <label for="int-pagination">Pagination</label>
                                                <select id="int-pagination" class="adm-select" [(ngModel)]="m.pagStyle" [disabled]="!manage()">
                                                    <option value="">Default ({{ c.pagination.style }})</option>
                                                    <option value="cursor">Cursor</option>
                                                    <option value="page">Page number</option>
                                                </select>
                                            </div>
                                            <div class="adm-grid adm-grid--2">
                                                @for (ep of endpointList(c); track ep[0]) {
                                                    <div class="adm-field">
                                                        <label [attr.for]="'int-ep-' + ep[0]">{{ label(ep[0]) }} endpoint</label>
                                                        <input [id]="'int-ep-' + ep[0]" class="adm-input" [placeholder]="ep[1]" [attr.aria-label]="label(ep[0]) + ' endpoint'" [(ngModel)]="m.endpoints[ep[0]]" [disabled]="!manage()">
                                                    </div>
                                                }
                                            </div>
                                        </div>
                                    </details>
                                    <div class="adm-actions"><button class="btn btn--dark btn--sm" type="button" [disabled]="saving() || !manage()" (click)="saveConfig(i, m)">Save configuration</button></div>
                                </div>
                            }
                        }
                        @case ('secrets') {
                            @let credLocked = !manage() || i.credential.source === 'environment';
                            @let hookLocked = !manage() || i.webhookSecret.source === 'environment';
                            <div class="adm-form">
                                <adm-banner kind="info">Secrets are encrypted on the server and never sent back to the browser. For production, prefer server environment variables (see docs/INTEGRATIONS.md); they take precedence over values saved here.</adm-banner>
                                <div>@if (formError(); as fe) {<adm-banner kind="error">{{ fe }}</adm-banner>}</div>
                                <h3 style="font-size: 1rem">API credential</h3>
                                <p class="adm-kpi__hint">Current: {{ i.credential.set ? source(i.credential.source) + ' (' + i.credential.hint + ')' : 'not set' }}. For Basic auth use “username:password”.</p>
                                <div class="adm-field">
                                    <label for="int-cred">New credential</label>
                                    <input id="int-cred" class="adm-input" type="password" autocomplete="new-password"
                                        [placeholder]="i.credential.set ? 'Enter a new value to replace the current one' : 'Paste the API token or key'"
                                        [disabled]="credLocked" [value]="cred()" (input)="cred.set(inputValue($event))">
                                </div>
                                <div class="adm-actions">
                                    <button class="btn btn--dark btn--sm" type="button" [disabled]="credLocked" (click)="saveCredential(i)">Save credential</button>
                                    @if (i.credential.source === 'admin') {
                                        <button class="btn btn--ghost btn--sm" type="button" [disabled]="!manage()" (click)="removeCredential(i)">Remove</button>
                                    }
                                </div>
                                <h3 style="font-size: 1rem; margin-top: 8px">Webhook signing secret</h3>
                                <p class="adm-kpi__hint">Current: {{ i.webhookSecret.set ? source(i.webhookSecret.source) + ' (' + i.webhookSecret.hint + ')' : 'not set — webhooks from this platform are rejected' }}.</p>
                                <div class="adm-field">
                                    <label for="int-hook">New webhook secret</label>
                                    <input id="int-hook" class="adm-input" [type]="hookType()" autocomplete="new-password" placeholder="At least 24 characters"
                                        [disabled]="hookLocked" [value]="hook()" (input)="hook.set(inputValue($event))">
                                </div>
                                <div class="adm-actions">
                                    <button class="btn btn--ghost btn--sm" type="button" [disabled]="hookLocked" (click)="generateSecret()">Generate secret</button>
                                    <button class="btn btn--dark btn--sm" type="button" [disabled]="hookLocked" (click)="saveWebhookSecret(i)">Save webhook secret</button>
                                    @if (i.webhookSecret.source === 'admin') {
                                        <button class="btn btn--ghost btn--sm" type="button" [disabled]="!manage()" (click)="removeWebhookSecret(i)">Remove</button>
                                    }
                                </div>
                            </div>
                        }
                        @case ('webhooks') {
                            @let url = webhookUrl(d, i);
                            <div class="adm-form">
                                <p>Give the {{ platformLabel(i.platform) }} team these details so their platform can push changes in real time. Until webhooks are live, data arrives through scheduled synchronisation.</p>
                                <div class="adm-field">
                                    <label for="int-webhook-url">Endpoint</label>
                                    <input id="int-webhook-url" class="adm-input" readonly [value]="url" (focus)="selectAll($event)">
                                </div>
                                <pre class="adm-code">{{ webhookExample(url) }}</pre>
                                <ul style="padding-left: 18px; display: grid; gap: 4px; font-size: .875rem">
                                    <li>Requests older or newer than {{ d.webhook.toleranceSeconds / 60 }} minutes are rejected (replay protection).</li>
                                    <li>Each event id is processed once; repeats are acknowledged with 200 but ignored.</li>
                                    <li>Several signatures may be sent comma-separated during secret rotation.</li>
                                    <li>Responses: 202 accepted · 200 duplicate (ignored) · 400 malformed or unknown event · 401 bad signature or timestamp · 409 platform not in live mode · 413 body over 512 KB · 422 event not applicable to this platform · 503 secret not configured.</li>
                                </ul>
                                <div>
                                    <div class="adm-kpi__label" style="margin-bottom: 6px">Events accepted from this platform</div>
                                    <div class="adm-tags">@for (e of supportedEvents(d, i); track e) {<span class="adm-tag" style="font-family: ui-monospace, monospace">{{ e }}</span>}</div>
                                </div>
                            </div>
                        }
                        @case ('history') {
                            @if (historyError(); as he) {
                                <adm-error-state [error]="he" />
                            } @else if (history(); as hist) {
                                <div class="adm-section-gap">
                                    <h3 style="font-size: .95rem; margin-bottom: 8px">Synchronisation jobs</h3>
                                    @if (!hist.jobs.length) {
                                        <adm-empty title="Nothing to show" text="Try changing the filters." />
                                    } @else {
                                        <div class="adm-table-wrap"><table class="adm-table">
                                            <thead><tr>
                                                <th scope="col">Started</th><th scope="col">Resource</th><th scope="col">Trigger</th><th scope="col">Status</th>
                                                <th class="num" scope="col">Fetched</th><th class="num" scope="col">Stored</th><th scope="col">Error</th>
                                            </tr></thead>
                                            <tbody>
                                                @for (r of hist.jobs; track r.id) {
                                                    <tr>
                                                        <td>{{ dateTime(r.started_at) }}</td>
                                                        <td>{{ label(r.resource) }}</td>
                                                        <td>{{ r.trigger ?? '—' }}</td>
                                                        <td><adm-pill [status]="r.status" /></td>
                                                        <td class="num">{{ r.records_fetched ?? '—' }}</td>
                                                        <td class="num">{{ r.records_upserted ?? '—' }}</td>
                                                        <td class="muted">{{ r.error ?? '—' }}</td>
                                                    </tr>
                                                }
                                            </tbody>
                                        </table></div>
                                    }
                                </div>
                                <div class="adm-section-gap">
                                    <h3 style="font-size: .95rem; margin-bottom: 8px">Webhook deliveries</h3>
                                    @if (!hist.deliveries.length) {
                                        <adm-empty title="Nothing to show" text="Try changing the filters." />
                                    } @else {
                                        <div class="adm-table-wrap"><table class="adm-table">
                                            <thead><tr>
                                                <th scope="col">Received</th><th scope="col">Event</th><th scope="col">Event id</th><th scope="col">Signature</th>
                                                <th scope="col">Outcome</th><th class="num" scope="col">HTTP</th><th scope="col">Reason</th>
                                            </tr></thead>
                                            <tbody>
                                                @for (r of hist.deliveries; track r.id) {
                                                    <tr>
                                                        <td>{{ dateTime(r.received_at) }}</td>
                                                        <td class="mono">{{ r.event_type ?? '—' }}</td>
                                                        <td class="mono muted">{{ r.event_id ?? '—' }}</td>
                                                        <td>{{ r.signature_valid ? 'Valid' : 'Invalid' }}</td>
                                                        <td><adm-pill [status]="r.outcome" /></td>
                                                        <td class="num">{{ r.http_status ?? '—' }}</td>
                                                        <td class="muted">{{ r.reason ?? '—' }}</td>
                                                    </tr>
                                                }
                                            </tbody>
                                        </table></div>
                                    }
                                </div>
                                <div class="adm-section-gap">
                                    <h3 style="font-size: .95rem; margin-bottom: 8px">Processed events</h3>
                                    @if (!hist.events.length) {
                                        <adm-empty title="Nothing to show" text="Try changing the filters." />
                                    } @else {
                                        <div class="adm-table-wrap"><table class="adm-table">
                                            <thead><tr>
                                                <th scope="col">Received</th><th scope="col">Event</th><th scope="col">Status</th>
                                                <th class="num" scope="col">Attempts</th><th scope="col">Processed</th><th scope="col">Error</th>
                                            </tr></thead>
                                            <tbody>
                                                @for (r of hist.events; track r.id) {
                                                    <tr>
                                                        <td>{{ dateTime(r.received_at) }}</td>
                                                        <td class="mono">{{ r.event_type ?? '—' }}</td>
                                                        <td><adm-pill [status]="r.status" /></td>
                                                        <td class="num">{{ r.attempts ?? '—' }}</td>
                                                        <td>{{ dateTime(r.processed_at) }}</td>
                                                        <td class="muted">{{ r.error ?? '—' }}</td>
                                                    </tr>
                                                }
                                            </tbody>
                                        </table></div>
                                    }
                                </div>
                                <details class="adm-section-gap">
                                    <summary style="cursor: pointer; font-weight: 700">Log ({{ hist.logs.length }})</summary>
                                    <pre class="adm-code" style="max-height: 320px; overflow: auto">{{ logText(hist) }}</pre>
                                </details>
                            } @else {
                                <adm-skeleton cls="adm-skel--row" [count]="6" />
                            }
                        }
                    }
                </div>
            </div>
        }
    } @else {
        <adm-skeleton cls="adm-skel--chart" />
    }
</div>`,
})
export class IntegrationsPage {
    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    private readonly dialogs = inject(Dialogs);
    protected readonly ctx = inject(AdminContext);
    protected readonly tabs = TABS;
    protected readonly authTypes: [string, string][] = [['bearer', 'Bearer token'], ['api_key_header', 'API key header'], ['basic', 'Basic (user:password)'], ['none', 'None']];
    protected readonly label = label;
    protected readonly ago = ago;
    protected readonly dateTime = dateTime;
    protected readonly String = String;

    protected readonly data = signal<IntegrationsData | null>(null);
    protected readonly error = signal<unknown>(null);
    protected readonly selected = signal<string | null>(null);
    protected readonly current = signal<Integration | null>(null);
    protected readonly tab = signal('status');
    protected readonly manage = signal(false);

    // Status tab
    protected readonly testing = signal(false);
    protected readonly syncing = signal(false);
    protected readonly statusError = signal<string | null>(null);
    // Configuration and credentials tabs
    protected readonly cfg = signal<ConfigModel | null>(null);
    protected readonly saving = signal(false);
    protected readonly formError = signal<string | null>(null);
    protected readonly cred = signal('');
    protected readonly hook = signal('');
    protected readonly hookType = signal('password');
    // History tab
    protected readonly history = signal<History | null>(null);
    protected readonly historyError = signal<unknown>(null);

    private seq = 0;
    private alive = true;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.alive = false));
        effect(() => {
            const q = this.ctx.query();
            untracked(() => void this.load(q));
        });
    }

    /** Legacy re-rendered the whole view (and re-fetched) on every query change and after each save. */
    private async load(q: URLSearchParams): Promise<void> {
        const seq = ++this.seq;
        const isCurrent = () => this.alive && seq === this.seq;
        this.data.set(null);
        this.error.set(null);
        this.current.set(null);
        this.statusError.set(null);
        this.formError.set(null);
        this.testing.set(false);
        this.syncing.set(false);
        this.saving.set(false);
        this.cfg.set(null);
        this.cred.set('');
        this.hook.set('');
        this.hookType.set('password');
        this.history.set(null);
        this.historyError.set(null);
        let data: IntegrationsData;
        try { data = await this.api.get<IntegrationsData>('/api/integrations'); } catch (e) { if (isCurrent()) this.error.set(e); return; }
        if (!isCurrent()) return;
        const p = q.get('platform');
        const selected = p && PLATFORMS.includes(p) ? p : null;
        const t = q.get('tab');
        const tab = TABS.some(([k]) => k === t) ? t! : 'status';
        const i = selected ? data.integrations.find((x) => x.platform === selected) ?? null : null;
        this.selected.set(selected);
        this.tab.set(tab);
        this.manage.set(this.ctx.can('integrations.manage'));
        this.current.set(i);
        if (i && tab === 'config') this.cfg.set(this.configModel(i, data.contracts[i.platform]));
        this.data.set(data);
        if (i && tab === 'history') {
            try {
                const hist = await this.api.get<History>(`/api/integrations/${i.platform}/history`);
                if (isCurrent()) this.history.set(hist);
            } catch (e) { if (isCurrent()) this.historyError.set(e); }
        }
    }

    /** After a change the legacy view re-rendered the current URL (fetching fresh data). */
    private replace(): void { void this.load(this.ctx.query()); }

    private configModel(i: Integration, contract: Contract): ConfigModel {
        const envUrl = i.apiUrlSource === 'environment';
        return {
            mode: i.mode, enabled: i.enabled, apiUrl: envUrl ? '' : i.apiUrl, authType: i.authType, authHeader: i.authHeader,
            timeout: i.timeoutMs, interval: i.syncIntervalMinutes,
            endpoints: Object.fromEntries(Object.keys(contract.endpoints).map((res) => [res, i.overrides?.endpoints?.[res] ?? ''])),
            health: i.overrides?.healthPath ?? '', pagStyle: i.overrides?.pagination?.style ?? '',
        };
    }

    // ─── Status ───
    protected async test(i: Integration): Promise<void> {
        this.testing.set(true);
        this.statusError.set(null);
        try {
            const res = await this.api.post<{ result: { ok: boolean; latencyMs: number; message: string } }>(`/api/integrations/${i.platform}/test`);
            this.toasts.show(res.result.ok ? `Connection OK (${res.result.latencyMs} ms)` : `Connection failed: ${res.result.message}`, res.result.ok ? 'ok' : 'error', 7000);
            this.replace();
        } catch (e) { this.statusError.set((e as Error).message); } finally { this.testing.set(false); }
    }

    protected async sync(i: Integration): Promise<void> {
        this.syncing.set(true);
        this.statusError.set(null);
        try {
            const res = await this.api.post<{ summary: { status: string; message: string } }>(`/api/integrations/${i.platform}/sync`);
            this.toasts.show(`${label(res.summary.status)}: ${res.summary.message}`, res.summary.status === 'succeeded' ? 'ok' : res.summary.status === 'failed' ? 'error' : 'info', 8000);
            this.replace();
        } catch (e) { this.statusError.set((e as Error).message); } finally { this.syncing.set(false); }
    }

    protected healthText(i: Integration): string {
        return i.lastHealthAt ? `${dateTime(i.lastHealthAt)} · ${i.lastHealthOk ? 'OK' : 'Failed'}${i.lastHealthMessage ? ` · ${i.lastHealthMessage}` : ''}` : 'Never';
    }

    protected source(s: string): string { return SOURCE[s]; }

    // ─── Configuration ───
    protected contract(d: IntegrationsData, i: Integration): Contract { return d.contracts[i.platform]; }
    protected endpointList(c: Contract): [string, string][] { return Object.entries(c.endpoints); }
    protected envUrl(i: Integration): boolean { return i.apiUrlSource === 'environment'; }

    protected async saveConfig(i: Integration, m: ConfigModel): Promise<void> {
        this.formError.set(null);
        const endpoints = Object.fromEntries(Object.entries(m.endpoints).filter(([, v]) => (v ?? '').trim()).map(([k, v]) => [k, v.trim()]));
        const health = (m.health ?? '').trim();
        const overrides = { ...(Object.keys(endpoints).length ? { endpoints } : {}), ...(health ? { healthPath: health } : {}), ...(m.pagStyle ? { pagination: { style: m.pagStyle } } : {}) };
        if (m.mode === 'demo' && !(await this.dialogs.confirm({ title: 'Use demo mode?', message: 'Demo mode shows synthetic figures labelled DEMO MODE. They must never be presented as actual company performance.', confirmLabel: 'Use demo mode' }))) return;
        this.saving.set(true);
        try {
            await this.api.put(`/api/integrations/${i.platform}`, {
                mode: m.mode, enabled: m.enabled, apiUrl: this.envUrl(i) ? '' : (m.apiUrl ?? '').trim(), authType: m.authType, authHeader: (m.authHeader ?? '').trim() || 'X-API-Key',
                timeoutMs: Number(m.timeout ?? ''), syncIntervalMinutes: Number(m.interval ?? ''), overrides,
            });
            this.toasts.show('Configuration saved. Run “Test connection” to verify it.', 'ok');
            this.replace();
        } catch (e) { this.formError.set((e as Error).message); this.saving.set(false); }
    }

    // ─── Credentials ───
    protected inputValue(e: Event): string { return (e.target as HTMLInputElement).value; }

    private async send(i: Integration, body: Record<string, string>, msg: string): Promise<void> {
        this.formError.set(null);
        try {
            await this.api.put(`/api/integrations/${i.platform}/secrets`, body);
            this.cred.set('');
            this.hook.set('');
            this.toasts.show(msg, 'ok');
            this.replace();
        } catch (e) { this.formError.set((e as Error).message); }
    }

    protected saveCredential(i: Integration): void {
        if (!this.cred()) { this.toasts.show('Enter a value first.', 'error'); return; }
        void this.send(i, { credential: this.cred() }, 'Credential saved.');
    }

    protected async removeCredential(i: Integration): Promise<void> {
        if (await this.dialogs.confirm({ title: 'Remove the saved credential?', message: 'Live synchronisation stops until a new credential is set.', confirmLabel: 'Remove', danger: true })) void this.send(i, { clear: 'credential' }, 'Credential removed.');
    }

    protected generateSecret(): void {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        this.hookType.set('text');
        this.hook.set(`whsec_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`);
        this.toasts.show('Secret generated. Save it, then share it with the platform team through a secure channel. It will not be shown again.', 'info', 9000);
    }

    protected saveWebhookSecret(i: Integration): void {
        if (!this.hook()) { this.toasts.show('Enter or generate a secret first.', 'error'); return; }
        void this.send(i, { webhookSecret: this.hook() }, 'Webhook secret saved.');
    }

    protected async removeWebhookSecret(i: Integration): Promise<void> {
        if (await this.dialogs.confirm({ title: 'Remove the webhook secret?', message: 'Incoming webhooks from this platform will be rejected.', confirmLabel: 'Remove', danger: true })) void this.send(i, { clear: 'webhookSecret' }, 'Webhook secret removed.');
    }

    // ─── Webhooks ───
    protected platformLabel(p: string): string { return PLATFORM_LABEL[p]; }
    protected webhookUrl(d: IntegrationsData, i: Integration): string { return d.webhook.urlTemplate.replace('{platform}', i.platform); }
    protected supportedEvents(d: IntegrationsData, i: Integration): string[] {
        return d.webhook.events.filter((e) => i.capabilities.includes(EVENT_RESOURCE[e.split('.')[0]]));
    }
    protected selectAll(e: Event): void { (e.target as HTMLInputElement).select(); }
    protected webhookExample(url: string): string {
        return `POST ${url}
Content-Type: application/json
X-Suskii-Timestamp: <unix seconds>
X-Suskii-Signature: v1=<hex HMAC-SHA256(webhook_secret, "<timestamp>.<raw body>")>

{ "id": "evt_123", "type": "payment.completed", "created_at": "2026-01-01T12:00:00Z", "data": { ...record... } }`;
    }

    // ─── History ───
    protected logText(hist: History): string {
        return hist.logs.map((l) => `${dateTime(l.at)}  ${l.level.toUpperCase().padEnd(5)}  ${l.message}`).join('\n') || 'No log entries.';
    }
}
