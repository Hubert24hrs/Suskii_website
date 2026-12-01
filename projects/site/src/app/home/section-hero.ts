import { Component, inject } from '@angular/core';
import { ContentService, type AttrBinding } from '../content/content.service';
import { OffscreenPause } from '../behaviors/offscreen';
import attrs from './section-hero.attrs.json';

@Component({
    selector: 'section[app-section-hero]',
    templateUrl: './section-hero.html',
    imports: [OffscreenPause],
})
export class SectionHero {
    protected readonly c = inject(ContentService);
    protected readonly attrs = attrs as unknown as AttrBinding[];
}
