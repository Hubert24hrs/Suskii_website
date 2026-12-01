/** Formatting helpers, unchanged in behaviour from the legacy admin (admin/lib.js). */

const EXP: Record<string, number> = { RWF: 0, UGX: 0, XOF: 0, XAF: 0, JPY: 0, KRW: 0 };
export const exponent = (c: string): number => EXP[c] ?? 2;

/** Formats minor units in their own currency (never converted). */
export function money(minor: number | null | undefined, currency: string | null | undefined): string {
    if (minor === null || minor === undefined || !currency) return '—';
    const major = minor / 10 ** exponent(currency);
    try {
        return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: exponent(currency), minimumFractionDigits: 0 }).format(major);
    } catch {
        return `${currency} ${major.toLocaleString('en-GB')}`;
    }
}

export function compactMoney(minor: number, currency: string): string {
    const major = minor / 10 ** exponent(currency);
    try {
        return new Intl.NumberFormat('en-GB', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(major);
    } catch {
        return `${currency} ${major.toLocaleString('en-GB')}`;
    }
}

export const num = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-GB'));
export const pct = (a: number, b: number): string => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');

export function dateTime(v: unknown): string {
    if (!v) return '—';
    const d = new Date(v as string);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function dateOnly(v: unknown): string {
    if (!v) return '—';
    const d = new Date(v as string);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function ago(v: unknown): string {
    if (!v) return 'never';
    const s = Math.round((Date.now() - new Date(v as string).getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
}

export const label = (s: unknown): string => String(s ?? '').replace(/_/g, ' ');

export type PlatformId = 'marketplace' | 'errands' | 'travel_tour';
export const PLATFORM_LABEL: Record<string, string> = { marketplace: 'Marketplace', errands: 'Errands', travel_tour: 'Travel & Tours' };
export const PLATFORM_COLOR: Record<string, string> = { marketplace: '#E8461E', errands: '#0E9F8E', travel_tour: '#4F46E5' };
export const PLATFORM_TILE: Record<string, string> = { marketplace: 'market', errands: 'errands', travel_tour: 'travel' };
export const STATE_LABEL: Record<string, string> = {
    not_configured: 'Not Configured', disconnected: 'Disconnected', connecting: 'Connecting', connected: 'Connected',
    degraded: 'Degraded', sync_failed: 'Synchronization Failed', demo: 'Demo Mode',
};

export interface CsvColumn<T = any> { label: string; key?: string; csv?: (row: T) => unknown }

/** Downloads rows as CSV, guarding against spreadsheet formula injection. */
export function downloadCsv<T>(filename: string, columns: CsvColumn<T>[], rows: T[]): void {
    const escCell = (v: unknown) => {
        let s = String(v ?? '');
        if (/^[=+\-@]/.test(s)) s = `'${s}`;
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const cell = (c: CsvColumn<T>, r: T) => (c.csv ? c.csv(r) : c.key ? (r as Record<string, unknown>)[c.key] : '');
    const csv = [columns.map((c) => escCell(c.label)).join(','), ...rows.map((r) => columns.map((c) => escCell(cell(c, r))).join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function initials(name: string): string {
    return name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
}
