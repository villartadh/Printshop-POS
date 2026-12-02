import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import type { DailyRevenuePoint, DailyRevenueSummary } from '../../shared/financeModel.ts';
import type { TaxAndCurrencyConfig } from '../../shared/types.ts';
import { Button } from '../ui/Primitives.tsx';

export interface RevenueTrendDashboardProps {
  summary: DailyRevenueSummary;
  taxCurrency: TaxAndCurrencyConfig;
  title?: string;
  compactHeader?: boolean;
  onOpenPos?: () => void;
}

type ChartMode = 'area' | 'bars';

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload: DailyRevenuePoint;
  }>;
  taxCurrency: TaxAndCurrencyConfig;
}

const RevenueTrendTooltip: React.FC<CustomTooltipProps> = ({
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
            Revenue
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
          <span className="font-medium text-[var(--pos-text)]">
            {formatCurrency(point.cashReceived, taxCurrency)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 font-sans text-[var(--pos-text-muted)]">
            <span className="w-2 h-2 rounded-[2px] bg-[#DC2626] shrink-0" />
            Expenses
          </span>
          <span className="font-medium text-[#DC2626]">
            {formatCurrency(point.expenses, taxCurrency)}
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

function formatCompactAxisValue(value: number, symbol: string): string {
  if (!Number.isFinite(value) || value === 0) return `${symbol}0`;
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${symbol}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${symbol}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}${symbol}${Math.round(abs)}`;
}

export const RevenueTrendDashboard: React.FC<RevenueTrendDashboardProps> = ({
  summary,
  taxCurrency,
  title,
  compactHeader = false,
  onOpenPos,
}) => {
  const [chartMode, setChartMode] = useState<ChartMode>('area');
  const [showMovingAvg, setShowMovingAvg] = useState(true);
  const [showExpenses, setShowExpenses] = useState(true);

  const daySpan = summary.days.length;
  const resolvedTitle = title || `${daySpan}-Day Revenue & Cash Flow Trends`;
  const hasAnyActivity = summary.totalRevenue > 0 || summary.totalExpenses > 0;

  const growthText = useMemo(() => {
    if (summary.growthPercent === null) return 'Building baseline';
    if (summary.growthPercent > 0) return `+${summary.growthPercent}% vs prior half`;
    if (summary.growthPercent < 0) return `${summary.growthPercent}% vs prior half`;
    return 'Flat vs prior half';
  }, [summary.growthPercent]);

  const growthColorClass =
    summary.growthPercent === null
      ? 'text-[var(--pos-text-muted)]'
      : summary.growthPercent > 0
        ? 'text-[#16A34A]'
        : summary.growthPercent < 0
          ? 'text-[#DC2626]'
          : 'text-[var(--pos-text-muted)]';

  const tickInterval = daySpan > 20 ? 4 : daySpan > 10 ? 1 : 0;

  return (
    <div className="space-y-4">
      {/* Header & Interactive Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--pos-text)]">{resolvedTitle}</h2>
          <p className="text-xs text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            {daySpan} {daySpan === 1 ? 'day' : 'days'} · {summary.activeSalesDays} active sales{' '}
            {summary.activeSalesDays === 1 ? 'day' : 'days'} · {summary.totalOrders}{' '}
            {summary.totalOrders === 1 ? 'order' : 'orders'}
          </p>
        </div>

        <div className="print-hidden flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowMovingAvg((prev) => !prev)}
            aria-pressed={showMovingAvg}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showMovingAvg
                ? 'border-[#D97706]/40 bg-[#D97706]/10 text-[#B45309] dark:text-[#FBBF24]'
                : 'border-[var(--pos-border)] bg-[var(--pos-surface)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            7-Day Avg
          </button>

          <button
            type="button"
            onClick={() => setShowExpenses((prev) => !prev)}
            aria-pressed={showExpenses}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showExpenses
                ? 'border-[#DC2626]/35 bg-[#DC2626]/10 text-[#DC2626]'
                : 'border-[var(--pos-border)] bg-[var(--pos-surface)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            Expenses
          </button>

          <div
            role="group"
            aria-label="Chart visualization mode"
            className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setChartMode('area')}
              aria-pressed={chartMode === 'area'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartMode === 'area'
                  ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                  : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
              }`}
            >
              Area Trend
            </button>
            <button
              type="button"
              onClick={() => setChartMode('bars')}
              aria-pressed={chartMode === 'bars'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartMode === 'bars'
                  ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                  : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
              }`}
            >
              Daily Bars
            </button>
          </div>
        </div>
      </div>

      {/* Period Summary Strip */}
      {!compactHeader && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
            <div className="text-xs text-[var(--pos-text-muted)]">Period Revenue</div>
            <div className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5">
              {formatCurrency(summary.totalRevenue, taxCurrency)}
            </div>
            <div className={`text-[11px] font-medium mt-0.5 font-mono-num ${growthColorClass}`}>
              {growthText}
            </div>
          </div>

          <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
            <div className="text-xs text-[var(--pos-text-muted)]">Daily Average</div>
            <div className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5">
              {formatCurrency(summary.averageDailyRevenue, taxCurrency)}
            </div>
            <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
              Across {daySpan} {daySpan === 1 ? 'day' : 'days'}
            </div>
          </div>

          <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
            <div className="text-xs text-[var(--pos-text-muted)]">Peak Sales Day</div>
            <div className="text-base font-bold font-mono-num text-[#0D9488] mt-0.5">
              {summary.peakDay ? formatCurrency(summary.peakDay.revenue, taxCurrency) : formatCurrency(0, taxCurrency)}
            </div>
            <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
              {summary.peakDay
                ? `${summary.peakDay.label} · ${summary.peakDay.orderCount} ${summary.peakDay.orderCount === 1 ? 'order' : 'orders'}`
                : 'No sales recorded'}
            </div>
          </div>

          <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
            <div className="text-xs text-[var(--pos-text-muted)]">Cash vs Expenses</div>
            <div className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5">
              {formatCurrency(summary.totalCashReceived, taxCurrency)}
            </div>
            <div className="text-[11px] text-[#DC2626] mt-0.5 font-mono-num">
              Exp {formatCurrency(summary.totalExpenses, taxCurrency)}
            </div>
          </div>
        </div>
      )}

      {/* Recharts Canvas or Empty State */}
      {!hasAnyActivity ? (
        <div className="py-10 px-4 text-center rounded-lg border border-dashed border-[var(--pos-border)] space-y-2">
          <p className="text-sm font-medium text-[var(--pos-text)]">
            No revenue or expense activity in this {daySpan}-day window
          </p>
          <p className="text-xs text-[var(--pos-text-muted)] max-w-md mx-auto">
            Completed POS orders and recorded expenses appear here automatically to chart daily
            revenue, cash collected, and 7-day moving averages.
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
          <div className="w-full h-[260px]" data-testid="revenue-trend-chart">
            <ResponsiveContainer width="100%" height={260} minWidth={240}>
              <ComposedChart
                data={summary.days}
                margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="finRevenueFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0D9488" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#0D9488" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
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
                  interval={tickInterval}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: 'var(--pos-text-muted)' }}
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tickFormatter={(v: number) =>
                    formatCompactAxisValue(v, taxCurrency.currencySymbol)
                  }
                />
                <Tooltip content={<RevenueTrendTooltip taxCurrency={taxCurrency} />} />

                {chartMode === 'area' ? (
                  <>
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name="Daily Revenue"
                      stroke="#0D9488"
                      strokeWidth={2.25}
                      fill="url(#finRevenueFill)"
                      activeDot={{ r: 4, fill: '#0D9488', stroke: '#FFFFFF', strokeWidth: 2 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="cashReceived"
                      name="Cash Collected"
                      stroke="#2563EB"
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      dot={false}
                    />
                  </>
                ) : (
                  <>
                    <Bar
                      dataKey="revenue"
                      name="Daily Revenue"
                      fill="#0D9488"
                      radius={[3, 3, 0, 0]}
                      maxBarSize={18}
                    />
                    <Bar
                      dataKey="cashReceived"
                      name="Cash Collected"
                      fill="#2563EB"
                      fillOpacity={0.7}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={18}
                    />
                  </>
                )}

                {showExpenses && (
                  <Bar
                    dataKey="expenses"
                    name="Operating Expenses"
                    fill="#DC2626"
                    fillOpacity={0.75}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={12}
                  />
                )}

                {showMovingAvg && (
                  <Line
                    type="monotone"
                    dataKey="rollingAvg7d"
                    name="7-Day Moving Avg"
                    stroke="#D97706"
                    strokeWidth={2}
                    dot={false}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Unboxed Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--pos-text-muted)] pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#0D9488]" />
                Billed Revenue
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#2563EB]" />
                Cash Collected
              </span>
              {showExpenses && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-[#DC2626]" />
                  Expenses
                </span>
              )}
              {showMovingAvg && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-[#D97706]" />
                  7-Day Moving Avg
                </span>
              )}
            </div>
            <span className="font-mono-num">
              Excludes voided &amp; refunded sales
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
