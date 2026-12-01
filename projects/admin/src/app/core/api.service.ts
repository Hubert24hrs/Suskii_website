import { Injectable } from '@angular/core';

export class ApiError extends Error {
    constructor(public status: number, public code: string, message: string, public details?: any) {
        super(message);
    }
}

export interface ApiOptions {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
    /** Return the raw Response (downloads). */
    raw?: boolean;
    signal?: AbortSignal;
}

/**
 * The admin API client: same-origin cookies, the per-session CSRF header on every state-changing
 * request, and a single handler for expired sessions. Mirrors the legacy admin/lib.js `api()`.
 */
@Injectable({ providedIn: 'root' })
export class Api {
    private csrf = '';
    private onUnauthorized: () => void = () => {};

    setCsrf(token: string | null | undefined): void { this.csrf = token || ''; }
    setUnauthorizedHandler(fn: () => void): void { this.onUnauthorized = fn; }

    async request<T = any>(path: string, opts: ApiOptions = {}): Promise<T> {
        const method = opts.method ?? 'GET';
        const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
        const init: RequestInit = { method, credentials: 'same-origin', headers, signal: opts.signal };
        if (method !== 'GET') headers['X-CSRF-Token'] = this.csrf;
        if (opts.body instanceof Blob || opts.body instanceof ArrayBuffer) init.body = opts.body;
        else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
        let res: Response;
        try {
            res = await fetch(path, init);
        } catch (e) {
            if ((e as Error).name === 'AbortError') throw e;
            throw new ApiError(0, 'network', 'Could not reach the server. Check your connection and try again.');
        }
        if (opts.raw) return res as unknown as T;
        const data = res.headers.get('content-type')?.includes('json') ? await res.json().catch(() => ({})) : {};
        if (!res.ok) {
            const err = (data as any).error ?? {};
            if (res.status === 401 && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/mfa')) this.onUnauthorized();
            throw new ApiError(res.status, err.code ?? 'error', err.message ?? `Request failed (${res.status})`, err.details);
        }
        return data as T;
    }

    get<T = any>(path: string, opts: Omit<ApiOptions, 'method' | 'body'> = {}): Promise<T> { return this.request<T>(path, opts); }
    post<T = any>(path: string, body?: unknown, opts: Omit<ApiOptions, 'method' | 'body'> = {}): Promise<T> { return this.request<T>(path, { ...opts, method: 'POST', body }); }
    put<T = any>(path: string, body?: unknown): Promise<T> { return this.request<T>(path, { method: 'PUT', body }); }
    patch<T = any>(path: string, body?: unknown): Promise<T> { return this.request<T>(path, { method: 'PATCH', body }); }
    delete<T = any>(path: string): Promise<T> { return this.request<T>(path, { method: 'DELETE' }); }
}
