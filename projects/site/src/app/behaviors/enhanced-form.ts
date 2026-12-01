import { afterNextRender, Directive, ElementRef, inject } from '@angular/core';

/**
 * Contact and job-application forms: progressive enhancement over a normal form post.
 * Without JavaScript the form still posts and the server redirects back with ?inquiry= / ?application=.
 */
@Directive({ selector: 'form[app-enhanced-form]' })
export class EnhancedForm {
    private readonly form = inject<ElementRef<HTMLFormElement>>(ElementRef).nativeElement;

    constructor() {
        afterNextRender(() => this.init());
    }

    private init(): void {
        const form = this.form;
        const params = new URLSearchParams(location.search);
        const status = form.querySelector<HTMLElement>('.contact-form__status');
        const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
        const isApply = form.hasAttribute('data-apply-form');
        const show = (text: string, kind?: 'ok' | 'error') => {
            if (!status) return;
            status.textContent = text;
            status.classList.toggle('is-ok', kind === 'ok');
            status.classList.toggle('is-error', kind === 'error');
        };
        const outcome = params.get(isApply ? 'application' : 'inquiry');
        if (outcome === 'sent') show(isApply ? 'Thank you. Your application has been received.' : 'Thank you. Your message has been sent and our team will reply by email.', 'ok');
        if (outcome === 'error') show('Sorry, that could not be sent. Please check the form and try again.', 'error');

        form.addEventListener('submit', async (e) => {
            if (!window.fetch) return;
            e.preventDefault();
            form.querySelectorAll('.field.is-invalid').forEach((f) => f.classList.remove('is-invalid'));
            const invalid = Array.from(form.querySelectorAll<HTMLInputElement>('input, textarea, select'))
                .filter((el) => !el.closest('.contact-form__trap') && !el.checkValidity());
            if (invalid.length) {
                invalid.forEach((el) => el.closest('.field')?.classList.add('is-invalid'));
                show('Please complete the highlighted fields.', 'error');
                invalid[0].focus();
                return;
            }
            const file = form.querySelector<HTMLInputElement>('input[type="file"]')?.files?.[0];
            if (file && file.size > 4 * 1024 * 1024) { show('Your CV must be 4 MB or smaller.', 'error'); return; }
            if (button) button.disabled = true;
            show(isApply ? 'Uploading your application…' : 'Sending…');
            try {
                const body = isApply ? new FormData(form) : JSON.stringify(Object.fromEntries(new FormData(form)));
                const res = await fetch(form.action, {
                    method: 'POST', body, credentials: 'omit',
                    headers: isApply ? { Accept: 'application/json' } : { 'Content-Type': 'application/json', Accept: 'application/json' },
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data?.error?.message || 'Sorry, that could not be sent. Please try again.');
                form.reset();
                show(data.message || 'Thank you. We have received your message.', 'ok');
            } catch (err) {
                show((err as Error).message || 'Sorry, that could not be sent. Please try again.', 'error');
            } finally {
                if (button) button.disabled = false;
            }
        });
    }
}
