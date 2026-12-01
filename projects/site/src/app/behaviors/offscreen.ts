import { afterNextRender, Directive, ElementRef, inject, OnDestroy } from '@angular/core';

/**
 * Pauses decorative animations that are off-screen (saves battery and main-thread work).
 * Same targets as the legacy script: .hero__visual, .eco-stack, .device-stage, .bento__visual and
 * the Marketplace .platform__meta.
 */
@Directive({ selector: '.hero__visual, .eco-stack, .device-stage, .bento__visual, .platform__meta' })
export class OffscreenPause implements OnDestroy {
    private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private observer?: IntersectionObserver;

    constructor() {
        afterNextRender(() => {
            if (typeof IntersectionObserver === 'undefined') return;
            if (this.el.classList.contains('platform__meta') && !this.el.closest('.platform--market')) return;
            this.observer = new IntersectionObserver((entries) => {
                for (const entry of entries) entry.target.classList.toggle('is-offscreen', !entry.isIntersecting);
            }, { rootMargin: '100px 0px' });
            this.observer.observe(this.el);
        });
    }

    ngOnDestroy(): void { this.observer?.disconnect(); }
}
