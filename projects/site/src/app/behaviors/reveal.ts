import { afterNextRender, Directive, ElementRef, inject, Injectable, OnDestroy } from '@angular/core';

const STAGGER_GROUPS = ['bento', 'about__pillars', 'contact__grid'];

/** One shared observer for every .reveal element, with the same safety net as the legacy script. */
@Injectable({ providedIn: 'root' })
export class RevealService {
    private observer?: IntersectionObserver;
    private alive = false;
    private readonly pending = new Set<Element>();
    private fallbackArmed = false;

    observe(el: Element): void {
        if (typeof IntersectionObserver === 'undefined') { el.classList.add('is-visible'); return; }
        this.observer ??= new IntersectionObserver((entries) => {
            this.alive = true;
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                entry.target.classList.add('is-visible');
                this.observer!.unobserve(entry.target);
                this.pending.delete(entry.target);
            }
        }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
        this.pending.add(el);
        this.observer.observe(el);
        // Some in-app browsers never deliver observer callbacks; never leave content invisible.
        if (!this.fallbackArmed) {
            this.fallbackArmed = true;
            setTimeout(() => { if (!this.alive) this.pending.forEach((p) => p.classList.add('is-visible')); }, 1500);
        }
    }

    unobserve(el: Element): void {
        this.observer?.unobserve(el);
        this.pending.delete(el);
    }
}

/** Scroll reveal for every element with the .reveal class (same thresholds and stagger as before). */
@Directive({ selector: '.reveal' })
export class Reveal implements OnDestroy {
    private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly reveal = inject(RevealService);

    constructor() {
        afterNextRender(() => {
            const parent = this.el.parentElement;
            if (parent && STAGGER_GROUPS.some((c) => parent.classList.contains(c))) {
                const siblings = Array.from(parent.children).filter((c) => c.classList.contains('reveal'));
                this.el.style.setProperty('--d', `${siblings.indexOf(this.el) * 0.08}s`);
            }
            this.reveal.observe(this.el);
        });
    }

    ngOnDestroy(): void { this.reveal.unobserve(this.el); }
}
