import { Component, inject } from '@angular/core';
import { ContentService, type AttrBinding } from '../content/content.service';
import { Reveal } from '../behaviors/reveal';
import { OffscreenPause } from '../behaviors/offscreen';
import attrs from './section-platforms.attrs.json';

@Component({
    selector: 'section[app-section-platforms]',
    templateUrl: './section-platforms.html',
    imports: [Reveal, OffscreenPause],
})
export class SectionPlatforms {
    protected readonly c = inject(ContentService);
    protected readonly attrs = attrs as unknown as AttrBinding[];
}
