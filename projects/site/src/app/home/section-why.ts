import { Component, inject } from '@angular/core';
import { ContentService, type AttrBinding } from '../content/content.service';
import { Reveal } from '../behaviors/reveal';
import { OffscreenPause } from '../behaviors/offscreen';
import attrs from './section-why.attrs.json';

@Component({
    selector: 'section[app-section-why]',
    templateUrl: './section-why.html',
    imports: [Reveal, OffscreenPause],
})
export class SectionWhy {
    protected readonly c = inject(ContentService);
    protected readonly attrs = attrs as unknown as AttrBinding[];
}
