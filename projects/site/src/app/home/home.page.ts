import { Component, inject } from '@angular/core';
import { ContentService } from '../content/content.service';
import { HeadService } from '../seo/head';
import { HEADS } from '../seo/heads.generated';
import { SiteHeader } from './site-header';
import { SiteFooter } from './site-footer';
import { SectionHero } from './section-hero';
import { SectionEcosystem } from './section-ecosystem';
import { SectionPlatforms } from './section-platforms';
import { SectionWhy } from './section-why';
import { SectionAbout } from './section-about';
import { SectionFaq } from './section-faq';
import { SectionPartners } from './section-partners';
import { SectionContact } from './section-contact';

/** The homepage. Same document structure as before: header, main > section…, footer. */
@Component({
    selector: 'app-home-page',
    templateUrl: './home.page.html',
    imports: [SiteHeader, SiteFooter, SectionHero, SectionEcosystem, SectionPlatforms, SectionWhy, SectionAbout, SectionFaq, SectionPartners, SectionContact],
})
export class HomePage {
    protected readonly c = inject(ContentService);

    constructor() {
        inject(HeadService).apply(HEADS['home']);
    }
}
