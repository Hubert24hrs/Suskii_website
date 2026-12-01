import { Component, inject } from '@angular/core';
import { HeadService } from '../seo/head';
import { HEADS } from '../seo/heads.generated';

@Component({
    selector: 'app-not-found-page',
    templateUrl: './not-found.page.html',
})
export class NotFoundPage {
    protected readonly year = new Date().getFullYear();

    constructor() {
        inject(HeadService).apply(HEADS['not-found']);
    }
}
