/** Response of GET /api/overview (server/routes/data.ts), shared by the Overview, Analytics and Financial Reports pages. */
import type { Scope } from '../ui/ops';

/** Minor units per currency. Never converted or summed across currencies. */
export type MoneyMap = Record<string, number>;

export interface OverviewMetrics {
    totalUsers: number;
    newUsers: number;
    totalTransactions: number;
    completedTransactions: number;
    failedTransactions: number;
    pendingPayments: number;
    refunds: number;
    marketplaceOrders: number;
    activeErrands: number;
    errandRequests: number;
    travelBookings: number;
    pendingDisputes: number;
    /** null without finance.read. */
    grossTransactionValue: MoneyMap | null;
    platformRevenue: MoneyMap | null;
    refundAmount: MoneyMap | null;
    commissions: MoneyMap | null;
    pendingPaymentsAmount: MoneyMap | null;
    [key: string]: number | MoneyMap | null;
}

export type DayRow = { day: string } & Record<string, number | string>;

export interface PlatformComparison { platform: string; transactions: number; completed: number; gtv: MoneyMap; revenue: MoneyMap }

export interface OverviewCharts {
    transactionTrend: DayRow[];
    /** null without finance.read. */
    revenueTrend: Record<string, { day: string; value: number }[]> | null;
    platformComparison: PlatformComparison[];
    userGrowth: DayRow[];
    ordersAndBookings: { day: string; orders: number; errands: number; bookings: number }[];
    statusDistribution: { status: string; count: number }[];
    /** null without finance.read. */
    revenueContribution: Record<string, { platform: string; value: number }[]> | null;
}

export interface OverviewData {
    range: { from: string; to: string; preset: string; timezone: string };
    scope: Scope;
    metrics: OverviewMetrics;
    charts: OverviewCharts;
    currencies: string[];
    generatedAt: string;
}

/** Day-row value as a number (0 when missing), like the legacy `d[p] ?? 0`. */
export const dayValue = (row: DayRow, key: string): number => (row[key] as number | undefined) ?? 0;
