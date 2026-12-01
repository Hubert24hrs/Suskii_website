/** Media library: upload, describe, reuse and delete website images. The CMS image picker is in media-picker.ts. */
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { UI } from '../ui/ui';
import { debouncedSearch, MediaDropZone, MediaLibrary, type MediaRequest, MediaUploads } from './media-library';

@Component({
    selector: 'adm-media-page',
    host: { class: 'adm-page' },
    imports: [UI, MediaDropZone, MediaLibrary],
    template: `
<adm-page-head title="Media Library" subtitle="Images used on the corporate website. Every image needs a description for screen readers." />
<div class="adm-grid">
    @if (uploads.canManage()) {<adm-media-drop (files)="upload($event)" />}
    <div class="adm-filters" style="margin-bottom: 0"><input #search type="search" class="adm-input" placeholder="Search by file name or description" aria-label="Search images" (input)="onSearch(search.value)"></div>
</div>
<div class="adm-section-gap"><adm-media-library [request]="request()" /></div>`,
})
export class MediaPage {
    protected readonly uploads = inject(MediaUploads);
    protected readonly request = signal<MediaRequest>({ q: '' });
    protected readonly onSearch = debouncedSearch(inject(DestroyRef), (q) => this.request.set({ q }));

    protected upload(files: File[]): void {
        void this.uploads.uploadMany(files, () => this.request.set({ q: this.request().q }));
    }
}
