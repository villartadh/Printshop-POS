import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../../services/apiClient.ts';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import {
  computeDailyRevenueSeries,
  type DailyRevenuePoint,
} from '../../shared/financeModel.ts';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import type { TaxAndCurrencyConfig, Transaction } from '../../shared/types.ts';
import { Button } from '../ui/Primitives.tsx';

export interface FinancialDashboardApiResponse {
  transactions: Transaction[];
  windowDays?: number;
  totalCount?: number;
  serverTime?: string;
}

export interface FinancialDashboardProps {
  taxCurrency?: TaxAndCurrencyConfig;
  onOpenPos?: () => void;
  nowMs?: number;
  title?: string;
}

interface FinancialTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload: DailyRevenuePoint;
  }>;
  taxCurrency: TaxAndCurrencyConfig;
}

const FinancialChartTooltip: React.FC<FinancialTooltipProps> = ({
  active,
  payload,
  taxCurrency,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div
      style={{ borderRadius: 'var(--pos-radius)' }}
      className="px-3.5 py-2.5 border border-[var(--pos-border)] bg-[var(--pos-surface)] shadow-md text-xs min-w-[210px]"
    >
      <div className="font-semibold text-[var(--pos-text)] border-b border-[var(--pos-border)] pb-1.5 mb-2 flex items-center justify-between gap-3">
        <span>{point.label}</span>
        <span className="font-mono-num text-[11px] font-normal text-[var(--pos-text-muted)]">
          {point.date}
        </span>
      </div>

      <div className="space-y-1 font-mono-num">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 font-sans text-[var(--pos-text-muted)]">
            <span className="w-2 h-2 rounded-[2px] bg-[#0D9488] shrink-0" />
            Daily Revenue
          </span>
          <span className="font-semibold text-[var(--pos-text)]">
            {formatCurrency(point.revenue, taxCurrency)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 font-sans text-[var(--pos-text-muted)]">
            <span className="w-2 h-2 rounded-[2px] bg-[#2563EB] shrink-0" />
            Cash Collected
          </span>
          <span className="text-[var(--pos-text)]">
            {formatCurrency(point.cashReceived, taxCurrency)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 font-sans text-[var(--pos-text-muted)]">
            <span className="w-2 h-2 rounded-[2px] bg-[#D97706] shrink-0" />
            7-Day Avg
          </span>
          <span className="text-[var(--pos-text-muted)]">
            {formatCurrency(point.rollingAvg7d, taxCurrency)}
          </span>
        </div>
      </div>

      <div className="mt-2 pt-1.5 border-t border-[var(--pos-border)] flex items-center justify-between text-[11px] text-[var(--pos-text-muted)] font-mono-num">
        <span>
          {point.orderCount} {point.orderCount === 1 ? 'order' : 'orders'}
        </span>
        <span>
          {point.orderCount > 0
            ? `Avg ${formatCurrency(point.avgOrderValue, taxCurrency)}`
            : 'No orders'}
        </span>
      </div>
    </div>
  );
};

function formatCompactAxisCurrency(value: number, symbol: string): string {
  if (!Number.isFinite(value) || value === 0) return `${symbol}0`;
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${symbol}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${symbol}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}${symbol}${Math.round(abs)}`;
}

export const FinancialDashboard: React.FC<FinancialDashboardProps> = ({
  taxCurrency = DEFAULT_SETTINGS.taxAndCurrency,
  onOpenPos,
  nowMs,
  title = 'Financial Dashboard — 30-Day Revenue Trend',
}) => {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRollingAvg, setShowRollingAvg] = useState(true);
  const [showCashCollected, setShowCashCollected] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const fetchTransactions = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const response = await apiRequest<FinancialDashboardApiResponse>(
        '/api/transactions?days=30&type=sale',
      );
      setTransactions(Array.isArray(response?.transactions) ? response.transactions : []);
      setLastSyncedAt(response?.serverTime || new Date().toISOString());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to fetch 30-day transaction history.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchTransactions(false);
  }, [fetchTransactions]);

  const summary = useMemo(
    () =>
      computeDailyRevenueSeries({
        transactions,
        days: 30,
        nowMs,
      }),
    [transactions, nowMs],
  );

  const hasActivity = summary.totalRevenue > 0 || summary.totalOrders > 0;

  return (
    <section
      aria-label="Financial Dashboard 30-Day Line Chart"
      data-testid="financial-dashboard"
      className="space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--pos-text)]">{title}</h2>
          <p className="text-xs text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            {summary.days.length} days · {summary.activeSalesDays} active sales{' '}
            {summary.activeSalesDays === 1 ? 'day' : 'days'} · {summary.totalOrders}{' '}
            {summary.totalOrders === 1 ? 'order' : 'orders'}
            {lastSyncedAt
              ? ` · Synced ${new Date(lastSyncedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : ''}
          </p>
        </div>

        <div className="print-hidden flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowRollingAvg((prev) => !prev)}
            aria-pressed={showRollingAvg}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showRollingAvg
                ? 'border-[#D97706]/40 bg-[#D97706]/10 text-[#B45309] dark:text-[#FBBF24]'
                : 'border-[var(--pos-border)] bg-[var(--pos-surface)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            7-Day Avg
          </button>

          <button
            type="button"
            onClick={() => setShowCashCollected((prev) => !prev)}
            aria-pressed={showCashCollected}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showCashCollected
                ? 'border-[#2563EB]/40 bg-[#2563EB]/10 text-[#1D4ED8] dark:text-[#60A5FA]'
                : 'border-[var(--pos-border)] bg-[var(--pos-surface)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            Cash Collected
          </button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchTransactions(true)}
            disabled={loading || refreshing}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </Button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
          <div className="text-xs text-[var(--pos-text-muted)]">30-Day Revenue</div>
          <div
            className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5"
            data-testid="financial-total-revenue"
          >
            {formatCurrency(summary.totalRevenue, taxCurrency)}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            {summary.growthPercent === null
              ? 'Trailing 30-day window'
              : `${summary.growthPercent > 0 ? '+' : ''}${summary.growthPercent}% vs prior 15d`}
          </div>
        </div>

        <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
          <div className="text-xs text-[var(--pos-text-muted)]">Daily Avg Revenue</div>
          <div
            className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5"
            data-testid="financial-avg-revenue"
          >
            {formatCurrency(summary.averageDailyRevenue, taxCurrency)}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            Cash: {formatCurrency(summary.totalCashReceived, taxCurrency)}
          </div>
        </div>

        <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
          <div className="text-xs text-[var(--pos-text-muted)]">Peak Day Revenue</div>
          <div
            className="text-base font-bold font-mono-num text-[#0D9488] mt-0.5"
            data-testid="financial-peak-revenue"
          >
            {summary.peakDay
              ? formatCurrency(summary.peakDay.revenue, taxCurrency)
              : formatCurrency(0, taxCurrency)}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            {summary.peakDay ? summary.peakDay.label : 'No sales recorded'}
          </div>
        </div>

        <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
          <div className="text-xs text-[var(--pos-text-muted)]">Completed Sales (30D)</div>
          <div
            className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5"
            data-testid="financial-total-orders"
          >
            {summary.totalOrders}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            {summary.activeSalesDays} active{' '}
            {summary.activeSalesDays === 1 ? 'day' : 'days'}
          </div>
        </div>
      </div>

      {/* Chart / State Body */}
      {loading ? (
        <div
          data-testid="financial-dashboard-loading"
          className="h-[280px] rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/40 p-4 flex flex-col justify-between animate-pulse"
        >
          <div className="h-3 w-40 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="flex-1 flex items-end gap-2 py-4">
            <div className="w-full h-3/4 rounded bg-slate-200/70 dark:bg-slate-800/70" />
          </div>
          <div className="h-3 w-full rounded bg-slate-200 dark:bg-slate-700" />
        </div>
      ) : error ? (
        <div
          role="alert"
          className="py-8 px-4 text-center rounded-lg border border-[var(--pos-error)]/30 bg-[var(--pos-error)]/[0.06] space-y-2.5"
        >
          <p className="text-sm font-medium text-[var(--pos-error)]">
            Failed to load 30-day transaction data
          </p>
          <p className="text-xs text-[var(--pos-text-muted)] max-w-md mx-auto">{error}</p>
          <div>
            <Button size="sm" variant="outline" onClick={() => void fetchTransactions(false)}>
              Retry
            </Button>
          </div>
        </div>
      ) : !hasActivity ? (
        <div className="py-10 px-4 text-center rounded-lg border border-dashed border-[var(--pos-border)] space-y-2">
          <p className="text-sm font-medium text-[var(--pos-text)]">
            No transactions recorded in the last 30 days
          </p>
          <p className="text-xs text-[var(--pos-text-muted)] max-w-md mx-auto">
            Completed POS transactions fetched from the API will render here as a 30-day revenue
            line chart.
          </p>
          {onOpenPos && (
            <div className="pt-1">
              <Button size="sm" onClick={onOpenPos}>
                Record First Sale
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="w-full h-[280px] min-w-0" data-testid="financial-dashboard-chart">
            <ResponsiveContainer width="100%" height={280} minWidth={240}>
              <LineChart
                data={summary.days}
                margin={{ top: 10, right: 16, left: 2, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="var(--pos-border)"
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: 'var(--pos-text-muted)' }}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--pos-border)' }}
                  interval={4}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: 'var(--pos-text-muted)' }}
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tickFormatter={(v: number) =>
                    formatCompactAxisCurrency(v, taxCurrency.currencySymbol)
                  }
                />
                <Tooltip content={<FinancialChartTooltip taxCurrency={taxCurrency} />} />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  name="Daily Revenue"
                  stroke="#0D9488"
                  strokeWidth={2.5}
                  dot={{ r: 2.5, fill: '#0D9488', strokeWidth: 0 }}
                  activeDot={{ r: 5, fill: '#0D9488', stroke: '#FFFFFF', strokeWidth: 2 }}
                />
                {showRollingAvg && (
                  <Line
                    type="monotone"
                    dataKey="rollingAvg7d"
                    name="7-Day Moving Avg"
                    stroke="#D97706"
                    strokeWidth={1.75}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                )}
                {showCashCollected && (
                  <Line
                    type="monotone"
                    dataKey="cashReceived"
                    name="Cash Collected"
                    stroke="#2563EB"
                    strokeWidth={1.75}
                    dot={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--pos-text-muted)] pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#0D9488]" />
                Daily Revenue
              </span>
              {showRollingAvg && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 border-t-2 border-dashed border-[#D97706]" />
                  7-Day Moving Avg
                </span>
              )}
              {showCashCollected && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#2563EB]" />
                  Cash Collected
                </span>
              )}
            </div>
            <span className="font-mono-num">GET /api/transactions?days=30&amp;type=sale</span>
          </div>
        </div>
      )}
    </section>
  );
};
