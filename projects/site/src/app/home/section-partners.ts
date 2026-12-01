import { Component, inject } from '@angular/core';
import { ContentService, type AttrBinding } from '../content/content.service';
import { Reveal } from '../behaviors/reveal';
import attrs from './section-partners.attrs.json';

@Component({
    selector: 'section[app-section-partners]',
    templateUrl: './section-partners.html',
    imports: [Reveal],
})
export class SectionPartners {
    protected readonly c = inject(ContentService);
    protected readonly attrs = attrs as unknown as AttrBinding[];
}
