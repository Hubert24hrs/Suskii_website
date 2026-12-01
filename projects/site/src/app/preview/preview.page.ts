import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ContentService, type SiteData } from '../content/content.service';

/**
 * /cms-preview/:id — admin-only preview of unpublished content. Loads the draft through the API
 * (the admin session cookie is required) and shows it with the real page components, without
 * changing the address bar. Rendered in the browser only; never pre-rendered or indexed.
 */
@Component({
    selector: 'app-preview-page',
    template: `<main id="main" class="legal"><div class="container"><p class="legal__updated">{{ message() }}</p></div></main>`,
})
export class PreviewPage {
    protected readonly message = signal('Loading preview…');

    constructor() {
        const id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';
        const content = inject(ContentService);
        const router = inject(Router);
        fetch(`/api/cms/preview-data/${encodeURIComponent(id)}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
            .then(async (res) => {
                if (res.status === 401) { this.message.set('Sign in to the admin to preview unpublished content.'); return; }
                if (!res.ok) { this.message.set('This preview is not available.'); return; }
                const data = (await res.json()) as SiteData;
                content.use(data);
                const p = data.preview!;
                const target = p.kind === 'section' ? '/' : p.kind === 'news' ? `/news/${p.key}` : `/careers/${p.key}`;
                await router.navigateByUrl(target, { skipLocationChange: true });
            })
            .catch(() => this.message.set('This preview could not be loaded.'));
    }
}
