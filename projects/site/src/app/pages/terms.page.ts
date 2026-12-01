import { Component, inject } from '@angular/core';
import { HeadService } from '../seo/head';
import { HEADS } from '../seo/heads.generated';

@Component({
    selector: 'app-terms-page',
    templateUrl: './terms.page.html',
})
export class TermsPage {
    protected readonly year = new Date().getFullYear();

    constructor() {
        inject(HeadService).apply(HEADS['terms']);
    }
}
