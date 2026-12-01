import { afterNextRender, Component, DestroyRef, ElementRef, inject } from '@angular/core';
import { ContentService } from '../content/content.service';

/**
 * The homepage header: solid background on scroll, the desktop "Our Platforms" menu, the mobile
 * drawer and the active-section highlight. Same behaviour, timings and ARIA states as the legacy script.
 */
@Component({
    selector: 'header[app-site-header]',
    templateUrl: './site-header.html',
})
export class SiteHeader {
    protected readonly c = inject(ContentService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly cleanups: (() => void)[] = [];

    constructor() {
        inject(DestroyRef).onDestroy(() => this.cleanups.forEach((fn) => fn()));
        afterNextRender(() => {
            const desktop = window.matchMedia('(min-width: 1081px)');
            for (const init of [() => this.headerState(), () => this.platformsMenu(desktop), () => this.mobileNav(desktop), () => this.activeSection()]) {
                try { init(); } catch (err) { console.warn('[SUSKII] header behaviour failed:', err); }
            }
        });
    }

    private on<K extends keyof WindowEventMap>(target: Window | Document | Element | MediaQueryList, type: string, fn: (e: any) => void, opts?: AddEventListenerOptions | boolean): void {
        target.addEventListener(type, fn, opts);
        this.cleanups.push(() => target.removeEventListener(type, fn, opts));
    }

    private headerState(): void {
        if (this.host.classList.contains('site-header--solid')) return;
        const update = () => this.host.classList.toggle('is-scrolled', window.scrollY > 12);
        requestAnimationFrame(update);
        this.on(window, 'scroll', update, { passive: true });
    }

    private platformsMenu(desktop: MediaQueryList): void {
        const item = this.host.querySelector<HTMLElement>('.has-menu');
        if (!item) return;
        const trigger = item.querySelector<HTMLElement>('.primary-nav__trigger')!;
        const menu = item.querySelector<HTMLElement>('.mega-menu')!;
        let closeTimer: ReturnType<typeof setTimeout> | undefined;
        let openedByHover = false;
        const setOpen = (open: boolean) => {
            item.classList.toggle('is-open', open);
            trigger.setAttribute('aria-expanded', String(open));
            if (!open) openedByHover = false;
        };
        // A click right after hover-open should keep the menu open, not toggle it shut.
        this.on(trigger, 'click', () => {
            if (openedByHover) { openedByHover = false; return; }
            setOpen(trigger.getAttribute('aria-expanded') !== 'true');
        });
        this.on(item, 'mouseenter', () => {
            if (!desktop.matches) return;
            clearTimeout(closeTimer);
            if (!item.classList.contains('is-open')) openedByHover = true;
            setOpen(true);
        });
        this.on(item, 'mouseleave', () => { closeTimer = setTimeout(() => setOpen(false), 160); });
        this.on(item, 'focusout', (e: FocusEvent) => { if (!item.contains(e.relatedTarget as Node)) setOpen(false); });
        this.on(menu, 'click', (e: MouseEvent) => { if ((e.target as Element).closest('a')) setOpen(false); });
        this.on(document, 'keydown', (e: KeyboardEvent) => {
            if (e.key === 'Escape' && item.classList.contains('is-open')) { setOpen(false); trigger.focus(); }
        });
        this.on(document, 'click', (e: MouseEvent) => { if (!item.contains(e.target as Node)) setOpen(false); });
    }

    private mobileNav(desktop: MediaQueryList): void {
        const toggle = this.host.querySelector<HTMLElement>('.menu-toggle');
        const panel = this.host.querySelector<HTMLElement>('#mobile-nav');
        if (!toggle || !panel) return;
        const setOpen = (open: boolean) => {
            toggle.setAttribute('aria-expanded', String(open));
            toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
            panel.hidden = !open;
            this.host.classList.toggle('is-open', open);
            document.documentElement.style.overflow = open ? 'hidden' : '';
            if (open) panel.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });
        };
        this.on(toggle, 'click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
        this.on(panel, 'click', (e: MouseEvent) => { if ((e.target as Element).closest('a')) setOpen(false); });
        this.on(document, 'keydown', (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !panel.hidden) { setOpen(false); toggle.focus(); }
        });
        this.on(desktop, 'change', (e: MediaQueryListEvent) => { if (e.matches) setOpen(false); });
    }

    private activeSection(): void {
        const links = Array.from(this.host.querySelectorAll<HTMLAnchorElement>('.primary-nav__link[href^="#"]'));
        if (!links.length || typeof IntersectionObserver === 'undefined') return;
        const byId = new Map(links.map((link) => [link.getAttribute('href')!.slice(1), link]));
        const trigger = this.host.querySelector('.primary-nav__trigger');
        // Every top-level section is observed, so sections without a nav link clear the highlight.
        const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const id = entry.target.id;
                links.forEach((link) => link.classList.toggle('is-active', link === byId.get(id)));
                trigger?.classList.toggle('is-active', id === 'platforms');
            }
        }, { rootMargin: '-45% 0px -50% 0px' });
        document.querySelectorAll('main > section[id]').forEach((section) => observer.observe(section));
        this.cleanups.push(() => observer.disconnect());
    }
}
