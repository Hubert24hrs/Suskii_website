import { computed, inject, Injectable, signal } from '@angular/core';
import { Api, ApiError } from './api.service';

export interface Me {
    user: { id: string; email: string; name: string; mfaEnabled: boolean };
    roles: string[];
    permissions: string[];
    platforms: string[];
    csrfToken: string;
    session: { expiresAt: string; idleExpiresAt: string };
    privileged: boolean;
    mfaEnrollmentRequired: boolean;
}

export type SessionStatus = 'unknown' | 'ok' | 'anonymous' | 'unavailable' | 'error';

/** The signed-in administrator. UI hints only: the server enforces every permission. */
@Injectable({ providedIn: 'root' })
export class Session {
    private readonly api = inject(Api);
    readonly me = signal<Me | null>(null);
    readonly status = signal<SessionStatus>('unknown');
    readonly signedIn = computed(() => !!this.me());

    can(perm: string): boolean { return !!this.me()?.permissions.includes(perm); }

    async load(): Promise<SessionStatus> {
        try {
            const me = await this.api.get<Me>('/api/auth/me');
            this.api.setCsrf(me.csrfToken);
            this.me.set(me);
            this.status.set('ok');
        } catch (e) {
            this.me.set(null);
            this.status.set(e instanceof ApiError && e.status === 503 ? 'unavailable' : e instanceof ApiError && e.status === 401 ? 'anonymous' : 'error');
        }
        return this.status();
    }

    clear(): void {
        this.me.set(null);
        this.status.set('anonymous');
    }

    async logout(): Promise<void> {
        try { await this.api.post('/api/auth/logout'); } catch { /* already signed out */ }
        this.clear();
    }
}
