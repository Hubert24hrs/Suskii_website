import { inject, provideAppInitializer } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { AdminRoot } from './app/app';
import { appConfig } from './app/app.config';
import { Api } from './app/core/api.service';
import { Toasts } from './app/core/feedback.service';
import { Session } from './app/core/session.service';

bootstrapApplication(AdminRoot, {
    ...appConfig,
    providers: [
        ...appConfig.providers,
        // An expired session anywhere sends the user back to sign-in, keeping where they were.
        provideAppInitializer(() => {
            const api = inject(Api);
            const session = inject(Session);
            const toasts = inject(Toasts);
            const router = inject(Router);
            api.setUnauthorizedHandler(() => {
                if (!session.me()) return;
                session.clear();
                toasts.show('Your session has expired. Please sign in again.', 'error');
                void router.navigateByUrl(`/login?next=${encodeURIComponent(`/admin${router.url}`)}`, { replaceUrl: true });
            });
        }),
    ],
}).catch((err) => console.error(err));
