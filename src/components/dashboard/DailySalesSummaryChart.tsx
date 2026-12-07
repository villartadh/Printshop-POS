import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import {
  computeSevenDaySalesSummary,
  type SevenDaySalesDayPoint,
} from '../../shared/financeModel.ts';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import type {
  ExpenseRecord,
  TaxAndCurrencyConfig,
  Transaction,
} from '../../shared/types.ts';
import { Button, Card } from '../ui/Primitives.tsx';

export type DailySalesChartMode = 'area' | 'bar';

export interface DailySalesSummaryChartProps {
  transactions: Transaction[];
  expenses?: ExpenseRecord[];
  taxCurrency?: TaxAndCurrencyConfig;
  nowMs?: number;
  canViewAnalytics?: boolean;
  onOpenPos?: () => void;
  className?: string;
}

function formatCompactCurrency(value: number, symbol: string): string {
  if (!Number.isFinite(value) || value === 0) return `${symbol}0`;
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${symbol}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${symbol}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}${symbol}${Math.round(abs)}`;
}

interface DailySummaryTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: SevenDaySalesDayPoint }>;
  taxCurrency: TaxAndCurrencyConfig;
}

const DailySummaryTooltip: React.FC<DailySummaryTooltipProps> = ({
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
      className="px-3.5 py-2.5 border border-[var(--pos-border)] bg-[var(--pos-surface)] shadow-md text-xs min-w-[205px]"
    >
      <div className="flex items-center justify-between gap-3 pb-1.5 mb-2 border-b border-[var(--pos-border)]">
        <span className="font-semibold text-[var(--pos-text)]">
          {point.weekday} · {point.label}
        </span>
        <span className="font-mono-num text-[11px] text-[var(--pos-text-muted)]">
          {point.date}
        </span>
      </div>

      <div className="space-y-1 font-mono-num">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 font-sans text-[var(--pos-text-muted)]">
            <span
              className="w-2 h-2 rounded-[2px] shrink-0"
              style={{ backgroundColor: 'var(--pos-primary)' }}
            />
            Revenue
          </span>
          <span className="font-semibold text-[var(--pos-text)]">
            {formatCurrency(point.revenue, taxCurrency)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 font-sans text-[var(--pos-text-muted)]">
            <span
              className="w-2 h-2 rounded-[2px] shrink-0"
              style={{ backgroundColor: 'var(--pos-info)' }}
            />
            Collected
          </span>
          <span className="text-[var(--pos-text)]">
            {formatCurrency(point.cashReceived, taxCurrency)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 font-sans text-[var(--pos-text-muted)]">
            <span className="w-2 h-2 rounded-[2px] bg-[#D97706] shrink-0" />
            Trailing Avg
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

export const DailySalesSummaryChart: React.FC<DailySalesSummaryChartProps> = ({
  transactions,
  expenses = [],
  taxCurrency = DEFAULT_SETTINGS.taxAndCurrency,
  nowMs,
  canViewAnalytics = true,
  onOpenPos,
  className = '',
}) => {
  const [chartMode, setChartMode] = useState<DailySalesChartMode>('area');

  const summary = useMemo(
    () =>
      computeSevenDaySalesSummary({
        transactions,
        expenses,
        nowMs,
      }),
    [transactions, expenses, nowMs],
  );

  if (!canViewAnalytics) {
    return (
      <Card data-testid="daily-sales-summary-widget" className={className}>
        <div className="py-8 px-4 text-center space-y-1.5">
          <h2 className="text-sm font-semibold text-[var(--pos-text)]">
            Daily Sales Summary (Last 7 Days)
          </h2>
          <p className="text-xs text-[var(--pos-text-muted)] max-w-md mx-auto">
            Your staff role does not include View Analytics access. Ask an owner or manager to
            enable sales analytics visibility.
          </p>
        </div>
      </Card>
    );
  }

  const hasActivity = summary.totalRevenue > 0 || summary.totalOrders > 0;
  const deltaText =
    summary.growthPercent === null
      ? `${summary.activeSalesDays}/7 active days`
      : `${summary.growthPercent > 0 ? '+' : ''}${summary.growthPercent}% vs prior half`;
  const deltaToneClass =
    summary.growthPercent === null
      ? 'text-[var(--pos-text-muted)]'
      : summary.growthPercent > 0
        ? 'text-[#16A34A]'
        : summary.growthPercent < 0
          ? 'text-[#DC2626]'
          : 'text-[var(--pos-text-muted)]';

  return (
    <Card
      data-testid="daily-sales-summary-widget"
      className={`flex flex-col justify-between space-y-4 ${className}`}
    >
      {/* Header & Chart View Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--pos-text)]">
            Daily Sales Summary (Last 7 Days)
          </h2>
          <p className="text-xs text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            {summary.totalOrders} {summary.totalOrders === 1 ? 'order' : 'orders'} ·{' '}
            {summary.activeSalesDays} active{' '}
            {summary.activeSalesDays === 1 ? 'day' : 'days'} · Collected{' '}
            {formatCurrency(summary.totalCashReceived, taxCurrency)}
          </p>
        </div>

        <div
          role="group"
          aria-label="Daily sales chart mode"
          className="print-hidden flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0"
        >
          <button
            type="button"
            onClick={() => setChartMode('area')}
            aria-pressed={chartMode === 'area'}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              chartMode === 'area'
                ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            Trend
          </button>
          <button
            type="button"
            onClick={() => setChartMode('bar')}
            aria-pressed={chartMode === 'bar'}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              chartMode === 'bar'
                ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            Bars
          </button>
        </div>
      </div>

      {/* Inline Metric Strip (Single-Elevation, Zero Nested Borders) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-2.5 border-y border-[var(--pos-border)]">
        <div>
          <div className="text-[11px] text-[var(--pos-text-muted)]">7-Day Revenue</div>
          <div
            data-testid="daily-sales-7d-total"
            className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5"
          >
            {formatCurrency(summary.totalRevenue, taxCurrency)}
          </div>
          <div className={`text-[11px] font-mono-num mt-0.5 ${deltaToneClass}`}>
            {deltaText}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-[var(--pos-text-muted)]">Daily Average</div>
          <div
            data-testid="daily-sales-7d-avg"
            className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5"
          >
            {formatCurrency(summary.averageDailyRevenue, taxCurrency)}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] font-mono-num mt-0.5">
            Avg ticket {formatCurrency(summary.averageOrderValue, taxCurrency)}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-[var(--pos-text-muted)]">Peak Day</div>
          <div
            data-testid="daily-sales-7d-peak"
            className="text-base font-bold font-mono-num text-[var(--pos-accent-text)] mt-0.5"
          >
            {summary.peakDay
              ? formatCurrency(summary.peakDay.revenue, taxCurrency)
              : formatCurrency(0, taxCurrency)}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] font-mono-num mt-0.5 truncate">
            {summary.peakDay
              ? `${summary.peakDay.weekday} · ${summary.peakDay.label}`
              : 'No sales yet'}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-[var(--pos-text-muted)]">Today</div>
          <div
            data-testid="daily-sales-7d-today"
            className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5"
          >
            {formatCurrency(summary.todayRevenue, taxCurrency)}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] font-mono-num mt-0.5">
            {summary.todayOrders} {summary.todayOrders === 1 ? 'order' : 'orders'} today
          </div>
        </div>
      </div>

      {/* Chart Area */}
      {!hasActivity ? (
        <div
          data-testid="daily-sales-7d-empty"
          className="py-10 px-4 text-center space-y-2"
        >
          <p className="text-sm font-medium text-[var(--pos-text)]">
            No completed sales in the last 7 days
          </p>
          <p className="text-xs text-[var(--pos-text-muted)] max-w-sm mx-auto">
            Daily revenue trends appear here automatically as orders are paid in POS.
          </p>
          {onOpenPos && (
            <div className="pt-1">
              <Button size="sm" onClick={onOpenPos}>
                Record First Sale
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div
            className="w-full h-[248px] min-w-0"
            data-testid="daily-sales-7d-chart"
          >
            <ResponsiveContainer width="100%" height={248} minWidth={220}>
              {chartMode === 'area' ? (
                <ComposedChart
                  data={summary.days}
                  margin={{ top: 8, right: 12, left: 0, bottom: 2 }}
                >
                  <defs>
                    <linearGradient id="dailySales7dAreaGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--pos-primary)" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="var(--pos-primary)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="var(--pos-border)"
                  />
                  <XAxis
                    dataKey="axisLabel"
                    tick={{ fontSize: 11, fill: 'var(--pos-text-muted)' }}
                    tickLine={false}
                    axisLine={{ stroke: 'var(--pos-border)' }}
                    interval={0}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: 'var(--pos-text-muted)' }}
                    tickLine={false}
                    axisLine={false}
                    width={54}
                    tickFormatter={(v: number) =>
                      formatCompactCurrency(v, taxCurrency.currencySymbol)
                    }
                  />
                  <Tooltip content={<DailySummaryTooltip taxCurrency={taxCurrency} />} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    name="Daily Revenue"
                    stroke="var(--pos-primary)"
                    strokeWidth={2.25}
                    fill="url(#dailySales7dAreaGradient)"
                    activeDot={{
                      r: 4.5,
                      fill: 'var(--pos-primary)',
                      stroke: 'var(--pos-surface)',
                      strokeWidth: 2,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="rollingAvg7d"
                    name="Trailing Avg"
                    stroke="#D97706"
                    strokeWidth={1.75}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </ComposedChart>
              ) : (
                <BarChart
                  data={summary.days}
                  margin={{ top: 8, right: 12, left: 0, bottom: 2 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="var(--pos-border)"
                  />
                  <XAxis
                    dataKey="axisLabel"
                    tick={{ fontSize: 11, fill: 'var(--pos-text-muted)' }}
                    tickLine={false}
                    axisLine={{ stroke: 'var(--pos-border)' }}
                    interval={0}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: 'var(--pos-text-muted)' }}
                    tickLine={false}
                    axisLine={false}
                    width={54}
                    tickFormatter={(v: number) =>
                      formatCompactCurrency(v, taxCurrency.currencySymbol)
                    }
                  />
                  <Tooltip content={<DailySummaryTooltip taxCurrency={taxCurrency} />} />
                  <Bar
                    dataKey="revenue"
                    name="Daily Revenue"
                    fill="var(--pos-primary)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="cashReceived"
                    name="Collected"
                    fill="var(--pos-info)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--pos-text-muted)]">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-[2px]"
                  style={{ backgroundColor: 'var(--pos-primary)' }}
                />
                Billed Revenue
              </span>
              {chartMode === 'area' ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 border-t-2 border-dashed border-[#D97706]" />
                  Trailing Avg
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-[2px]"
                    style={{ backgroundColor: 'var(--pos-info)' }}
                  />
                  Collected Cash
                </span>
              )}
            </div>
            <span className="font-mono-num">
              {summary.days[0]?.label} – {summary.days[summary.days.length - 1]?.label}
            </span>
          </div>
        </div>
      )}
    </Card>
  );
};
