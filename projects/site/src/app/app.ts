import { afterNextRender, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
    selector: 'app-root',
    imports: [RouterOutlet],
    template: '<router-outlet />',
})
export class App {
    constructor() {
        // Sections use content-visibility: auto, so their heights are estimates until rendered.
        // Rendering them all before an in-page jump makes #anchor links land on the exact spot.
        afterNextRender(() => {
            const renderAll = () => document.documentElement.classList.add('cv-done');
            if (location.hash.length > 1) renderAll();
            document.addEventListener('click', (e) => {
                const link = (e.target as Element | null)?.closest?.('a[href^="#"]');
                if (link && link.getAttribute('href')!.length > 1) renderAll();
            }, true);
            window.addEventListener('hashchange', renderAll);
        });
    }
}
