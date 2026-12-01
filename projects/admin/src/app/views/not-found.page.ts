import { Component } from '@angular/core';

@Component({
    selector: 'adm-not-found-page',
    host: { class: 'adm-page' },
    template: `<div class="adm-card"><h1>Page not found</h1><p>This admin page does not exist.</p><a class="btn btn--ghost" href="/admin/overview">Go to Overview</a></div>`,
})
export class NotFoundPage {}
