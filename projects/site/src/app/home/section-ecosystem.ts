import { Component, inject } from '@angular/core';
import { ContentService, type AttrBinding } from '../content/content.service';
import { Reveal } from '../behaviors/reveal';
import { OffscreenPause } from '../behaviors/offscreen';
import attrs from './section-ecosystem.attrs.json';

@Component({
    selector: 'section[app-section-ecosystem]',
    templateUrl: './section-ecosystem.html',
    imports: [Reveal, OffscreenPause],
})
export class SectionEcosystem {
    protected readonly c = inject(ContentService);
    protected readonly attrs = attrs as unknown as AttrBinding[];
}
