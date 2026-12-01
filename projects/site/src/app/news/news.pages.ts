import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ContentService, type PublicItem } from '../content/content.service';
import { HeadService } from '../seo/head';
import { EnhancedForm } from '../behaviors/enhanced-form';
import { ContentLayout, contentHead, formatDate, ORIGIN } from './content-layout';

const meta = (d: Record<string, any>) => [d['department'], d['location'], d['employment']].filter(Boolean).join(' · ');

/** /news/ — list of published announcements. */
@Component({
    selector: 'app-news-index-page',
    imports: [ContentLayout],
    template: `<app-content-layout>
            <header class="section-head"><p class="eyebrow">Newsroom</p><h1>News &amp; announcements</h1></header>
            <div class="news-grid">
@for (n of c.news(); track n.key) {
            <article class="news-card">
                @if (n.data['cover']?.url) {<a class="news-card__media" [attr.href]="'/news/' + n.key + '/'" tabindex="-1" aria-hidden="true"><img [attr.src]="n.data['cover'].url" alt="" loading="lazy" [attr.width]="n.data['cover'].width || 800" [attr.height]="n.data['cover'].width ? n.data['cover'].height : 450"></a>}
                <div class="news-card__body">
                    <p class="news-card__date">{{ date(n.data['date']) }}</p>
                    <h2 class="news-card__title"><a [attr.href]="'/news/' + n.key + '/'">{{ n.data['title'] }}</a></h2>
                    <p>{{ n.data['summary'] }}</p>
                </div>
            </article>
} @empty {
            <p class="empty-note">There are no announcements yet.</p>
}
            </div>
</app-content-layout>`,
})
export class NewsIndexPage {
    protected readonly c = inject(ContentService);
    protected readonly date = formatDate;
    constructor() {
        inject(HeadService).apply(contentHead({ title: 'News & announcements', description: 'News and announcements from SUSKII and its platforms.', path: '/news/' }));
    }
}

/** /news/:slug/ — one article. */
@Component({
    selector: 'app-article-page',
    imports: [ContentLayout],
    template: `<app-content-layout>
@if (item(); as n) {
            <article class="article">
                <a class="legal__back" href="/news/"><svg class="icon icon--sm" aria-hidden="true"><use href="#i-arrow"/></svg>All news</a>
                <h1>{{ n.data['title'] }}</h1>
                <p class="legal__updated">{{ date(n.data['date']) }}@if (n.data['author']) { · {{ n.data['author'] }}}</p>
                @if (n.data['cover']?.url) {<figure class="article__cover"><img [attr.src]="n.data['cover'].url" [attr.alt]="n.data['cover'].alt" [attr.width]="n.data['cover'].width || null" [attr.height]="n.data['cover'].width ? n.data['cover'].height : null"></figure>}
                <div class="legal__body article__body" [innerHTML]="c.safe(n.data['body'])"></div>
            </article>
} @else {
            <p class="empty-note">This article is not available.</p>
}
</app-content-layout>`,
})
export class ArticlePage {
    protected readonly c = inject(ContentService);
    protected readonly date = formatDate;
    private readonly slug = inject(ActivatedRoute).snapshot.paramMap.get('slug') ?? '';
    protected readonly item = computed<PublicItem | undefined>(() => this.c.newsItem(this.slug));

    constructor() {
        const n = this.item();
        const d = n?.data ?? {};
        const cover = d['cover'];
        inject(HeadService).apply(contentHead({
            title: String(d['seoTitle'] || d['title'] || 'News'),
            description: String(d['seoDescription'] || d['summary'] || ''),
            path: `/news/${this.slug}/`,
            preview: !!this.c.preview(),
            image: cover?.url && /^https:/.test(cover.url) ? cover.url : undefined,
        }));
    }
}

/** /careers/ — open roles. */
@Component({
    selector: 'app-careers-index-page',
    imports: [ContentLayout],
    template: `<app-content-layout>
            <header class="section-head"><p class="eyebrow">Careers</p><h1>Work at SUSKII</h1><p class="section-lead">Help build useful technology for everyday commerce, services and travel.</p></header>
            <ul class="job-list">
@for (j of c.jobs(); track j.key) {
            <li class="job-card">
                <a [attr.href]="'/careers/' + j.key + '/'">
                    <span class="job-card__title">{{ j.data['title'] }}</span>
                    <span class="job-card__meta">{{ meta(j.data) }}</span>
                    <span class="job-card__summary">{{ j.data['summary'] }}</span>
                </a>
            </li>
} @empty {
            <li class="empty-note">There are no open roles right now. Check back soon.</li>
}
            </ul>
</app-content-layout>`,
})
export class CareersIndexPage {
    protected readonly c = inject(ContentService);
    protected readonly meta = meta;
    constructor() {
        inject(HeadService).apply(contentHead({ title: 'Careers', description: 'Join SUSKII and help build digital platforms for commerce, services and travel.', path: '/careers/' }));
    }
}

/** /careers/:slug/ — one role, with the application form while it is open. */
@Component({
    selector: 'app-job-page',
    imports: [ContentLayout, EnhancedForm],
    template: `<app-content-layout>
@if (item(); as j) {
            <article class="article">
                <a class="legal__back" href="/careers/"><svg class="icon icon--sm" aria-hidden="true"><use href="#i-arrow"/></svg>All roles</a>
                <h1>{{ j.data['title'] }}</h1>
                <p class="legal__updated">{{ meta(j.data) }}@if (closing()) { · {{ closing() }}}</p>
                <div class="legal__body article__body" [innerHTML]="c.safe(j.data['body'])"></div>
                @if (canApply()) {
                <section class="apply" aria-labelledby="apply-title">
                    <h2 id="apply-title">Apply for this role</h2>
                    <form class="contact-form" action="/api/public/applications" method="post" enctype="multipart/form-data" data-apply-form app-enhanced-form>
                        <input type="hidden" name="job" [attr.value]="j.key">
                        <div class="contact-form__grid">
                            <label class="field"><span>Full name</span><input name="name" type="text" autocomplete="name" required maxlength="120"></label>
                            <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required maxlength="254"></label>
                            <label class="field"><span>Phone (optional)</span><input name="phone" type="tel" autocomplete="tel" maxlength="40"></label>
                            <label class="field"><span>LinkedIn or portfolio (optional)</span><input name="profileUrl" type="url" maxlength="500" placeholder="https://"></label>
                            <label class="field field--wide"><span>Cover letter</span><textarea name="coverLetter" rows="6" maxlength="6000"></textarea></label>
                            <label class="field field--wide"><span>CV (PDF, max 4 MB)</span><input name="resume" type="file" accept="application/pdf" required></label>
                            <label class="contact-form__trap" aria-hidden="true">Leave this empty<input name="website" type="text" tabindex="-1" autocomplete="off"></label>
                        </div>
                        <div class="contact-form__actions">
                            <button class="btn btn--dark" type="submit">Submit application</button>
                            <p class="contact-form__status" role="status" aria-live="polite"></p>
                        </div>
                    </form>
                </section>}
                @if (closed()) {<p class="notice notice--light">Applications for this role have closed.</p>}
            </article>
} @else {
            <p class="empty-note">This role is not available.</p>
}
</app-content-layout>`,
})
export class JobPage {
    protected readonly c = inject(ContentService);
    protected readonly meta = meta;
    private readonly slug = inject(ActivatedRoute).snapshot.paramMap.get('slug') ?? '';
    protected readonly item = computed<PublicItem | undefined>(() => this.c.job(this.slug));
    protected readonly closed = computed(() => {
        const d = this.item()?.data;
        return d?.['closingDate'] ? new Date(`${d['closingDate']}T23:59:59Z`).getTime() < Date.now() : false;
    });
    protected readonly closing = computed(() => {
        const d = this.item()?.data;
        return d?.['closingDate'] ? `Applications close ${formatDate(d['closingDate'])}` : '';
    });
    /** Applications are never accepted from an unpublished preview. */
    protected readonly canApply = computed(() => !this.c.preview() && !!this.item()?.data['applyOpen'] && !this.closed());

    constructor() {
        const d = this.item()?.data ?? {};
        inject(HeadService).apply(contentHead({
            title: String(d['title'] ?? 'Careers'), description: String(d['summary'] ?? ''),
            path: `/careers/${this.slug}/`, preview: !!this.c.preview(),
        }));
    }
}

export { ORIGIN };
