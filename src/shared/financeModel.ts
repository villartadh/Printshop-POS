import { isBelowMinimumThreshold } from './inventoryModel.ts';
import type {
  Customer,
  ExpenseRecord,
  InventoryItem,
  PrintJob,
  PrintService,
  ServiceCategory,
  Transaction,
} from './types.ts';

function roundCurrency(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

function safeNonNegative(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

/**
 * Attributes payments by method while netting out any cash change given back
 * to the customer so the sum of breakdown buckets matches collected revenue
 * (`amountPaid`) rather than gross cash tendered.
 */
export function allocateTransactionPaymentsByMethod(
  transactions: Transaction[],
): Map<string, number> {
  const paymentMap = new Map<string, number>();

  for (const t of transactions) {
    if (!t || !Array.isArray(t.payments) || t.payments.length === 0) continue;
    let remainingChange = safeNonNegative(t.changeAmount);

    for (const p of t.payments) {
      if (!p) continue;
      const grossAmount = safeNonNegative(p.amount);
      let netAmount = grossAmount;

      if (p.methodType === 'cash' && remainingChange > 0) {
        const deducted = Math.min(grossAmount, remainingChange);
        netAmount = roundCurrency(grossAmount - deducted);
        remainingChange = roundCurrency(remainingChange - deducted);
      }

      if (netAmount > 0) {
        const key = p.methodName || p.methodType || 'Other';
        paymentMap.set(key, roundCurrency((paymentMap.get(key) || 0) + netAmount));
      }
    }
  }

  return paymentMap;
}

function parseTimestampMs(raw: string | undefined): number {
  if (!raw) return Number.NaN;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function getExpenseTimestampMs(expense: ExpenseRecord): number {
  if (expense.expenseDate && /^\d{4}-\d{2}-\d{2}$/.test(expense.expenseDate)) {
    const [year, month, day] = expense.expenseDate.split('-').map(Number);
    return new Date(year, month - 1, day, 12, 0, 0, 0).getTime();
  }
  return parseTimestampMs(expense.expenseDate || expense.createdAt);
}

export interface DashboardMetricsResult {
  todaySales: number;
  weeklySales: number;
  monthlySales: number;
  totalTransactions: number;
  grossProfit: number;
  netProfit: number;
  totalExpenses: number;
  outstandingBalances: number;
  pendingJobsCount: number;
  completedJobsCount: number;
  lowStockItems: InventoryItem[];
  trendPoints: Array<{ label: string; value: number }>;
  topServices: Array<{ label: string; value: number; subtitle: string }>;
  paymentBreakdown: Array<{ label: string; value: number }>;
}

export function computeDashboardMetrics(params: {
  validSales: Transaction[];
  expenses: ExpenseRecord[];
  customers: Customer[];
  printJobs: PrintJob[];
  inventory: InventoryItem[];
  range: 'today' | 'week' | 'month';
  nowMs?: number;
}): DashboardMetricsResult {
  const {
    validSales,
    expenses,
    customers,
    printJobs,
    inventory,
    range,
    nowMs = Date.now(),
  } = params;

  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();
  const weekMs = nowMs - 7 * 86400000;
  const monthMs = nowMs - 30 * 86400000;
  const rangeStartMs = range === 'today' ? todayMs : range === 'week' ? weekMs : monthMs;

  let todaySales = 0;
  let weeklySales = 0;
  let monthlySales = 0;
  let totalCost = 0;

  const serviceMap = new Map<string, { label: string; value: number; count: number }>();
  const rangedSales: Transaction[] = [];

  for (const t of validSales) {
    const ts = parseTimestampMs(t.createdAt);
    if (!Number.isFinite(ts)) continue;
    const totalAmount = safeNonNegative(t.totalAmount);

    if (ts >= todayMs) todaySales += totalAmount;
    if (ts >= weekMs) weeklySales += totalAmount;
    if (ts >= monthMs) monthlySales += totalAmount;

    if (ts >= rangeStartMs) {
      rangedSales.push(t);
      for (const item of t.items) {
        totalCost += safeNonNegative(item.costTotal);
        const prev = serviceMap.get(item.serviceName) || {
          label: item.serviceName,
          value: 0,
          count: 0,
        };
        prev.value = roundCurrency(prev.value + safeNonNegative(item.lineTotal));
        prev.count += safeNonNegative(item.effectiveQuantity);
        serviceMap.set(item.serviceName, prev);
      }
    }
  }

  const totalExpenses = roundCurrency(
    expenses.reduce((sum, e) => {
      const ts = getExpenseTimestampMs(e);
      if (!Number.isFinite(ts) || ts < rangeStartMs || ts > nowMs + 86400000) {
        return sum;
      }
      return sum + safeNonNegative(e.amount);
    }, 0),
  );

  const activeSalesTotal = roundCurrency(
    range === 'today' ? todaySales : range === 'week' ? weeklySales : monthlySales,
  );
  const roundedCost = roundCurrency(totalCost);
  const grossProfit = roundCurrency(activeSalesTotal - roundedCost);
  const netProfit = roundCurrency(grossProfit - totalExpenses);
  const outstandingBalances = roundCurrency(
    customers.reduce((s, c) => s + safeNonNegative(c.outstandingBalance), 0),
  );

  const pendingJobsCount = printJobs.filter(
    (j) => !['completed', 'cancelled'].includes(j.productionStatus),
  ).length;
  const completedJobsCount = printJobs.filter((j) => j.productionStatus === 'completed').length;
  const lowStockItems = inventory.filter(
    (i) => i.quantityOnHand <= i.reorderLevel || isBelowMinimumThreshold(i),
  );

  const trendPoints: Array<{ label: string; value: number }> = [];
  for (let d = 6; d >= 0; d--) {
    const day = new Date(nowMs - d * 86400000);
    const dayStr = day.toISOString().slice(0, 10);
    const label = day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const sum = roundCurrency(
      validSales
        .filter((t) => (t.createdAt || '').slice(0, 10) === dayStr)
        .reduce((s, t) => s + safeNonNegative(t.totalAmount), 0),
    );
    trendPoints.push({ label, value: sum });
  }

  const topServices = Array.from(serviceMap.values())
    .sort((a, b) => b.value - a.value)
    .slice(0, 5)
    .map((s) => ({
      label: s.label,
      value: roundCurrency(s.value),
      subtitle: `${Math.round(s.count)} units`,
    }));

  const paymentMap = allocateTransactionPaymentsByMethod(rangedSales);
  const paymentBreakdown = Array.from(paymentMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value: roundCurrency(value) }));

  return {
    todaySales: roundCurrency(todaySales),
    weeklySales: roundCurrency(weeklySales),
    monthlySales: roundCurrency(monthlySales),
    totalTransactions: validSales.length,
    grossProfit,
    netProfit,
    totalExpenses,
    outstandingBalances,
    pendingJobsCount,
    completedJobsCount,
    lowStockItems,
    trendPoints,
    topServices,
    paymentBreakdown,
  };
}

export interface ProfitAndLossReportResult {
  revenue: number;
  cashReceived: number;
  receivables: number;
  estimatedMaterialCost: number;
  operatingExpenses: number;
  grossProfit: number;
  netProfit: number;
  byCategory: Array<{ label: string; value: number }>;
  byService: Array<{ label: string; value: number }>;
  byCashier: Array<{ label: string; value: number }>;
  byPayment: Array<{ label: string; value: number }>;
}

export function computeProfitAndLossReport(params: {
  rangedTxns: Transaction[];
  rangedExpenses: ExpenseRecord[];
  customers: Customer[];
  services: PrintService[];
  categories: ServiceCategory[];
}): ProfitAndLossReportResult {
  const { rangedTxns, rangedExpenses, customers, services, categories } = params;

  const active = rangedTxns.filter(
    (t) => t.type === 'sale' && t.paymentStatus !== 'voided' && t.paymentStatus !== 'refunded',
  );
  const revenue = roundCurrency(
    active.reduce((s, t) => s + safeNonNegative(t.totalAmount), 0),
  );
  const cashReceived = roundCurrency(
    active.reduce((s, t) => s + safeNonNegative(t.amountPaid), 0),
  );
  const receivables = roundCurrency(
    customers.reduce((s, c) => s + safeNonNegative(c.outstandingBalance), 0),
  );
  const estimatedMaterialCost = roundCurrency(
    active.reduce(
      (s, t) => s + t.items.reduce((is, i) => is + safeNonNegative(i.costTotal), 0),
      0,
    ),
  );
  const operatingExpenses = roundCurrency(
    rangedExpenses.reduce((s, e) => s + safeNonNegative(e.amount), 0),
  );
  const grossProfit = roundCurrency(revenue - estimatedMaterialCost);
  const netProfit = roundCurrency(grossProfit - operatingExpenses);

  const byCategory = new Map<string, number>();
  const byService = new Map<string, number>();
  const byCashier = new Map<string, number>();

  for (const t of active) {
    byCashier.set(
      t.cashierName,
      roundCurrency((byCashier.get(t.cashierName) || 0) + safeNonNegative(t.totalAmount)),
    );
    for (const i of t.items) {
      const lineTotal = safeNonNegative(i.lineTotal);
      byService.set(
        i.serviceName,
        roundCurrency((byService.get(i.serviceName) || 0) + lineTotal),
      );
      const srv = services.find((s) => s.id === i.serviceId);
      const catName =
        categories.find((c) => c.id === srv?.categoryId)?.name || 'Other / Custom';
      byCategory.set(catName, roundCurrency((byCategory.get(catName) || 0) + lineTotal));
    }
  }

  const byPaymentMap = allocateTransactionPaymentsByMethod(active);

  return {
    revenue,
    cashReceived,
    receivables,
    estimatedMaterialCost,
    operatingExpenses,
    grossProfit,
    netProfit,
    byCategory: Array.from(byCategory.entries()).map(([label, value]) => ({
      label,
      value: roundCurrency(value),
    })),
    byService: Array.from(byService.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, value]) => ({ label, value: roundCurrency(value) })),
    byCashier: Array.from(byCashier.entries()).map(([label, value]) => ({
      label,
      value: roundCurrency(value),
    })),
    byPayment: Array.from(byPaymentMap.entries()).map(([label, value]) => ({
      label,
      value: roundCurrency(value),
    })),
  };
}

export interface DailyRevenuePoint {
  date: string;
  label: string;
  revenue: number;
  cashReceived: number;
  expenses: number;
  netCashFlow: number;
  netProfit: number;
  orderCount: number;
  avgOrderValue: number;
  rollingAvg7d: number;
}

export interface DailyRevenueSummary {
  days: DailyRevenuePoint[];
  totalRevenue: number;
  totalCashReceived: number;
  totalExpenses: number;
  totalOrders: number;
  activeSalesDays: number;
  averageDailyRevenue: number;
  peakDay: DailyRevenuePoint | null;
  growthPercent: number | null;
}

function toUtcDateKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseUtcDateKeyMs(dateKey: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return Number.NaN;
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 0, 0, 0, 0);
}

function formatUtcDateLabel(utcMidnightMs: number): string {
  return new Date(utcMidnightMs).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function resolveUtcDateWindow(params: {
  days?: number;
  dateFrom?: string;
  dateTo?: string;
  nowMs?: number;
}): { startMs: number; endMs: number; startKey: string; endKey: string } {
  const { days = 30, dateFrom, dateTo, nowMs = Date.now() } = params;
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const todayUtcKey = toUtcDateKey(safeNowMs);
  const todayUtcMs = parseUtcDateKeyMs(todayUtcKey);

  const clampedDays = Math.max(1, Math.min(366, Math.round(Number(days) || 30)));
  let startMs = todayUtcMs - (clampedDays - 1) * 86400000;
  let endMs = todayUtcMs;

  if (dateFrom && dateTo) {
    const parsedFrom = parseUtcDateKeyMs(dateFrom);
    const parsedTo = parseUtcDateKeyMs(dateTo);
    if (Number.isFinite(parsedFrom) && Number.isFinite(parsedTo)) {
      startMs = Math.min(parsedFrom, parsedTo);
      endMs = Math.max(parsedFrom, parsedTo);
      const maxSpanMs = 365 * 86400000;
      if (endMs - startMs > maxSpanMs) {
        startMs = endMs - maxSpanMs;
      }
    }
  }

  return {
    startMs,
    endMs,
    startKey: toUtcDateKey(startMs),
    endKey: toUtcDateKey(endMs),
  };
}

function getTransactionUtcDateKey(t: Transaction): string {
  const ts = parseTimestampMs(t.createdAt);
  if (Number.isFinite(ts)) {
    return toUtcDateKey(ts);
  }
  return /^\d{4}-\d{2}-\d{2}/.test(t.createdAt || '') ? t.createdAt.slice(0, 10) : '';
}

/**
 * Aggregates valid posted sales and operating expenses by calendar day
 * over a continuous window (defaulting to the last 30 days) with zero-filled
 * days and a 7-day trailing moving average for trend visualization.
 */
export function computeDailyRevenueSeries(params: {
  transactions: Transaction[];
  expenses?: ExpenseRecord[];
  days?: number;
  dateFrom?: string;
  dateTo?: string;
  nowMs?: number;
}): DailyRevenueSummary {
  const {
    transactions,
    expenses = [],
    days = 30,
    dateFrom,
    dateTo,
    nowMs = Date.now(),
  } = params;

  const { startMs, endMs } = resolveUtcDateWindow({ days, dateFrom, dateTo, nowMs });

  const bucketMap = new Map<
    string,
    {
      date: string;
      label: string;
      revenue: number;
      cashReceived: number;
      materialCost: number;
      expenses: number;
      orderCount: number;
    }
  >();

  const dayKeys: string[] = [];
  for (let cursor = startMs; cursor <= endMs; cursor += 86400000) {
    const key = toUtcDateKey(cursor);
    dayKeys.push(key);
    bucketMap.set(key, {
      date: key,
      label: formatUtcDateLabel(cursor),
      revenue: 0,
      cashReceived: 0,
      materialCost: 0,
      expenses: 0,
      orderCount: 0,
    });
  }

  for (const t of transactions) {
    if (!t || t.type !== 'sale') continue;
    if (t.paymentStatus === 'voided' || t.paymentStatus === 'refunded') continue;

    const key = getTransactionUtcDateKey(t);
    const bucket = key ? bucketMap.get(key) : undefined;
    if (!bucket) continue;

    const rev = safeNonNegative(t.totalAmount);
    const paid = safeNonNegative(t.amountPaid);
    const cost = Array.isArray(t.items)
      ? t.items.reduce((sum, item) => sum + safeNonNegative(item?.costTotal), 0)
      : 0;

    bucket.revenue = roundCurrency(bucket.revenue + rev);
    bucket.cashReceived = roundCurrency(bucket.cashReceived + paid);
    bucket.materialCost = roundCurrency(bucket.materialCost + cost);
    bucket.orderCount += 1;
  }

  for (const e of expenses) {
    if (!e) continue;
    const rawDate = e.expenseDate || e.createdAt || '';
    let key = '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      key = rawDate;
    } else {
      const ts = parseTimestampMs(rawDate);
      if (Number.isFinite(ts)) {
        key = toUtcDateKey(ts);
      }
    }
    const bucket = key ? bucketMap.get(key) : undefined;
    if (!bucket) continue;
    bucket.expenses = roundCurrency(bucket.expenses + safeNonNegative(e.amount));
  }

  const dailyPoints: DailyRevenuePoint[] = [];
  let totalRevenue = 0;
  let totalCashReceived = 0;
  let totalExpenses = 0;
  let totalOrders = 0;
  let activeSalesDays = 0;
  let peakDay: DailyRevenuePoint | null = null;

  for (let i = 0; i < dayKeys.length; i++) {
    const b = bucketMap.get(dayKeys[i])!;
    const netCashFlow = roundCurrency(b.cashReceived - b.expenses);
    const netProfit = roundCurrency(b.revenue - b.materialCost - b.expenses);
    const avgOrderValue = b.orderCount > 0 ? roundCurrency(b.revenue / b.orderCount) : 0;

    const windowStart = Math.max(0, i - 6);
    let rollingSum = b.revenue;
    for (let j = windowStart; j < i; j++) {
      rollingSum += dailyPoints[j].revenue;
    }
    const rollingAvg7d = roundCurrency(rollingSum / (i - windowStart + 1));

    const point: DailyRevenuePoint = {
      date: b.date,
      label: b.label,
      revenue: b.revenue,
      cashReceived: b.cashReceived,
      expenses: b.expenses,
      netCashFlow,
      netProfit,
      orderCount: b.orderCount,
      avgOrderValue,
      rollingAvg7d,
    };

    dailyPoints.push(point);
    totalRevenue = roundCurrency(totalRevenue + point.revenue);
    totalCashReceived = roundCurrency(totalCashReceived + point.cashReceived);
    totalExpenses = roundCurrency(totalExpenses + point.expenses);
    totalOrders += point.orderCount;
    if (point.orderCount > 0) activeSalesDays += 1;
    if (point.revenue > 0 && (!peakDay || point.revenue > peakDay.revenue)) {
      peakDay = point;
    }
  }

  const averageDailyRevenue =
    dailyPoints.length > 0 ? roundCurrency(totalRevenue / dailyPoints.length) : 0;

  let growthPercent: number | null = null;
  if (dailyPoints.length >= 4) {
    const mid = Math.floor(dailyPoints.length / 2);
    const firstHalf = dailyPoints.slice(0, mid).reduce((s, p) => s + p.revenue, 0);
    const secondHalf = dailyPoints.slice(mid).reduce((s, p) => s + p.revenue, 0);
    if (firstHalf > 0) {
      growthPercent = Number((((secondHalf - firstHalf) / firstHalf) * 100).toFixed(1));
    }
  }

  return {
    days: dailyPoints,
    totalRevenue,
    totalCashReceived,
    totalExpenses,
    totalOrders,
    activeSalesDays,
    averageDailyRevenue,
    peakDay,
    growthPercent,
  };
}

export interface TopSellingServiceMetric {
  serviceId: string;
  serviceName: string;
  categoryName: string;
  revenue: number;
  unitsSold: number;
  orderCount: number;
  costTotal: number;
  grossProfit: number;
  revenueSharePercent: number;
  averageSellingPrice: number;
}

export interface SalesOverviewAnalytics {
  daysWindow: number;
  dateFrom: string;
  dateTo: string;
  dailyTrend: DailyRevenueSummary;
  topServicesByRevenue: TopSellingServiceMetric[];
  topServicesByUnits: TopSellingServiceMetric[];
  totalRevenue: number;
  totalOrders: number;
  totalUnitsSold: number;
  averageOrderValue: number;
  topService: TopSellingServiceMetric | null;
  grossProfit: number;
  grossMarginPercent: number | null;
}

/**
 * Computes manager Sales Overview metrics combining zero-filled daily revenue trends
 * and top-selling print services ranked by revenue and print volume across a date window.
 */
export function computeSalesOverviewAnalytics(params: {
  transactions: Transaction[];
  services?: PrintService[];
  categories?: ServiceCategory[];
  expenses?: ExpenseRecord[];
  days?: number;
  dateFrom?: string;
  dateTo?: string;
  nowMs?: number;
  maxTopServices?: number;
}): SalesOverviewAnalytics {
  const {
    transactions,
    services = [],
    categories = [],
    expenses = [],
    days = 30,
    dateFrom,
    dateTo,
    nowMs = Date.now(),
    maxTopServices = 8,
  } = params;

  const { startKey, endKey } = resolveUtcDateWindow({ days, dateFrom, dateTo, nowMs });
  const dailyTrend = computeDailyRevenueSeries({
    transactions,
    expenses,
    days,
    dateFrom,
    dateTo,
    nowMs,
  });

  const serviceById = new Map(services.map((s) => [s.id, s]));
  const categoryById = new Map(categories.map((c) => [c.id, c.name]));

  const accumulator = new Map<
    string,
    {
      serviceId: string;
      serviceName: string;
      categoryName: string;
      revenue: number;
      unitsSold: number;
      costTotal: number;
      orderIds: Set<string>;
    }
  >();

  let totalUnitsSold = 0;
  let totalServiceRevenue = 0;
  let totalMaterialCost = 0;

  for (const t of transactions) {
    if (!t || t.type !== 'sale') continue;
    if (t.paymentStatus === 'voided' || t.paymentStatus === 'refunded') continue;

    const key = getTransactionUtcDateKey(t);
    if (!key || key < startKey || key > endKey) continue;

    for (const item of t.items || []) {
      if (!item) continue;
      const serviceKey = item.serviceId || item.serviceName || 'custom';
      const srv = item.serviceId ? serviceById.get(item.serviceId) : undefined;
      const categoryName =
        (srv?.categoryId ? categoryById.get(srv.categoryId) : undefined) || 'Print Services';
      const lineRevenue = safeNonNegative(item.lineTotal);
      const qty = safeNonNegative(item.effectiveQuantity);
      const cost = safeNonNegative(item.costTotal);

      const entry = accumulator.get(serviceKey) || {
        serviceId: serviceKey,
        serviceName: item.serviceName || srv?.name || 'Custom Service',
        categoryName,
        revenue: 0,
        unitsSold: 0,
        costTotal: 0,
        orderIds: new Set<string>(),
      };

      entry.revenue = roundCurrency(entry.revenue + lineRevenue);
      entry.unitsSold = Number((entry.unitsSold + qty).toFixed(2));
      entry.costTotal = roundCurrency(entry.costTotal + cost);
      entry.orderIds.add(t.id);
      accumulator.set(serviceKey, entry);

      totalUnitsSold = Number((totalUnitsSold + qty).toFixed(2));
      totalServiceRevenue = roundCurrency(totalServiceRevenue + lineRevenue);
      totalMaterialCost = roundCurrency(totalMaterialCost + cost);
    }
  }

  const serviceMetrics: TopSellingServiceMetric[] = Array.from(accumulator.values()).map((entry) => {
    const grossProfit = roundCurrency(entry.revenue - entry.costTotal);
    const revenueSharePercent =
      totalServiceRevenue > 0
        ? Number(((entry.revenue / totalServiceRevenue) * 100).toFixed(1))
        : 0;
    const averageSellingPrice =
      entry.unitsSold > 0 ? roundCurrency(entry.revenue / entry.unitsSold) : 0;

    return {
      serviceId: entry.serviceId,
      serviceName: entry.serviceName,
      categoryName: entry.categoryName,
      revenue: entry.revenue,
      unitsSold: entry.unitsSold,
      orderCount: entry.orderIds.size,
      costTotal: entry.costTotal,
      grossProfit,
      revenueSharePercent,
      averageSellingPrice,
    };
  });

  const safeLimit = Math.max(1, Math.min(20, maxTopServices));
  const topServicesByRevenue = [...serviceMetrics]
    .sort((a, b) => {
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold;
      return a.serviceName.localeCompare(b.serviceName);
    })
    .slice(0, safeLimit);

  const topServicesByUnits = [...serviceMetrics]
    .sort((a, b) => {
      if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold;
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      return a.serviceName.localeCompare(b.serviceName);
    })
    .slice(0, safeLimit);

  const totalRevenue = dailyTrend.totalRevenue;
  const totalOrders = dailyTrend.totalOrders;
  const averageOrderValue = totalOrders > 0 ? roundCurrency(totalRevenue / totalOrders) : 0;
  const grossProfit = roundCurrency(totalRevenue - totalMaterialCost);
  const grossMarginPercent =
    totalRevenue > 0 ? Number(((grossProfit / totalRevenue) * 100).toFixed(1)) : null;

  return {
    daysWindow: dailyTrend.days.length,
    dateFrom: startKey,
    dateTo: endKey,
    dailyTrend,
    topServicesByRevenue,
    topServicesByUnits,
    totalRevenue,
    totalOrders,
    totalUnitsSold,
    averageOrderValue,
    topService: topServicesByRevenue[0] ?? null,
    grossProfit,
    grossMarginPercent,
  };
}

export interface SevenDaySalesDayPoint extends DailyRevenuePoint {
  weekday: string;
  axisLabel: string;
}

export interface SevenDaySalesSummary {
  days: SevenDaySalesDayPoint[];
  totalRevenue: number;
  totalCashReceived: number;
  totalOrders: number;
  activeSalesDays: number;
  averageDailyRevenue: number;
  averageOrderValue: number;
  todayRevenue: number;
  todayOrders: number;
  peakDay: SevenDaySalesDayPoint | null;
  growthPercent: number | null;
}

/**
 * Computes a 7-day daily sales summary series (last 7 calendar days inclusive of today)
 * with weekday labels, zero-filled days, and KPI totals for the main POS dashboard chart.
 */
export function computeSevenDaySalesSummary(params: {
  transactions: Transaction[];
  expenses?: ExpenseRecord[];
  nowMs?: number;
}): SevenDaySalesSummary {
  const { transactions, expenses = [], nowMs = Date.now() } = params;
  const series = computeDailyRevenueSeries({
    transactions,
    expenses,
    days: 7,
    nowMs,
  });

  const days: SevenDaySalesDayPoint[] = series.days.map((point) => {
    const utcMs = parseUtcDateKeyMs(point.date);
    const weekday = Number.isFinite(utcMs)
      ? new Date(utcMs).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
      : point.label;
    const dayOfMonth = Number.isFinite(utcMs) ? new Date(utcMs).getUTCDate() : '';
    return {
      ...point,
      weekday,
      axisLabel: dayOfMonth !== '' ? `${weekday} ${dayOfMonth}` : point.label,
    };
  });

  const averageOrderValue =
    series.totalOrders > 0 ? roundCurrency(series.totalRevenue / series.totalOrders) : 0;
  const todayPoint = days.length > 0 ? days[days.length - 1] : null;
  const peakDay =
    series.peakDay
      ? (days.find((d) => d.date === series.peakDay?.date) ?? null)
      : null;

  return {
    days,
    totalRevenue: series.totalRevenue,
    totalCashReceived: series.totalCashReceived,
    totalOrders: series.totalOrders,
    activeSalesDays: series.activeSalesDays,
    averageDailyRevenue: series.averageDailyRevenue,
    averageOrderValue,
    todayRevenue: todayPoint ? todayPoint.revenue : 0,
    todayOrders: todayPoint ? todayPoint.orderCount : 0,
    peakDay,
    growthPercent: series.growthPercent,
  };
}



