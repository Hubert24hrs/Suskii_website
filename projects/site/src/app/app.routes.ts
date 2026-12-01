import type { Routes } from '@angular/router';
import { HomePage } from './home/home.page';
import { PrivacyPage } from './pages/privacy.page';
import { TermsPage } from './pages/terms.page';
import { NotFoundPage } from './pages/not-found.page';
import { ArticlePage, CareersIndexPage, JobPage, NewsIndexPage } from './news/news.pages';
import { PreviewPage } from './preview/preview.page';

/** Same URLs as the legacy static site. */
export const routes: Routes = [
    { path: '', component: HomePage, pathMatch: 'full' },
    { path: 'index.html', component: HomePage },
    { path: 'privacy.html', component: PrivacyPage },
    { path: 'terms.html', component: TermsPage },
    { path: '404.html', component: NotFoundPage },
    { path: 'news', component: NewsIndexPage },
    { path: 'news/:slug', component: ArticlePage },
    { path: 'careers', component: CareersIndexPage },
    { path: 'careers/:slug', component: JobPage },
    { path: 'cms-preview/:id', component: PreviewPage },
    { path: '**', component: NotFoundPage },
];
