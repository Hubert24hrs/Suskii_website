/** Refunds and disputes, as two tabs over the read-only record tables. */
import { Component, computed, inject } from '@angular/core';
import { AdminContext } from '../core/context.service';
import { UI } from '../ui/ui';
import { RecordsTable } from './records.page';

const TABS: [string, string][] = [['refunds', 'Refunds'], ['disputes', 'Disputes']];

@Component({
    selector: 'adm-refunds-page',
    host: { class: 'adm-page' },
    imports: [UI, RecordsTable],
    template: `
<adm-page-head [title]="'Refunds & Disputes'" subtitle="Refunds and open disputes as reported by each platform. Decisions are made on the owning platform." />
<div class="adm-tabs" role="tablist">
    @for (t of tabs; track t[0]) {
        <button type="button" role="tab" [attr.aria-selected]="t[0] === tab() ? 'true' : 'false'" (click)="select(t[0])">{{ t[1] }}</button>
    }
</div>
<div role="tabpanel"><adm-records-table [resource]="tab()" /></div>`,
})
export class RefundsPage {
    private readonly ctx = inject(AdminContext);
    protected readonly tabs = TABS;
    protected readonly tab = computed(() => (this.ctx.query().get('tab') === 'disputes' ? 'disputes' : 'refunds'));

    protected select(k: string): void {
        this.ctx.setQuery({ tab: k === 'refunds' ? null : k, page: null, status: null });
    }
}
