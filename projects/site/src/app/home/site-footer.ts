import { Component, inject } from '@angular/core';
import { ContentService, type AttrBinding } from '../content/content.service';
import attrs from './site-footer.attrs.json';

@Component({
    selector: 'footer[app-site-footer]',
    templateUrl: './site-footer.html',
})
export class SiteFooter {
    protected readonly c = inject(ContentService);
    protected readonly attrs = attrs as unknown as AttrBinding[];
    protected readonly year = new Date().getFullYear();
}
