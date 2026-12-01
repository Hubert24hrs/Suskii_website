/**
 * Small shared building blocks of the admin, with the same markup and CSS classes as the legacy
 * admin/lib.js helpers. Custom elements here use display: contents (see admin.css), so only the
 * legacy markup takes part in layout.
 */
import { Component, computed, ElementRef, HostListener, inject, input, output, Pipe, type PipeTransform } from '@angular/core';
import { ICONS } from '../core/icons';
import { label, PLATFORM_COLOR, PLATFORM_LABEL, PLATFORM_TILE, STATE_LABEL } from '../core/format';

/** en-GB number formatting (as the legacy admin's num()). */
@Pipe({ name: 'number' })
export class NumberEnGb implements PipeTransform {
    transform(n: number | null | undefined): string { return n === null || n === undefined ? '—' : Number(n).toLocaleString('en-GB'); }
}

/** <svg admIcon="name" class="icon"> — an icon from the legacy set (stroke icons, 24×24). */
@Component({
    selector: 'svg[admIcon]',
    host: { viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', '[attr.class]': 'cls()' },
    template: `@for (d of paths(); track $index) {<svg:path [attr.d]="d" />}`,
})
export class AdmIcon {
    readonly admIcon = input.required<string>();
    readonly cls = input('icon');
    protected readonly paths = computed(() => (ICONS[this.admIcon()] ?? ICONS['info']).split(/(?=M)/));
}

export type BannerKind = 'ok' | 'info' | 'warn' | 'error';

/** <adm-banner kind="warn">Text</adm-banner> */
@Component({
    selector: 'adm-banner',
    imports: [AdmIcon],
    template: `<div class="adm-banner adm-banner--{{ kind() }}" [attr.role]="kind() === 'error' ? 'alert' : 'status'"><svg [admIcon]="kind() === 'ok' ? 'check' : kind() === 'info' ? 'info' : 'alert'"></svg><div><ng-content /></div></div>`,
})
export class AdmBanner {
    readonly kind = input<BannerKind>('info');
}

/** <adm-empty title="…" text="…" icon="inbox" /> */
@Component({
    selector: 'adm-empty',
    imports: [AdmIcon],
    template: `<div class="adm-empty"><svg [admIcon]="icon()"></svg><strong>{{ title() }}</strong>@if (text()) {<p>{{ text() }}</p>}</div>`,
})
export class AdmEmpty {
    readonly title = input('Nothing to show');
    readonly text = input('');
    readonly icon = input('inbox');
}

/** Error card with an optional "Try again" (retry) button. */
@Component({
    selector: 'adm-error-state',
    imports: [AdmBanner, AdmIcon],
    template: `<div class="adm-card"><adm-banner kind="error">{{ message() }}</adm-banner>@if (retryable()) {<button class="btn btn--ghost btn--sm" type="button" (click)="retry.emit()"><svg admIcon="refresh" cls="icon icon--sm"></svg>Try again</button>}</div>`,
})
export class AdmErrorState {
    readonly error = input<unknown>(null);
    readonly retryable = input(false);
    readonly retry = output<void>();
    protected readonly message = computed(() => (this.error() as Error | null)?.message ?? 'Something went wrong.');
}

/** Loading placeholders: <adm-skeleton cls="adm-skel--row" [count]="6" /> */
@Component({
    selector: 'adm-skeleton',
    template: `@for (i of items(); track i) {<div class="adm-skel {{ cls() }}" aria-hidden="true"></div>}`,
})
export class AdmSkeleton {
    readonly cls = input('adm-skel--row');
    readonly count = input(1);
    protected readonly items = computed(() => Array.from({ length: this.count() }, (_, i) => i));
}

/** Status pill (adm-pill--<status>). */
@Component({
    selector: 'adm-pill',
    template: `<span class="adm-pill adm-pill--{{ cls() }}">{{ text() }}</span>`,
})
export class AdmPill {
    readonly status = input<unknown>('');
    protected readonly cls = computed(() => String(this.status() ?? '').toLowerCase());
    protected readonly text = computed(() => label(this.status()) || '—');
}

/** Integration connection state badge. */
@Component({
    selector: 'adm-state-badge',
    template: `<span class="adm-state adm-state--{{ state() }}">{{ text() }}</span>`,
})
export class AdmStateBadge {
    readonly state = input.required<string>();
    protected readonly text = computed(() => STATE_LABEL[this.state()] ?? label(this.state()));
}

/** Coloured platform tag. */
@Component({
    selector: 'adm-platform-chip',
    template: `<span class="adm-tags"><span class="adm-tag" [style.border-color]="color()" [style.color]="color()" [attr.data-tile]="tile()">{{ name() }}</span></span>`,
})
export class AdmPlatformChip {
    readonly platform = input.required<string>();
    protected readonly color = computed(() => PLATFORM_COLOR[this.platform()]);
    protected readonly tile = computed(() => PLATFORM_TILE[this.platform()] ?? 'market');
    protected readonly name = computed(() => PLATFORM_LABEL[this.platform()] ?? this.platform());
}

/** Page header: title, optional subtitle and projected actions (an empty actions bar is hidden by admin.css). */
@Component({
    selector: 'adm-page-head',
    template: `<div class="adm-head"><div><h1>{{ title() }}</h1>@if (subtitle()) {<p>{{ subtitle() }}</p>}</div><div class="adm-actions"><ng-content /></div></div>`,
})
export class AdmPageHead {
    readonly title = input.required<string>();
    readonly subtitle = input('');
}

/** Pagination bar. */
@Component({
    selector: 'adm-pager',
    template: `<div class="adm-pager">
        <span>{{ total() ? (from() | number) + '–' + (to() | number) + ' of ' + (total() | number) : '0 results' }}</span>
        <div class="adm-actions">
            <button class="btn btn--ghost btn--sm" type="button" [disabled]="page() <= 1" (click)="pageChange.emit(page() - 1)">Previous</button>
            <span>Page {{ page() }} of {{ pages() }}</span>
            <button class="btn btn--ghost btn--sm" type="button" [disabled]="page() >= pages()" (click)="pageChange.emit(page() + 1)">Next</button>
        </div>
    </div>`,
    imports: [NumberEnGb],
})
export class AdmPager {
    readonly page = input.required<number>();
    readonly pageSize = input.required<number>();
    readonly total = input.required<number>();
    readonly pageChange = output<number>();
    protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
    protected readonly from = computed(() => (this.page() - 1) * this.pageSize() + 1);
    protected readonly to = computed(() => Math.min(this.total(), this.page() * this.pageSize()));
}

/**
 * Modal dialog: <adm-modal title="…" [wide]="true" (closed)="…">body<div modal-actions>buttons</div></adm-modal>.
 * Closes on Escape, the × button or a click on the backdrop; restores focus to the opener.
 * The [modal-actions] wrapper takes no part in layout, and a footer without actions is hidden (admin.css),
 * as in the legacy modal().
 */
@Component({
    selector: 'adm-modal',
    imports: [AdmIcon],
    template: `<div class="adm-modal-backdrop" (click)="onBackdrop($event)">
        <div class="adm-modal" [class.adm-modal--wide]="wide()" role="dialog" aria-modal="true" [attr.aria-label]="title()">
            <div class="adm-modal__head"><h2>{{ title() }}</h2><button class="adm-iconbtn" type="button" aria-label="Close" (click)="closed.emit()"><svg admIcon="close"></svg></button></div>
            <ng-content />
            <div class="adm-modal__foot"><ng-content select="[modal-actions]" /></div>
        </div>
    </div>`,
})
export class AdmModal {
    readonly title = input.required<string>();
    readonly wide = input(false);
    readonly closed = output<void>();
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly previous = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

    constructor() {
        // Focus the first field or button; a dialog with neither leaves focus where it was (as before).
        queueMicrotask(() => this.host.querySelector<HTMLElement>('input, textarea, select, button.btn')?.focus());
    }

    @HostListener('document:keydown.escape')
    onEscape(): void { this.closed.emit(); }

    protected onBackdrop(e: MouseEvent): void {
        if ((e.target as HTMLElement).classList.contains('adm-modal-backdrop')) this.closed.emit();
    }

    ngOnDestroy(): void { this.previous?.focus?.(); }
}

/** Common imports for admin pages. */
export const UI = [AdmIcon, AdmBanner, AdmEmpty, AdmErrorState, AdmSkeleton, AdmPill, AdmStateBadge, AdmPlatformChip, AdmPageHead, AdmPager, AdmModal, NumberEnGb] as const;
