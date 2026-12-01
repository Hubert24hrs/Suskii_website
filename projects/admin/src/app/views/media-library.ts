/**
 * Shared pieces of the media library (legacy admin/views/media.js): uploads, the drop zone and the image
 * grid. Used by the Media Library page and the CMS image picker.
 */
import { Component, DestroyRef, effect, inject, Injectable, input, output, signal, untracked } from '@angular/core';
import { Api } from '../core/api.service';
import { Dialogs, Toasts } from '../core/feedback.service';
import { dateOnly } from '../core/format';
import { Session } from '../core/session.service';
import { UI } from '../ui/ui';

/** An uploaded image from the media library (GET /api/media items). */
export interface MediaAsset {
    id: string; filename: string; url: string; mime: string; width: number | null; height: number | null;
    size_bytes: number; alt: string; variants: { width: number; url: string }[]; created_at: string;
}

interface MediaList { items: MediaAsset[]; total: number; page: number; pageSize: number; storageConfigured: boolean }

export const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif';
const MAX = 4 * 1024 * 1024;
const kb = (n: number): string => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

/** Uploads (POST /api/media with the raw file as the body) and the media.manage check. */
@Injectable({ providedIn: 'root' })
export class MediaUploads {
    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    private readonly session = inject(Session);

    canManage(): boolean { return this.session.can('media.manage'); }

    async upload(file: File, alt: string): Promise<MediaAsset> {
        if (file.size > MAX) throw new Error(`${file.name} is larger than 4 MB.`);
        if (file.type === 'image/svg+xml') throw new Error('SVG files are not accepted because they can contain scripts.');
        return (await this.api.request<{ asset: MediaAsset }>('/api/media', {
            method: 'POST', body: file,
            headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name), 'X-Alt-Text': encodeURIComponent(alt ?? '') },
        })).asset;
    }

    /** Uploads one after another (a toast per file), then calls after(). */
    async uploadMany(files: File[], after: () => void): Promise<void> {
        for (const f of files) {
            try {
                await this.upload(f, '');
                this.toasts.show(`Uploaded ${f.name}. Add a description for accessibility.`, 'ok');
            } catch (e) {
                this.toasts.show(`${f.name}: ${(e as Error).message}`, 'error', 7000);
            }
        }
        after();
    }
}

/** Drop zone with a hidden file input ("choose files"). */
@Component({
    selector: 'adm-media-drop',
    host: { class: 'adm-host' },
    imports: [UI],
    template: `<div class="adm-drop" [class.is-over]="over()" (dragover)="onDragOver($event)" (dragleave)="over.set(false)" (drop)="onDrop($event)">
        <svg admIcon="upload"></svg>
        <p>Drag images here, or <button class="adm-linkbtn" type="button" (click)="input.click()">choose files</button></p>
        <small>JPEG, PNG, WebP, GIF or AVIF · up to 4 MB · resized and converted to WebP automatically</small>
        <input #input type="file" [accept]="accept" multiple hidden (change)="onChange(input)">
    </div>`,
})
export class MediaDropZone {
    readonly files = output<File[]>();
    protected readonly accept = MEDIA_ACCEPT;
    protected readonly over = signal(false);

    protected onChange(input: HTMLInputElement): void {
        this.files.emit([...(input.files ?? [])]);
        input.value = '';
    }

    protected onDragOver(e: DragEvent): void {
        e.preventDefault();
        this.over.set(true);
    }

    protected onDrop(e: DragEvent): void {
        e.preventDefault();
        this.over.set(false);
        this.files.emit([...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/')));
    }
}

/** Debounced search input handler (250 ms, trimmed), as the legacy searchBox(). */
export function debouncedSearch(destroyRef: DestroyRef, onSearch: (v: string) => void): (v: string) => void {
    let t: ReturnType<typeof setTimeout> | undefined;
    destroyRef.onDestroy(() => clearTimeout(t));
    return (v: string) => {
        clearTimeout(t);
        t = setTimeout(() => onSearch(v.trim()), 250);
    };
}

/** A grid request: a new object reloads the grid from page 1 (legacy grid(host, { q })). */
export interface MediaRequest { q: string }

type GridState =
    | { kind: 'loading' }
    | { kind: 'error'; error: unknown }
    | { kind: 'data'; data: MediaList; page: number; q: string };

/** The image grid with its loading, error, empty and paged states (legacy grid() + card()). */
@Component({
    selector: 'adm-media-library',
    host: { class: 'adm-host' },
    imports: [UI],
    template: `<div>
    @switch (state().kind) {
        @case ('loading') {
            <div class="adm-media-grid"><adm-skeleton cls="adm-skel--chart" [count]="4" /></div>
        }
        @case ('error') {
            <adm-error-state [error]="errorOf()" />
        }
        @case ('data') {
            @let s = dataState()!;
            @if (!s.data.storageConfigured) {
                <adm-banner kind="warn">File storage is not configured on this deployment (BLOB_READ_WRITE_TOKEN). Uploads are disabled until it is set.</adm-banner>
            }
            @if (!s.data.items.length) {
                <adm-empty [title]="s.q ? 'No images match' : 'No images yet'" [text]="s.q ? 'Try another search.' : 'Uploaded images appear here and can be used anywhere on the website.'" icon="media" />
            } @else {
                <div class="adm-media-grid">
                    @for (a of s.data.items; track a.id) {
                        <div class="adm-media">
                            <img [src]="src(a)" [alt]="altOf(a)" loading="lazy" [attr.width]="a.width" [attr.height]="a.height">
                            <div class="adm-media__body">
                                <strong [title]="a.filename">{{ a.filename }}</strong>
                                <span class="adm-kpi__hint" style="margin-top: 0">{{ meta(a) }}</span>
                                <input #alt class="adm-input" [value]="altOf(a)" placeholder="Image description" maxlength="300" [attr.aria-label]="'Description for ' + a.filename" [disabled]="!canManage()" (change)="saveAlt(a, alt)">
                                @if (!a.alt) {<span style="color: #B54708; font-weight: 600">Missing description</span>}
                                <div class="adm-actions">
                                    @if (picking()) {<button class="btn btn--dark btn--sm" type="button" (click)="pick(a, alt.value)">Use image</button>}
                                    <button class="btn btn--ghost btn--sm" type="button" title="Copy image address" (click)="copy(a)">Copy URL</button>
                                    @if (!picking() && canManage()) {
                                        <button class="btn btn--ghost btn--sm" type="button" [attr.aria-label]="'Delete ' + a.filename" (click)="remove(a)"><svg admIcon="trash" cls="icon icon--sm"></svg></button>
                                    }
                                </div>
                            </div>
                        </div>
                    }
                </div>
                @if (s.data.total > s.data.pageSize) {
                    <adm-pager [page]="s.page" [pageSize]="s.data.pageSize" [total]="s.data.total" (pageChange)="load($event, s.q)" />
                }
            }
        }
    }
    </div>`,
})
export class MediaLibrary {
    /** Search request; every new object reloads page 1. */
    readonly request = input<MediaRequest>({ q: '' });
    /** Picker mode: "Use image" instead of delete. */
    readonly picking = input(false);
    readonly picked = output<MediaAsset>();

    private readonly api = inject(Api);
    private readonly toasts = inject(Toasts);
    private readonly dialogs = inject(Dialogs);
    private readonly uploads = inject(MediaUploads);

    protected readonly state = signal<GridState>({ kind: 'loading' });
    private readonly saved = new Map<string, string>();
    private seq = 0;
    private alive = true;

    constructor() {
        inject(DestroyRef).onDestroy(() => (this.alive = false));
        effect(() => {
            const { q } = this.request();
            untracked(() => void this.load(1, q));
        });
    }

    protected canManage(): boolean { return this.uploads.canManage(); }
    protected errorOf(): unknown { const s = this.state(); return s.kind === 'error' ? s.error : null; }
    protected dataState(): Extract<GridState, { kind: 'data' }> | null { const s = this.state(); return s.kind === 'data' ? s : null; }
    protected src(a: MediaAsset): string { return a.variants?.[0]?.url ?? a.url; }
    protected altOf(a: MediaAsset): string { return a.alt ?? ''; }
    protected meta(a: MediaAsset): string { return `${a.width ?? '?'}×${a.height ?? '?'} · ${kb(a.size_bytes)} · ${dateOnly(a.created_at)}`; }

    async load(page: number, q: string): Promise<void> {
        const seq = ++this.seq;
        this.state.set({ kind: 'loading' });
        try {
            const data = await this.api.get<MediaList>(`/api/media?page=${page}&q=${encodeURIComponent(q)}`);
            if (!this.alive || seq !== this.seq) return;
            this.state.set({ kind: 'data', data, page, q });
        } catch (e) {
            if (!this.alive || seq !== this.seq) return;
            this.state.set({ kind: 'error', error: e });
        }
    }

    protected async saveAlt(a: MediaAsset, input: HTMLInputElement): Promise<void> {
        const value = input.value;
        try {
            await this.api.patch(`/api/media/${a.id}`, { alt: value });
            this.saved.set(a.id, value);
            this.toasts.show('Description saved.', 'ok');
        } catch (e) {
            input.value = this.saved.get(a.id) ?? a.alt ?? '';
            this.toasts.show((e as Error).message, 'error');
        }
    }

    protected pick(a: MediaAsset, alt: string): void { this.picked.emit({ ...a, alt }); }

    protected copy(a: MediaAsset): void {
        void navigator.clipboard?.writeText(new URL(a.url, location.origin).href).then(() => this.toasts.show('Address copied.', 'ok'));
    }

    protected async remove(a: MediaAsset): Promise<void> {
        if (!(await this.dialogs.confirm({ title: 'Delete this image?', message: 'Images that are used by website content cannot be deleted until they are replaced there.', confirmLabel: 'Delete', danger: true }))) return;
        try {
            await this.api.delete(`/api/media/${a.id}`);
            this.toasts.show('Image deleted.', 'ok');
            const s = this.dataState();
            void this.load(s?.page ?? 1, s?.q ?? this.request().q);
        } catch (e) {
            this.toasts.show((e as Error).message, 'error', 7000);
        }
    }
}
