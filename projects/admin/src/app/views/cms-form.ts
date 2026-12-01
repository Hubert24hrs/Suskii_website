/**
 * Schema-driven form builder of the corporate CMS (port of buildForm() in admin/views/cms.js).
 * The form is generated from the server's content schema, so the editor always matches what the site
 * renders. Every control keeps the legacy markup and reads its value back from the DOM, as before.
 */
import { type AfterViewInit, Component, ElementRef, forwardRef, inject, input, type OnInit, output, signal, viewChild, viewChildren } from '@angular/core';
import { AdmIcon } from '../ui/ui';
import { MediaPicker } from './media-picker';

/** A field of the CMS content schema (server/cms/schema.ts FieldDef). */
export interface CmsFieldDef {
    key: string;
    label: string;
    type: string;
    help?: string;
    max?: number;
    required?: boolean;
    item?: CmsFieldDef[];
    maxItems?: number;
}

export interface CmsImageValue { url: string; alt: string; assetId?: string; width?: number | null; height?: number | null; [k: string]: unknown }

/** A random control id, like the legacy field() helper. */
export const cmsFieldId = (): string => `f-${Math.random().toString(36).slice(2, 9)}`;

/** Editor-only safety net: parse into an inert document and drop executable markup before showing it. */
export function sanitizeForEditor(html: unknown): string {
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    doc.querySelectorAll('script, style, iframe, object, embed, link, meta, form').forEach((n) => n.remove());
    doc.querySelectorAll('*').forEach((n) => {
        for (const a of [...n.attributes]) {
            if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name);
        }
    });
    return doc.body.innerHTML;
}

// ─── Rich text ───

interface Tool { text: string; title: string; run: () => void | Promise<void> }

@Component({
    selector: 'adm-cms-richtext',
    host: { class: 'adm-host' },
    template: `<div class="adm-field"><span class="adm-field__label">{{ field().label }}</span><div class="adm-actions" role="toolbar" aria-label="Formatting">@for (t of tools; track t.title) {<button class="btn btn--ghost btn--sm" type="button" [title]="t.title" [attr.aria-label]="t.title" [disabled]="disabled()" (mousedown)="$event.preventDefault()" (click)="t.run()">{{ t.text }}</button>}</div><div #editor class="adm-textarea adm-richedit" [attr.contenteditable]="disabled() ? 'false' : 'true'" role="textbox" aria-multiline="true" [attr.aria-label]="field().label" (input)="changed.emit()" (paste)="onPaste($event)"></div><textarea #source class="adm-textarea adm-rich" hidden [attr.aria-label]="field().label + ' (HTML)'" (input)="changed.emit()"></textarea><small>Headings, lists, links, quotes, images and tables are kept. Scripts, styles and other markup are removed when saved.</small></div>`,
})
export class CmsRichText implements AfterViewInit {
    readonly field = input.required<CmsFieldDef>();
    readonly value = input<unknown>(null);
    readonly disabled = input(false);
    readonly changed = output<void>();
    private readonly picker = inject(MediaPicker);
    private readonly editor = viewChild.required<ElementRef<HTMLDivElement>>('editor');
    private readonly source = viewChild.required<ElementRef<HTMLTextAreaElement>>('source');
    private mode: 'visual' | 'html' = 'visual';

    protected readonly tools: Tool[] = [
        { text: 'B', title: 'Bold', run: () => this.exec('bold') },
        { text: 'I', title: 'Italic', run: () => this.exec('italic') },
        { text: 'H2', title: 'Heading', run: () => this.exec('formatBlock', 'h2') },
        { text: 'H3', title: 'Subheading', run: () => this.exec('formatBlock', 'h3') },
        { text: '¶', title: 'Paragraph', run: () => this.exec('formatBlock', 'p') },
        { text: '• List', title: 'Bulleted list', run: () => this.exec('insertUnorderedList') },
        { text: '1. List', title: 'Numbered list', run: () => this.exec('insertOrderedList') },
        { text: '“ ”', title: 'Quote', run: () => this.exec('formatBlock', 'blockquote') },
        { text: 'Link', title: 'Insert link', run: () => {
            const url = prompt('Link address (https://… or /path)');
            if (url && /^(https:\/\/|\/|mailto:)/.test(url)) this.exec('createLink', url);
        } },
        { text: 'Image', title: 'Insert image', run: async () => {
            const a = await this.picker.pick();
            if (a) this.exec('insertHTML', `<img src="${encodeURI(a.url)}" alt="${(a.alt || '').replace(/"/g, '&quot;')}">`);
        } },
        { text: 'Clear', title: 'Remove formatting', run: () => this.exec('removeFormat') },
        { text: 'HTML', title: 'Edit HTML source', run: () => this.toggleSource() },
    ];

    ngAfterViewInit(): void {
        this.editor().nativeElement.innerHTML = sanitizeForEditor(this.value() ?? '');
    }

    private exec(cmd: string, arg?: string): void {
        this.editor().nativeElement.focus();
        document.execCommand(cmd, false, arg);
        this.changed.emit();
    }

    private toggleSource(): void {
        const editor = this.editor().nativeElement;
        const source = this.source().nativeElement;
        if (this.mode === 'visual') {
            source.value = editor.innerHTML; editor.hidden = true; source.hidden = false; this.mode = 'html';
        } else {
            editor.innerHTML = sanitizeForEditor(source.value); source.hidden = true; editor.hidden = false; this.mode = 'visual'; this.changed.emit();
        }
    }

    /** Paste as plain text so foreign styling never reaches the page; the server sanitises again regardless. */
    protected onPaste(e: ClipboardEvent): void {
        e.preventDefault();
        document.execCommand('insertText', false, e.clipboardData?.getData('text/plain') ?? '');
    }

    get(): string { return this.mode === 'html' ? this.source().nativeElement.value : this.editor().nativeElement.innerHTML; }
}

// ─── Image ───

@Component({
    selector: 'adm-cms-image',
    host: { class: 'adm-host' },
    template: `<div class="adm-field"><span class="adm-field__label">{{ field().label }}</span><div class="adm-img-field">@if (current(); as c) {<img [src]="c.url" alt="">} @else {<span class="adm-kpi__hint">No image</span>}<div class="adm-actions"><button class="btn btn--ghost btn--sm" type="button" [disabled]="disabled()" (click)="choose()">{{ current() ? 'Replace' : 'Choose image' }}</button>@if (current() && !field().required) {<button class="btn btn--ghost btn--sm" type="button" [disabled]="disabled()" (click)="remove()">Remove</button>}</div></div><label class="adm-kpi__hint">Alternative text</label><input #alt class="adm-input" placeholder="Describe the image for screen readers" [value]="initialAlt" [disabled]="disabled()" maxlength="300" (input)="onAlt(alt.value)">@if (field().help) {<small>{{ field().help }}</small>}</div>`,
})
export class CmsImageField implements OnInit {
    readonly field = input.required<CmsFieldDef>();
    readonly value = input<unknown>(null);
    readonly disabled = input(false);
    readonly changed = output<CmsImageValue | null>();
    private readonly picker = inject(MediaPicker);
    private readonly alt = viewChild.required<ElementRef<HTMLInputElement>>('alt');
    protected readonly current = signal<CmsImageValue | null>(null);
    protected initialAlt = '';

    ngOnInit(): void {
        const v = this.value() as CmsImageValue | null;
        const current = v && v.url ? { ...v } : null;
        this.current.set(current);
        this.initialAlt = current?.alt ?? '';
    }

    protected onAlt(text: string): void {
        const c = this.current();
        if (c) c.alt = text;
        this.changed.emit(c);
    }

    protected async choose(): Promise<void> {
        const asset = await this.picker.pick();
        if (!asset) return;
        const alt = this.alt().nativeElement;
        const current: CmsImageValue = { url: asset.url, alt: alt.value || asset.alt || '', assetId: asset.id, width: asset.width, height: asset.height };
        alt.value = current.alt;
        this.current.set(current);
        this.changed.emit(current);
    }

    protected remove(): void {
        this.current.set(null);
        this.changed.emit(null);
    }

    get(): CmsImageValue | null {
        const c = this.current();
        return c ? { ...c, alt: this.alt().nativeElement.value } : null;
    }
}

// ─── List ───

interface ListRow { key: number; data: Record<string, unknown> }
let nextRowKey = 1;

@Component({
    selector: 'adm-cms-list',
    host: { class: 'adm-host' },
    imports: [AdmIcon, forwardRef(() => CmsForm)],
    template: `<div class="adm-field"><span class="adm-field__label">{{ field().label }}</span><div class="adm-list-editor">@for (it of rows(); track it.key; let i = $index) {<div class="adm-list-item"><div class="adm-list-item__bar"><span>Item {{ i + 1 }}</span><div class="adm-actions"><button class="btn btn--ghost btn--sm" type="button" [disabled]="disabled() || i === 0" [attr.aria-label]="'Move item ' + (i + 1) + ' up'" (click)="move(i, -1)">↑</button><button class="btn btn--ghost btn--sm" type="button" [disabled]="disabled() || i === rows().length - 1" [attr.aria-label]="'Move item ' + (i + 1) + ' down'" (click)="move(i, 1)">↓</button><button class="btn btn--ghost btn--sm" type="button" [disabled]="disabled()" [attr.aria-label]="'Remove item ' + (i + 1)" (click)="remove(i)"><svg admIcon="trash" cls="icon icon--sm"></svg></button></div></div><adm-cms-form [fields]="field().item ?? []" [values]="it.data" [disabled]="disabled()" [itemKey]="it.key" (changed)="changed.emit()" /></div>}</div><button class="btn btn--ghost btn--sm" type="button" [disabled]="addDisabled()" (click)="add()"><svg admIcon="plus" cls="icon icon--sm"></svg>Add item</button></div>`,
})
export class CmsListField implements OnInit {
    readonly field = input.required<CmsFieldDef>();
    readonly value = input<unknown>(null);
    readonly disabled = input(false);
    readonly changed = output<void>();
    protected readonly rows = signal<ListRow[]>([]);
    private readonly forms = viewChildren(CmsForm);

    ngOnInit(): void {
        const v = this.value();
        this.draw(Array.isArray(v) ? v.map((x) => ({ ...x })) : []);
    }

    protected addDisabled(): boolean {
        const max = this.field().maxItems;
        return this.disabled() || !!(max && this.rows().length >= max);
    }

    /** Every list change rebuilds the item forms from the current values, as the legacy draw() did. */
    private draw(items: Record<string, unknown>[]): void {
        this.rows.set(items.map((data) => ({ key: nextRowKey++, data })));
    }

    /** The current values of every item, read from its form. */
    private sync(): Record<string, unknown>[] {
        const forms = this.forms();
        return this.rows().map((r) => forms.find((f) => f.itemKey() === r.key)?.value() ?? r.data);
    }

    protected move(i: number, d: number): void {
        const items = this.sync();
        const [x] = items.splice(i, 1);
        items.splice(i + d, 0, x);
        this.draw(items);
        this.changed.emit();
    }

    protected remove(i: number): void {
        const items = this.sync();
        items.splice(i, 1);
        this.draw(items);
        this.changed.emit();
    }

    protected add(): void {
        const items = this.sync();
        items.push(Object.fromEntries((this.field().item ?? []).map((x) => [x.key, x.type === 'boolean' ? false : x.type === 'image' ? null : ''])));
        this.draw(items);
        this.changed.emit();
    }

    get(): Record<string, unknown>[] { return this.sync().map((x) => ({ ...x })); }
}

// ─── One control ───

const INPUT_TYPES = ['text', 'url', 'link', 'email', 'date'];

@Component({
    selector: 'adm-cms-control',
    host: { class: 'adm-host' },
    imports: [CmsRichText, CmsImageField, CmsListField],
    template: `@switch (kind) {
@case ('input') {<div #wrap class="adm-field"><label [for]="id">{{ field().label }}</label><input #ctl class="adm-input" [id]="id" [type]="inputType" [value]="initialText" [attr.maxlength]="field().max ? field().max! + 50 : null" [disabled]="disabled()" [required]="!!field().required" (input)="onText(ctl.value)">@if (inputHelp) {<small>{{ inputHelp }}</small>}@if (field().type === 'text' && field().max) {<small style="justify-self: end" [style.color]="length() > field().max! ? '#B42318' : ''">{{ length() }} / {{ field().max }}</small>}</div>}
@case ('textarea') {<div #wrap class="adm-field"><label [for]="id">{{ field().label }}</label><textarea #ctl class="adm-textarea" [id]="id" [value]="initialText" [disabled]="disabled()" [required]="!!field().required" (input)="onText(ctl.value)"></textarea>@if (field().help) {<small>{{ field().help }}</small>}@if (field().max) {<small style="justify-self: end" [style.color]="length() > field().max! ? '#B42318' : ''">{{ length() }} / {{ field().max }}</small>}</div>}
@case ('inline') {<div #wrap class="adm-field"><label [for]="id">{{ field().label }}</label><textarea #ctl class="adm-textarea" style="min-height: 72px" [id]="id" [value]="initialText" [disabled]="disabled()" (input)="onText(ctl.value)"></textarea>@if (field().help ?? inlineHelp; as help) {<small>{{ help }}</small>}</div>}
@case ('richtext') {<adm-cms-richtext #wrap [field]="field()" [value]="value()" [disabled]="disabled()" (changed)="changed.emit(undefined)" />}
@case ('boolean') {<div #wrap class="adm-field"><label class="adm-check"><input #ctl type="checkbox" [disabled]="disabled()" [checked]="initialChecked" (change)="changed.emit(ctl.checked)">{{ field().label }}</label>@if (field().help) {<small>{{ field().help }}</small>}</div>}
@case ('image') {<adm-cms-image #wrap [field]="field()" [value]="value()" [disabled]="disabled()" (changed)="changed.emit($event)" />}
@case ('list') {<adm-cms-list #wrap [field]="field()" [value]="value()" [disabled]="disabled()" (changed)="changed.emit(undefined)" />}
@default {<div class="adm-field"><label [for]="id">{{ field().label }}</label><input #ctl class="adm-input" [id]="id" [value]="initialText" [disabled]="disabled()"></div>}
}`,
})
export class CmsControl implements OnInit {
    readonly field = input.required<CmsFieldDef>();
    readonly value = input<unknown>(null);
    readonly disabled = input(false);
    readonly changed = output<unknown>();

    private readonly ctl = viewChild<ElementRef<HTMLInputElement | HTMLTextAreaElement>>('ctl');
    private readonly wrap = viewChild<string, ElementRef<HTMLElement>>('wrap', { read: ElementRef });
    private readonly rich = viewChild(CmsRichText);
    private readonly image = viewChild(CmsImageField);
    private readonly list = viewChild(CmsListField);

    protected readonly id = cmsFieldId();
    protected kind = 'default';
    protected inputType = 'text';
    protected inputHelp: string | null = null;
    protected initialText = '';
    protected initialChecked = false;
    protected readonly length = signal(0);
    protected readonly inlineHelp = 'Plain text. You may use <strong>bold</strong>, <em>italic</em> and <a href="https://…">links</a>; anything else is removed.';

    ngOnInit(): void {
        const f = this.field();
        const v = this.value();
        this.kind = INPUT_TYPES.includes(f.type) ? 'input' : ['textarea', 'inline', 'richtext', 'boolean', 'image', 'list'].includes(f.type) ? f.type : 'default';
        this.inputType = f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : f.type === 'url' ? 'url' : 'text';
        this.inputHelp = f.help ?? (f.type === 'url' ? 'Full https:// address. Leave empty to hide.' : f.type === 'link' ? 'A section link like #contact, a site path like /careers, or a full https:// address.' : null);
        this.initialText = String(v ?? '');
        this.initialChecked = !!v;
        this.length.set(this.initialText.length);
    }

    protected onText(v: string): void {
        this.length.set(v.length);
        this.changed.emit(v);
    }

    /** The control's current value, read back as the legacy getters did. */
    get(): unknown {
        switch (this.kind) {
            case 'richtext': return this.rich()?.get() ?? '';
            case 'image': return this.image()?.get() ?? null;
            case 'list': return this.list()?.get() ?? [];
            case 'boolean': return (this.ctl()?.nativeElement as HTMLInputElement | undefined)?.checked ?? false;
            default: return this.ctl()?.nativeElement.value ?? '';
        }
    }

    /** The element markError() highlights: the field wrapper (the input itself for unknown field types, as before). */
    wrapEl(): HTMLElement | null {
        if (this.kind === 'default') return this.ctl()?.nativeElement ?? null;
        const w = this.wrap()?.nativeElement ?? null;
        return w?.classList.contains('adm-field') ? w : (w?.querySelector<HTMLElement>('.adm-field') ?? null);
    }
}

// ─── The form ───

@Component({
    selector: 'adm-cms-form',
    host: { class: 'adm-host' },
    imports: [CmsControl],
    template: `<div #el class="adm-form">@for (f of fields(); track f.key) {<adm-cms-control [field]="f" [value]="values()[f.key]" [disabled]="disabled()" (changed)="changed.emit({ key: f.key, value: $event })" />}</div>`,
})
export class CmsForm {
    readonly fields = input.required<CmsFieldDef[]>();
    readonly values = input.required<Record<string, any>>();
    readonly disabled = input(false);
    /** Identifies the item this sub-form edits inside a list field. */
    readonly itemKey = input<number | null>(null);
    readonly changed = output<{ key: string; value: unknown }>();

    private readonly el = viewChild.required<ElementRef<HTMLElement>>('el');
    private readonly controls = viewChildren(CmsControl);

    value(): Record<string, unknown> {
        return Object.fromEntries(this.controls().map((c) => [c.field().key, c.get()]));
    }

    /** Highlights the field a server validation error points at (e.g. "items[2].title"), scrolls to it and focuses it. */
    markError(path: unknown): void {
        this.el().nativeElement.querySelectorAll('.adm-field--invalid').forEach((x) => x.classList.remove('adm-field--invalid'));
        const top = String(path ?? '').split(/[.[]/)[0];
        const w = this.controls().find((c) => c.field().key === top)?.wrapEl();
        if (w) {
            w.classList.add('adm-field--invalid');
            w.scrollIntoView({ block: 'center', behavior: 'smooth' });
            w.querySelector<HTMLElement>('input, textarea, [contenteditable]')?.focus();
        }
    }
}
