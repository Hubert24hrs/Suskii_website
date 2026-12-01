import { Component, Injectable, signal } from '@angular/core';

/** An uploaded image from the media library (GET /api/media items). */
export interface MediaAsset {
    id: string; filename: string; url: string; mime: string; width: number | null; height: number | null;
    size_bytes: number; alt: string; variants: { width: number; url: string }[]; created_at: string;
}

/**
 * Opens the media library in a dialog and resolves with the chosen image (or null).
 * Used by the CMS editor (image fields and the rich-text "Image" button).
 * TODO(port): the media port implements the dialog in MediaPickerHost.
 */
@Injectable({ providedIn: 'root' })
export class MediaPicker {
    readonly pending = signal<{ resolve: (a: MediaAsset | null) => void } | null>(null);
    pick(): Promise<MediaAsset | null> {
        return new Promise((resolve) => this.pending.set({ resolve }));
    }
}

/** Rendered once in the root component; shows the picker dialog while a pick() is pending. */
@Component({ selector: 'adm-media-picker-host', template: '' })
export class MediaPickerHost {}
