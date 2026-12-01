import { Component, inject } from '@angular/core';
import { ContentService, type AttrBinding } from '../content/content.service';
import { Reveal } from '../behaviors/reveal';
import attrs from './section-about.attrs.json';

@Component({
    selector: 'section[app-section-about]',
    templateUrl: './section-about.html',
    imports: [Reveal],
})
export class SectionAbout {
    protected readonly c = inject(ContentService);
    protected readonly attrs = attrs as unknown as AttrBinding[];
}
