/**
 * Building blocks shared by the operational pages (ported from the legacy admin/views/common.js):
 * filter bar, scope warnings, KPI cards, per-currency money lines and the platform source list.
 */
import { Component, computed, inject, input } from '@angular/core';
import { AdminContext } from '../core/context.service';
import { ago, compactMoney, label, money, PLATFORM_LABEL, STATE_LABEL } from '../core/format';
import { AdmBanner } from './ui';

export const RANGES: [string, string][] = [['today', 'Today'], ['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days'], ['custom', 'Custom']];
export const CURRENCY_NOTE = 'Amounts are shown in their original currencies and never converted or added across currencies.';

export interface ScopeSource { platform: string; name: string; mode: string; state: string; included: boolean; reason: string; lastSyncAt: string | null }
export interface Scope { platforms: string[]; kind: 'live' | 'demo'; sources: ScopeSource[]; warnings: string[]; availableKinds: ('live' | 'demo')[] }

/** Query string carrying only the shared filters (plus extras). Same rules as the legacy filterQs(). */
export function filterQs(q: URLSearchParams, extra: Record<string, string | number | null | undefined> = {}, { defaultRange = '30d' } = {}): string {
    const out = new URLSearchParams();
    out.set('platform', q.get('platform') || 'all');
    const range = q.get('range') || defaultRange;
    if (range) out.set('range', range);
    if (range === 'custom') { out.set('from', q.get('from') || ''); out.set('to', q.get('to') || ''); }
    if (q.get('data')) out.set('data', q.get('data')!);
    for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== null && v !== '') out.set(k, String(v));
    return out.toString();
}

/**
 * Platform / date-range / data-kind filters. The data-kind switch only appears when a demo source exists,
 * so live and synthetic figures are never shown together. Extra controls can be projected inside.
 */
@Component({
    selector: 'adm-filter-bar',
    template: `<div class="adm-filters">
        <select class="adm-select" aria-label="Platform" (change)="ctx.setQuery({ platform: $any($event.target).value === 'all' ? null : $any($event.target).value })">
            <option value="all">{{ platforms().length > 1 ? 'All my platforms' : 'All' }}</option>
            @for (p of platforms(); track p) {<option [value]="p" [selected]="p === platform()">{{ names[p] }}</option>}
        </select>
        <div class="adm-seg" role="group" aria-label="Date range">
            @for (r of rangeOptions(); track r[0]) {<button type="button" [attr.aria-pressed]="r[0] === range()" (click)="pickRange(r[0])">{{ r[1] }}</button>}
        </div>
        @if (range() === 'custom') {
            <input #from type="date" class="adm-input" aria-label="From date" [value]="ctx.query().get('from') || ''" [max]="today">
            <input #to type="date" class="adm-input" aria-label="To date" [value]="ctx.query().get('to') || today" [max]="today">
            <button class="btn btn--ghost btn--sm" type="button" (click)="ctx.setQuery({ from: from.value, to: to.value })">Apply</button>
        }
        @if (scope(); as s) {
            @if (s.availableKinds.length > 1 || s.kind === 'demo') {
                <div class="adm-seg" role="group" aria-label="Data source">
                    <button type="button" [attr.aria-pressed]="s.kind === 'live'" (click)="ctx.setQuery({ data: 'live' })">Live data</button>
                    <button type="button" [attr.aria-pressed]="s.kind === 'demo'" (click)="ctx.setQuery({ data: 'demo' })">Demo data</button>
                </div>
            }
        }
        <ng-content />
    </div>`,
})
export class AdmFilterBar {
    protected readonly ctx = inject(AdminContext);
    readonly scope = input<Scope | null>(null);
    readonly allowAllRange = input(false);
    protected readonly names = PLATFORM_LABEL;
    protected readonly today = new Date().toISOString().slice(0, 10);
    protected readonly platforms = computed(() => this.ctx.me()?.platforms ?? []);
    protected readonly platform = computed(() => this.ctx.query().get('platform') || 'all');
    protected readonly range = computed(() => this.ctx.query().get('range') || (this.allowAllRange() ? 'all' : '30d'));
    protected readonly rangeOptions = computed<[string, string][]>(() => (this.allowAllRange() ? [['all', 'All time'], ...RANGES] : RANGES));

    protected pickRange(v: string): void {
        this.ctx.setQuery({ range: v, ...(v !== 'custom' ? { from: null, to: null } : {}) });
    }
}

/** Partial-data, failed-sync and DEMO MODE warnings, as returned by the server. */
@Component({
    selector: 'adm-scope-banners',
    imports: [AdmBanner],
    template: `@if (scope(); as s) {<div>@for (w of s.warnings; track $index) {
        @if (w.startsWith('DEMO MODE')) {<div class="adm-banner adm-banner--demo" role="status"><span class="adm-demo-chip">DEMO MODE</span><div>{{ demoText(w) }}</div></div>}
        @else {<adm-banner kind="warn">{{ w }}</adm-banner>}
    }</div>}`,
})
export class AdmScopeBanners {
    readonly scope = input<Scope | null>(null);
    protected demoText(w: string): string {
        const t = w.replace(/^DEMO MODE:\s*/, '');
        return t.charAt(0).toUpperCase() + t.slice(1);
    }
}

/** Small "DEMO" chip shown next to figures when the data is synthetic. */
@Component({
    selector: 'adm-demo-chip',
    template: `@if (scope()?.kind === 'demo') {<span class="adm-demo-chip" title="Synthetic demo data">DEMO</span>}`,
})
export class AdmDemoChip {
    readonly scope = input<Scope | null>(null);
}

/** Per-currency amounts — currencies are listed separately and never added together. */
@Component({
    selector: 'adm-money-lines',
    template: `<div class="adm-kpi__money">@for (e of entries(); track e[0]) {<span [attr.title]="full(e)">{{ compact() ? short(e) : full(e) }}</span>} @empty {<span style="color: var(--muted); font-weight: 600; font-size: .9rem">{{ emptyText() }}</span>}</div>`,
})
export class AdmMoneyLines {
    readonly value = input<Record<string, number> | null | undefined>({});
    readonly compact = input(false);
    readonly emptyText = input('No completed payments');
    protected readonly entries = computed(() => Object.entries(this.value() ?? {}).filter(([, v]) => v !== 0).sort(([a], [b]) => a.localeCompare(b)));
    protected full(e: [string, number]): string { return money(e[1], e[0]); }
    protected short(e: [string, number]): string { return compactMoney(e[1], e[0]); }
}

/** KPI card: a value, a money map (per currency), or "Restricted" without finance access. Label text can be projected. */
@Component({
    selector: 'adm-kpi',
    imports: [AdmMoneyLines],
    template: `<div class="adm-card adm-kpi">
        <div class="adm-kpi__label">{{ label() }}<ng-content /></div>
        @if (restricted()) {<div class="adm-kpi__value"><small>Restricted</small></div>}
        @else if (money() !== undefined) {<adm-money-lines [value]="money()" [compact]="true" />}
        @else {<div class="adm-kpi__value">{{ value() ?? '—' }}</div>}
        @if (restricted()) {<div class="adm-kpi__hint">Requires finance access</div>} @else if (hint()) {<div class="adm-kpi__hint">{{ hint() }}</div>}
    </div>`,
})
export class AdmKpi {
    readonly label = input('');
    readonly value = input<string | null | undefined>(undefined);
    readonly money = input<Record<string, number> | null | undefined>(undefined);
    readonly hint = input<string | null | undefined>(undefined);
    readonly restricted = input(false);
}

/** One card per platform: state, whether it is included in the figures, last sync, status. */
@Component({
    selector: 'adm-source-list',
    template: `<div class="adm-grid adm-grid--3">@for (s of scope().sources; track s.platform) {
        <div class="adm-card adm-plat">
            <div class="adm-plat__head"><div><strong>{{ s.name }}</strong><small style="color: var(--muted)">Mode: {{ label(s.mode) }}</small></div></div>
            <div><span class="adm-state adm-state--{{ s.state }}">{{ states[s.state] || s.state }}</span></div>
            <dl class="adm-plat__meta">
                <dt>In these figures</dt><dd>{{ s.included ? 'Yes' : 'No' }}</dd>
                <dt>Last successful sync</dt><dd>{{ s.lastSyncAt ? ago(s.lastSyncAt) : s.mode === 'demo' ? 'Not applicable (demo)' : 'Never' }}</dd>
                <dt>Status</dt><dd>{{ s.reason || '—' }}</dd>
            </dl>
        </div>}</div>`,
})
export class AdmSourceList {
    readonly scope = input.required<Scope>();
    protected readonly states = STATE_LABEL;
    protected readonly label = label;
    protected readonly ago = ago;
}

export const OPS = [AdmFilterBar, AdmScopeBanners, AdmDemoChip, AdmMoneyLines, AdmKpi, AdmSourceList] as const;
