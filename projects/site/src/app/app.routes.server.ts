import { RenderMode, type ServerRoute } from '@angular/ssr';
import generated from '../generated/site-data.json';

const data = generated as unknown as { news: { key: string }[]; jobs: { key: string }[] };

/** Every public page is pre-rendered to static HTML at build time; only the admin preview runs in the browser. */
export const serverRoutes: ServerRoute[] = [
    { path: '', renderMode: RenderMode.Prerender },
    { path: 'privacy.html', renderMode: RenderMode.Prerender },
    { path: 'terms.html', renderMode: RenderMode.Prerender },
    { path: '404.html', renderMode: RenderMode.Prerender },
    { path: 'news', renderMode: RenderMode.Prerender },
    { path: 'news/:slug', renderMode: RenderMode.Prerender, getPrerenderParams: async () => data.news.map((n) => ({ slug: n.key })) },
    { path: 'careers', renderMode: RenderMode.Prerender },
    { path: 'careers/:slug', renderMode: RenderMode.Prerender, getPrerenderParams: async () => data.jobs.map((j) => ({ slug: j.key })) },
    { path: '**', renderMode: RenderMode.Client },
];
