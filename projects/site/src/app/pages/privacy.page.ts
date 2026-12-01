import { Component, inject } from '@angular/core';
import { HeadService } from '../seo/head';
import { HEADS } from '../seo/heads.generated';

@Component({
    selector: 'app-privacy-page',
    templateUrl: './privacy.page.html',
})
export class PrivacyPage {
    protected readonly year = new Date().getFullYear();

    constructor() {
        inject(HeadService).apply(HEADS['privacy']);
    }
}
