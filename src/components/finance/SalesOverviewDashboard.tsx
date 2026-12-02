import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../../services/apiClient.ts';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import {
  computeSalesOverviewAnalytics,
  type DailyRevenuePoint,
  type TopSellingServiceMetric,
} from '../../shared/financeModel.ts';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import type {
  ExpenseRecord,
  PrintService,
  ServiceCategory,
  TaxAndCurrencyConfig,
  Transaction,
} from '../../shared/types.ts';
import { Button } from '../ui/Primitives.tsx';

export type SalesOverviewWindowDays = 7 | 30 | 90;
export type TopServicesMetricMode = 'revenue' | 'units';

interface TransactionsApiResponse {
  transactions: Transaction[];
  windowDays?: number;
  totalCount?: number;
  serverTime?: string;
}

export interface SalesOverviewDashboardProps {
  transactions?: Transaction[];
  services?: PrintService[];
  categories?: ServiceCategory[];
  expenses?: ExpenseRecord[];
  taxCurrency?: TaxAndCurrencyConfig;
  defaultWindowDays?: SalesOverviewWindowDays;
  windowDays?: SalesOverviewWindowDays;
  onWindowChange?: (days: SalesOverviewWindowDays) => void;
  dateFrom?: string;
  dateTo?: string;
  nowMs?: number;
  onOpenPos?: () => void;
  canViewAnalytics?: boolean;
  title?: string;
  showTopServices?: boolean;
}

const SERVICE_BAR_COLORS = [
  '#0D9488',
  '#0F766E',
  '#2563EB',
  '#4F46E5',
  '#D97706',
  '#64748B',
];

function formatCompactCurrency(value: number, symbol: string): string {
  if (!Number.isFinite(value) || value === 0) return `${symbol}0`;
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${symbol}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${symbol}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}${symbol}${Math.round(abs)}`;
}

function formatCompactUnits(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(value));
}

function formatUnitsLabel(units: number): string {
  const rounded = Number.isInteger(units) ? String(units) : units.toFixed(1);
  return `${rounded} ${units === 1 ? 'unit' : 'units'}`;
}

interface DailyRevenueTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: DailyRevenuePoint }>;
  taxCurrency: TaxAndCurrencyConfig;
}

const DailyRevenueTooltip: React.FC<DailyRevenueTooltipProps> = ({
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
            <span className="w-2 h-2 rounded-[2px] bg-[#D97706] shrink-0" />
            7-Day Avg
          </span>
          <span className="text-[var(--pos-text-muted)]">
            {formatCurrency(point.rollingAvg7d, taxCurrency)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 font-sans text-[var(--pos-text-muted)]">
            <span className="w-2 h-2 rounded-[2px] bg-[#2563EB] shrink-0" />
            Collected
          </span>
          <span className="text-[var(--pos-text)]">
            {formatCurrency(point.cashReceived, taxCurrency)}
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

interface TopServiceTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: TopSellingServiceMetric }>;
  taxCurrency: TaxAndCurrencyConfig;
}

const TopServiceTooltip: React.FC<TopServiceTooltipProps> = ({
  active,
  payload,
  taxCurrency,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const service = payload[0]?.payload;
  if (!service) return null;

  return (
    <div
      style={{ borderRadius: 'var(--pos-radius)' }}
      className="px-3.5 py-2.5 border border-[var(--pos-border)] bg-[var(--pos-surface)] shadow-md text-xs min-w-[220px]"
    >
      <div className="border-b border-[var(--pos-border)] pb-1.5 mb-2">
        <div className="font-semibold text-[var(--pos-text)]">{service.serviceName}</div>
        <div className="text-[11px] text-[var(--pos-text-muted)]">{service.categoryName}</div>
      </div>

      <div className="space-y-1 font-mono-num">
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-[var(--pos-text-muted)]">Service Revenue</span>
          <span className="font-semibold text-[var(--pos-text)]">
            {formatCurrency(service.revenue, taxCurrency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-[var(--pos-text-muted)]">Print Volume</span>
          <span className="text-[var(--pos-text)]">{formatUnitsLabel(service.unitsSold)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-[var(--pos-text-muted)]">Est. Gross Profit</span>
          <span className="text-[#16A34A]">
            {formatCurrency(service.grossProfit, taxCurrency)}
          </span>
        </div>
      </div>

      <div className="mt-2 pt-1.5 border-t border-[var(--pos-border)] flex items-center justify-between text-[11px] text-[var(--pos-text-muted)] font-mono-num">
        <span>
          {service.orderCount} {service.orderCount === 1 ? 'order' : 'orders'}
        </span>
        <span>{service.revenueSharePercent.toFixed(1)}% of service sales</span>
      </div>
    </div>
  );
};

export const SalesOverviewDashboard: React.FC<SalesOverviewDashboardProps> = ({
  transactions: providedTransactions,
  services = [],
  categories = [],
  expenses = [],
  taxCurrency = DEFAULT_SETTINGS.taxAndCurrency,
  defaultWindowDays = 30,
  windowDays: controlledWindowDays,
  onWindowChange,
  dateFrom,
  dateTo,
  nowMs,
  onOpenPos,
  canViewAnalytics = true,
  title = 'Sales Overview',
  showTopServices = true,
}) => {
  const isStandaloneFetchMode = providedTransactions === undefined;

  const [internalWindowDays, setInternalWindowDays] =
    useState<SalesOverviewWindowDays>(defaultWindowDays);

  useEffect(() => {
    setInternalWindowDays(defaultWindowDays);
  }, [defaultWindowDays]);

  const activeWindowDays = controlledWindowDays ?? internalWindowDays;

  const [serviceMetric, setServiceMetric] = useState<TopServicesMetricMode>('revenue');
  const [showMovingAvg, setShowMovingAvg] = useState(true);

  const [fetchedTransactions, setFetchedTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(isStandaloneFetchMode);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTransactions = useCallback(
    async (days: SalesOverviewWindowDays, isRefresh = false) => {
      if (!isStandaloneFetchMode) return;
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await apiRequest<TransactionsApiResponse>(
          `/api/transactions?days=${days}&type=sale`,
        );
        setFetchedTransactions(Array.isArray(res?.transactions) ? res.transactions : []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load sales overview metrics.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isStandaloneFetchMode],
  );

  useEffect(() => {
    if (isStandaloneFetchMode && canViewAnalytics) {
      void fetchTransactions(activeWindowDays, false);
    }
  }, [isStandaloneFetchMode, canViewAnalytics, activeWindowDays, fetchTransactions]);

  const effectiveTransactions = providedTransactions ?? fetchedTransactions;

  const analytics = useMemo(
    () =>
      computeSalesOverviewAnalytics({
        transactions: effectiveTransactions,
        services,
        categories,
        expenses,
        days: activeWindowDays,
        dateFrom,
        dateTo,
        nowMs,
        maxTopServices: 6,
      }),
    [
      effectiveTransactions,
      services,
      categories,
      expenses,
      activeWindowDays,
      dateFrom,
      dateTo,
      nowMs,
    ],
  );

  const handleWindowSelect = (days: SalesOverviewWindowDays) => {
    setInternalWindowDays(days);
    onWindowChange?.(days);
  };

  if (!canViewAnalytics) {
    return (
      <section
        aria-label="Sales Overview Access Restricted"
        className="py-8 px-4 text-center rounded-lg border border-dashed border-[var(--pos-border)] space-y-1.5"
      >
        <p className="text-sm font-semibold text-[var(--pos-text)]">
          Manager Analytics Permission Required
        </p>
        <p className="text-xs text-[var(--pos-text-muted)] max-w-md mx-auto">
          Your staff role does not include View Analytics access. Ask an owner or manager to unlock
          Sales Overview insights.
        </p>
      </section>
    );
  }

  const rankedServices =
    serviceMetric === 'revenue'
      ? analytics.topServicesByRevenue
      : analytics.topServicesByUnits;

  const hasActivity = analytics.totalRevenue > 0 || analytics.totalOrders > 0;
  const daySpan = analytics.dailyTrend.days.length;
  const tickInterval = daySpan > 45 ? 11 : daySpan > 20 ? 4 : daySpan > 10 ? 1 : 0;

  const growthLabel =
    analytics.dailyTrend.growthPercent === null
      ? `${daySpan}-day window`
      : `${analytics.dailyTrend.growthPercent > 0 ? '+' : ''}${analytics.dailyTrend.growthPercent}% vs prior half`;

  const growthColorClass =
    analytics.dailyTrend.growthPercent === null
      ? 'text-[var(--pos-text-muted)]'
      : analytics.dailyTrend.growthPercent > 0
        ? 'text-[#16A34A]'
        : analytics.dailyTrend.growthPercent < 0
          ? 'text-[#DC2626]'
          : 'text-[var(--pos-text-muted)]';

  return (
    <section
      aria-label="Sales Overview Dashboard"
      data-testid="sales-overview-dashboard"
      className="space-y-4"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[var(--pos-text)]">{title}</h2>
          <p className="text-xs text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            {daySpan} {daySpan === 1 ? 'day' : 'days'} · {analytics.totalOrders}{' '}
            {analytics.totalOrders === 1 ? 'order' : 'orders'} ·{' '}
            {formatUnitsLabel(analytics.totalUnitsSold)} printed
          </p>
        </div>

        <div className="print-hidden flex flex-wrap items-center gap-2 shrink-0">
          {!dateFrom && !dateTo && (
            <div
              role="group"
              aria-label="Sales overview date range"
              className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg"
            >
              {([7, 30, 90] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => handleWindowSelect(days)}
                  aria-pressed={activeWindowDays === days}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeWindowDays === days
                      ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                      : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                  }`}
                >
                  {days}D
                </button>
              ))}
            </div>
          )}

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

          {showTopServices && (
            <div
              role="group"
              aria-label="Top services metric"
              className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setServiceMetric('revenue')}
                aria-pressed={serviceMetric === 'revenue'}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  serviceMetric === 'revenue'
                    ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                    : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                }`}
              >
                By Revenue
              </button>
              <button
                type="button"
                onClick={() => setServiceMetric('units')}
                aria-pressed={serviceMetric === 'units'}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  serviceMetric === 'units'
                    ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                    : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                }`}
              >
                By Units
              </button>
            </div>
          )}

          {isStandaloneFetchMode && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchTransactions(activeWindowDays, true)}
              disabled={loading || refreshing}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </Button>
          )}
        </div>
      </div>

      {/* Manager Performance KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
          <div className="text-xs text-[var(--pos-text-muted)]">Period Revenue</div>
          <div
            className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5"
            data-testid="sales-overview-total-revenue"
          >
            {formatCurrency(analytics.totalRevenue, taxCurrency)}
          </div>
          <div className={`text-[11px] font-medium mt-0.5 font-mono-num ${growthColorClass}`}>
            {growthLabel}
          </div>
        </div>

        <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
          <div className="text-xs text-[var(--pos-text-muted)]">Orders &amp; Avg Ticket</div>
          <div
            className="text-base font-bold font-mono-num text-[var(--pos-text)] mt-0.5"
            data-testid="sales-overview-total-orders"
          >
            {analytics.totalOrders}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            Avg {formatCurrency(analytics.averageOrderValue, taxCurrency)} / order
          </div>
        </div>

        <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
          <div className="text-xs text-[var(--pos-text-muted)]">Peak Daily Revenue</div>
          <div
            className="text-base font-bold font-mono-num text-[#0D9488] mt-0.5"
            data-testid="sales-overview-peak-revenue"
          >
            {analytics.dailyTrend.peakDay
              ? formatCurrency(analytics.dailyTrend.peakDay.revenue, taxCurrency)
              : formatCurrency(0, taxCurrency)}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            {analytics.dailyTrend.peakDay
              ? `${analytics.dailyTrend.peakDay.label} · Avg ${formatCurrency(analytics.dailyTrend.averageDailyRevenue, taxCurrency)}/d`
              : 'No sales recorded'}
          </div>
        </div>

        <div className="p-3 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
          <div className="text-xs text-[var(--pos-text-muted)]">Top Print Service</div>
          <div
            className="text-base font-bold text-[var(--pos-text)] mt-0.5 truncate"
            data-testid="sales-overview-top-service"
          >
            {analytics.topService ? analytics.topService.serviceName : '—'}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            {analytics.topService
              ? `${formatCurrency(analytics.topService.revenue, taxCurrency)} · ${analytics.topService.revenueSharePercent.toFixed(1)}% share`
              : 'Awaiting completed sales'}
          </div>
        </div>
      </div>

      {/* States: Loading / Error / Empty / Recharts Visualizations */}
      {loading ? (
        <div
          data-testid="sales-overview-loading"
          className="grid grid-cols-1 xl:grid-cols-12 gap-4"
        >
          <div className="xl:col-span-7 h-[300px] rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/40 p-4 animate-pulse" />
          <div className="xl:col-span-5 h-[300px] rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/40 p-4 animate-pulse" />
        </div>
      ) : error ? (
        <div
          role="alert"
          className="py-8 px-4 text-center rounded-lg border border-[var(--pos-error)]/30 bg-[var(--pos-error)]/[0.06] space-y-2.5"
        >
          <p className="text-sm font-medium text-[var(--pos-error)]">
            Unable to load Sales Overview metrics
          </p>
          <p className="text-xs text-[var(--pos-text-muted)] max-w-md mx-auto">{error}</p>
          <div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void fetchTransactions(activeWindowDays, false)}
            >
              Retry
            </Button>
          </div>
        </div>
      ) : !hasActivity ? (
        <div className="py-10 px-4 text-center rounded-lg border border-dashed border-[var(--pos-border)] space-y-2">
          <p className="text-sm font-medium text-[var(--pos-text)]">
            No print sales recorded in this {daySpan}-day period
          </p>
          <p className="text-xs text-[var(--pos-text-muted)] max-w-md mx-auto">
            Completed POS orders populate daily revenue trends and top-selling print service
            rankings automatically.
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
        <div
          className={`grid grid-cols-1 ${showTopServices ? 'xl:grid-cols-12' : ''} gap-4 items-stretch`}
        >
          {/* Daily Revenue Trends Chart */}
          <div
            className={`${showTopServices ? 'xl:col-span-7' : ''} p-4 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-surface)] flex flex-col justify-between space-y-3`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[var(--pos-text)]">
                  Daily Revenue Trends
                </h3>
                <p className="text-[11px] text-[var(--pos-text-muted)] font-mono-num">
                  {analytics.dailyTrend.activeSalesDays} active{' '}
                  {analytics.dailyTrend.activeSalesDays === 1 ? 'day' : 'days'} · Daily avg{' '}
                  {formatCurrency(analytics.dailyTrend.averageDailyRevenue, taxCurrency)}
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-[var(--pos-text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-[#0D9488]" />
                  Revenue
                </span>
                {showMovingAvg && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 border-t-2 border-dashed border-[#D97706]" />
                    7D Avg
                  </span>
                )}
              </div>
            </div>

            <div className="w-full h-[270px] min-w-0" data-testid="sales-overview-revenue-chart">
              <ResponsiveContainer width="100%" height={270} minWidth={240}>
                <ComposedChart
                  data={analytics.dailyTrend.days}
                  margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                >
                  <defs>
                    <linearGradient id="salesOverviewRevenueFill" x1="0" y1="0" x2="0" y2="1">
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
                      formatCompactCurrency(v, taxCurrency.currencySymbol)
                    }
                  />
                  <Tooltip content={<DailyRevenueTooltip taxCurrency={taxCurrency} />} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    name="Daily Revenue"
                    stroke="#0D9488"
                    strokeWidth={2.25}
                    fill="url(#salesOverviewRevenueFill)"
                    activeDot={{ r: 4, fill: '#0D9488', stroke: '#FFFFFF', strokeWidth: 2 }}
                  />
                  {showMovingAvg && (
                    <Line
                      type="monotone"
                      dataKey="rollingAvg7d"
                      name="7-Day Moving Avg"
                      stroke="#D97706"
                      strokeWidth={1.85}
                      strokeDasharray="4 4"
                      dot={false}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Top-Selling Print Services Chart & Ranked Breakdown */}
          {showTopServices && (
            <div className="xl:col-span-5 p-4 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-surface)] flex flex-col justify-between space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--pos-text)]">
                    Top-Selling Print Services
                  </h3>
                  <p className="text-[11px] text-[var(--pos-text-muted)] font-mono-num">
                    {rankedServices.length}{' '}
                    {rankedServices.length === 1 ? 'service' : 'services'} ranked{' '}
                    {serviceMetric === 'revenue' ? 'by billed revenue' : 'by units printed'}
                  </p>
                </div>
                {analytics.grossMarginPercent !== null && (
                  <span className="text-[11px] font-mono-num text-[#16A34A] font-medium">
                    Est. margin {analytics.grossMarginPercent}%
                  </span>
                )}
              </div>

              {rankedServices.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-8 text-xs text-[var(--pos-text-muted)]">
                  No service line items recorded in this range.
                </div>
              ) : (
                <>
                  <div
                    className="w-full h-[210px] min-w-0"
                    data-testid="sales-overview-services-chart"
                  >
                    <ResponsiveContainer width="100%" height={210} minWidth={220}>
                      <BarChart
                        data={rankedServices}
                        layout="vertical"
                        margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          horizontal={false}
                          stroke="var(--pos-border)"
                        />
                        <XAxis
                          type="number"
                          tick={{ fontSize: 11, fill: 'var(--pos-text-muted)' }}
                          tickLine={false}
                          axisLine={{ stroke: 'var(--pos-border)' }}
                          tickFormatter={(v: number) =>
                            serviceMetric === 'revenue'
                              ? formatCompactCurrency(v, taxCurrency.currencySymbol)
                              : formatCompactUnits(v)
                          }
                        />
                        <YAxis
                          type="category"
                          dataKey="serviceName"
                          width={108}
                          tick={{ fontSize: 11, fill: 'var(--pos-text)' }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip content={<TopServiceTooltip taxCurrency={taxCurrency} />} />
                        <Bar
                          dataKey={serviceMetric === 'revenue' ? 'revenue' : 'unitsSold'}
                          name={serviceMetric === 'revenue' ? 'Revenue' : 'Units'}
                          radius={[0, 4, 4, 0]}
                          maxBarSize={22}
                        >
                          {rankedServices.map((srv, idx) => (
                            <Cell
                              key={srv.serviceId}
                              fill={SERVICE_BAR_COLORS[idx % SERVICE_BAR_COLORS.length]}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Compact Tabular Leaderboard */}
                  <div className="divide-y divide-[var(--pos-border)] border-t border-[var(--pos-border)] pt-1">
                    {rankedServices.slice(0, 5).map((srv, idx) => (
                      <div
                        key={srv.serviceId}
                        className="py-1.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-[2px] shrink-0"
                            style={{
                              backgroundColor:
                                SERVICE_BAR_COLORS[idx % SERVICE_BAR_COLORS.length],
                            }}
                          />
                          <span className="font-mono-num text-[11px] text-[var(--pos-text-muted)] shrink-0">
                            #{idx + 1}
                          </span>
                          <span className="font-medium text-[var(--pos-text)] truncate">
                            {srv.serviceName}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 font-mono-num">
                          <span className="text-[11px] text-[var(--pos-text-muted)]">
                            {formatUnitsLabel(srv.unitsSold)}
                          </span>
                          <span className="font-semibold text-[var(--pos-text)]">
                            {formatCurrency(srv.revenue, taxCurrency)}
                          </span>
                          <span className="text-[11px] text-[var(--pos-text-muted)] w-11 text-right">
                            {srv.revenueSharePercent.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
