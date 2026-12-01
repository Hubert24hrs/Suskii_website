import { type ApplicationConfig, inject, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding, withNavigationErrorHandler } from '@angular/router';
import { routes } from './app.routes';
import { AdminContext } from './core/context.service';

export const appConfig: ApplicationConfig = {
    providers: [
        provideBrowserGlobalErrorListeners(),
        // A page that fails to load shows an error banner in the content area (as the legacy admin did).
        provideRouter(routes, withComponentInputBinding(), withNavigationErrorHandler((e) => inject(AdminContext).onNavigationError(e))),
    ],
};
