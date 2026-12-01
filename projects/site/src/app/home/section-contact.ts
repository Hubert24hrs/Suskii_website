import { Component, inject } from '@angular/core';
import { ContentService, type AttrBinding } from '../content/content.service';
import { Reveal } from '../behaviors/reveal';
import { EnhancedForm } from '../behaviors/enhanced-form';
import attrs from './section-contact.attrs.json';

@Component({
    selector: 'section[app-section-contact]',
    templateUrl: './section-contact.html',
    imports: [Reveal, EnhancedForm],
})
export class SectionContact {
    protected readonly c = inject(ContentService);
    protected readonly attrs = attrs as unknown as AttrBinding[];
}
