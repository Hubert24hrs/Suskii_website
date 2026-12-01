import { Component, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { AdmModal } from '../ui/ui';
import { debouncedSearch, type MediaAsset, MediaDropZone, MediaLibrary, type MediaRequest, MediaUploads } from './media-library';

export type { MediaAsset } from './media-library';

/**
 * Opens the media library in a dialog and resolves with the chosen image (or null).
 * Used by the CMS editor (image fields and the rich-text "Image" button).
 */
@Injectable({ providedIn: 'root' })
export class MediaPicker {
    readonly pending = signal<{ resolve: (a: MediaAsset | null) => void } | null>(null);
    pick(): Promise<MediaAsset | null> {
        return new Promise((resolve) => this.pending.set({ resolve }));
    }
}

/** Rendered once in the root component; shows the picker dialog while a pick() is pending. */
@Component({
    selector: 'adm-media-picker-host',
    imports: [AdmModal, MediaDropZone, MediaLibrary],
    template: `
    @if (picker.pending()) {
        <adm-modal title="Choose an image" [wide]="true" (closed)="finish(null)">
            <div class="adm-grid">
                @if (uploads.canManage()) {<adm-media-drop (files)="upload($event)" />}
                <input #search type="search" class="adm-input" placeholder="Search by file name or description" aria-label="Search images" (input)="onSearch(search.value)">
                <adm-media-library [request]="request()" [picking]="true" (picked)="finish($event)" />
            </div>
        </adm-modal>
    }`,
})
export class MediaPickerHost {
    protected readonly picker = inject(MediaPicker);
    protected readonly uploads = inject(MediaUploads);
    protected readonly request = signal<MediaRequest>({ q: '' });
    protected readonly onSearch = debouncedSearch(inject(DestroyRef), (q) => {
        if (this.picker.pending()) this.request.set({ q });
    });

    protected upload(files: File[]): void {
        const pending = this.picker.pending();
        void this.uploads.uploadMany(files, () => {
            if (this.picker.pending() === pending) this.request.set({ q: this.request().q });
        });
    }

    protected finish(asset: MediaAsset | null): void {
        const p = this.picker.pending();
        if (!p) return;
        this.picker.pending.set(null);
        this.request.set({ q: '' });
        p.resolve(asset);
    }
}
