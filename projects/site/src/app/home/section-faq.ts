import { Component, inject } from '@angular/core';
import { ContentService, type AttrBinding } from '../content/content.service';
import { Reveal } from '../behaviors/reveal';
import attrs from './section-faq.attrs.json';

@Component({
    selector: 'section[app-section-faq]',
    templateUrl: './section-faq.html',
    imports: [Reveal],
})
export class SectionFaq {
    protected readonly c = inject(ContentService);
    protected readonly attrs = attrs as unknown as AttrBinding[];
}
