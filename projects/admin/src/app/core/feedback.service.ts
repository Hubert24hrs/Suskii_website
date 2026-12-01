import { Injectable, signal } from '@angular/core';

export type ToastKind = 'info' | 'ok' | 'error';
export interface Toast { id: number; message: string; kind: ToastKind }

/** Toast messages (rendered by <adm-toasts> in the root component). */
@Injectable({ providedIn: 'root' })
export class Toasts {
    readonly items = signal<Toast[]>([]);
    private next = 1;

    show(message: string, kind: ToastKind = 'info', ms = 4200): void {
        const t = { id: this.next++, message, kind };
        this.items.update((list) => [...list, t]);
        setTimeout(() => this.items.update((list) => list.filter((x) => x.id !== t.id)), ms);
    }
}

export interface ConfirmOptions {
    title: string;
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    /** The user must type this text to confirm (destructive actions). */
    requireText?: string;
}
export interface PromptOptions {
    title: string;
    message: string;
    label?: string;
    confirmLabel?: string;
    maxlength?: number;
}
interface Pending<T> { opts: T; resolve: (v: any) => void }

/** Promise-based confirm and note dialogs (rendered by <adm-dialogs> in the root component). */
@Injectable({ providedIn: 'root' })
export class Dialogs {
    readonly confirmState = signal<Pending<ConfirmOptions> | null>(null);
    readonly promptState = signal<Pending<PromptOptions> | null>(null);

    confirm(opts: ConfirmOptions): Promise<boolean> {
        return new Promise((resolve) => this.confirmState.set({ opts, resolve }));
    }

    /** Asks for a short optional note; resolves null when cancelled. */
    prompt(opts: PromptOptions): Promise<string | null> {
        return new Promise((resolve) => this.promptState.set({ opts, resolve }));
    }
}
