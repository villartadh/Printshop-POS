import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Eye,
  EyeOff,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { evaluateCriticalSupplyThresholds } from '../../services/inventoryMonitorService.ts';
import { computeDashboardMetrics } from '../../shared/financeModel.ts';
import { computePredictiveReorderForecasts } from '../../shared/predictiveReorderEngine.ts';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import type { Transaction } from '../../shared/types.ts';
import { Button, Card, StatusIndicator } from '../../components/ui/Primitives.tsx';
import { BreakdownBarList } from '../../components/ui/Charts.tsx';
import { SalesOverviewDashboard } from '../../components/finance/SalesOverviewDashboard.tsx';
import { InventorySupplierChart } from '../../components/dashboard/InventorySupplierChart.tsx';
import { DailySalesSummaryChart } from '../../components/dashboard/DailySalesSummaryChart.tsx';
import { BelowReorderInventoryWidget } from '../../components/dashboard/BelowReorderInventoryWidget.tsx';
import { DataTable } from '../../components/ui/DataTable.tsx';
import { Modal } from '../../components/ui/Overlays.tsx';
import { ReceiptModal } from '../receipts/ReceiptModal.tsx';

export const DashboardModule: React.FC = () => {
  const {
    session,
    settings,
    transactions,
    printJobs,
    inventory,
    services,
    categories,
    stockMovements,
    expenses,
    customers,
    setActiveModule,
    saveSettings,
    hasPermission,
    belowMinimumItems,
    hasSimultaneousThresholdBreach,
    supplyReorderAlerts,
    supplyMonitorEvaluation,
    runSupplyMonitorCheck,
    openReorderRequestModal,
  } = useApp();

  const taxCurr = settings.taxAndCurrency;
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null);
  const [range, setRange] = useState<'today' | 'week' | 'month'>('month');

  const widgets = useMemo(
    () => [...settings.dashboardWidgets].sort((a, b) => a.order - b.order),
    [settings.dashboardWidgets],
  );

  const validSales = useMemo(
    () =>
      transactions.filter(
        (t) => t.type === 'sale' && t.paymentStatus !== 'voided' && t.paymentStatus !== 'refunded',
      ),
    [transactions],
  );

  const metrics = useMemo(
    () =>
      computeDashboardMetrics({
        validSales,
        expenses,
        customers,
        printJobs,
        inventory,
        range,
      }),
    [validSales, expenses, customers, printJobs, inventory, range],
  );

  const predictiveForecasts = useMemo(
    () =>
      computePredictiveReorderForecasts({
        inventory,
        transactions,
        services,
        stockMovements,
      }),
    [inventory, transactions, services, stockMovements],
  );

  const nearingForecasts = useMemo(
    () => predictiveForecasts.filter((f) => f.isNearingThreshold),
    [predictiveForecasts],
  );

  const forecastMap = useMemo(
    () => new Map(predictiveForecasts.map((f) => [f.inventoryItemId, f])),
    [predictiveForecasts],
  );

  const fallbackMonitorEval = useMemo(
    () => evaluateCriticalSupplyThresholds(inventory),
    [inventory],
  );
  const effectiveMonitorEval = supplyMonitorEvaluation ?? fallbackMonitorEval;
  const activeSupplyAlerts = supplyReorderAlerts ?? fallbackMonitorEval.triggeredAlerts;

  const toggleWidget = async (id: string) => {
    const nextWidgets = settings.dashboardWidgets.map((w) =>
      w.id === id ? { ...w, visible: !w.visible } : w,
    );
    await saveSettings({ ...settings, dashboardWidgets: nextWidgets });
  };

  const moveWidget = async (id: string, dir: -1 | 1) => {
    const ordered = [...widgets];
    const idx = ordered.findIndex((w) => w.id === id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= ordered.length) return;
    const temp = ordered[idx];
    ordered[idx] = ordered[swapIdx];
    ordered[swapIdx] = temp;
    const reindexed = ordered.map((w, i) => ({ ...w, order: i }));
    await saveSettings({ ...settings, dashboardWidgets: reindexed });
  };

  const isVisible = (id: string) => widgets.find((w) => w.id === id)?.visible !== false;

  const canModifyInventory = hasPermission ? hasPermission('modify_inventory') : false;
  const canViewAnalytics = session ? hasPermission('view_analytics') : true;

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--pos-text)]">
            {settings.branding.businessName} Overview
          </h1>
          <p className="text-xs text-[var(--pos-text-muted)]">
            Sales summary, print queue, and stock alerts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['today', 'week', 'month'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize cursor-pointer ${
                  range === r
                    ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                    : 'text-[var(--pos-text-muted)]'
                }`}
              >
                {r === 'today' ? 'Today' : r === 'week' ? '7 Days' : '30 Days'}
              </button>
            ))}
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCustomizeOpen(true)}
            title="Show, hide, or reorder dashboard cards"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Customize</span>
          </Button>
          <Button size="sm" onClick={() => setActiveModule('pos')}>
            Quick Sale
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {/* Background Inventory Monitor Visual Alert Panel */}
      {(activeSupplyAlerts.length > 0 || hasSimultaneousThresholdBreach) && (
        <section
          role="alert"
          data-testid="dashboard-supply-reorder-alerts"
          style={{ borderRadius: 'var(--pos-radius)' }}
          className={`p-4 border space-y-3 ${
            effectiveMonitorEval.criticalCount > 0 || hasSimultaneousThresholdBreach
              ? 'border-[var(--pos-error)]/35 bg-[var(--pos-error)]/[0.06]'
              : 'border-[#D97706]/35 bg-[#D97706]/[0.06]'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  effectiveMonitorEval.criticalCount > 0 || hasSimultaneousThresholdBreach
                    ? 'text-[var(--pos-error)]'
                    : 'text-[#D97706]'
                }`}
              />
              <div className="min-w-0">
                <div
                  className={`text-xs font-semibold ${
                    effectiveMonitorEval.criticalCount > 0 || hasSimultaneousThresholdBreach
                      ? 'text-[var(--pos-error)]'
                      : 'text-[#B45309] dark:text-[#FBBF24]'
                  }`}
                >
                  {hasSimultaneousThresholdBreach
                    ? `${belowMinimumItems.length} Critical Supplies Below Minimum · ${activeSupplyAlerts.length} Below Reorder Threshold`
                    : `${activeSupplyAlerts.length} Printing ${
                        activeSupplyAlerts.length === 1 ? 'Supply' : 'Supplies'
                      } Below Reorder Threshold`}
                </div>
                <div className="text-[11px] text-[var(--pos-text-muted)] font-mono-num mt-0.5">
                  Monitored {effectiveMonitorEval.monitoredSupplyCount} supplies · Last check{' '}
                  {new Date(effectiveMonitorEval.checkedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {runSupplyMonitorCheck && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => runSupplyMonitorCheck()}
                  title="Run inventory threshold check now"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Check Now
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setActiveModule('inventory')}
              >
                Inspect Stock
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  openReorderRequestModal(
                    belowMinimumItems.length > 0 ? 'below_minimum' : 'all_low_stock',
                  )
                }
              >
                <ClipboardList className="w-3.5 h-3.5" />
                Generate Reorder List
              </Button>
            </div>
          </div>

          <div className="divide-y divide-[var(--pos-border)] border-t border-[var(--pos-border)] pt-2">
            {activeSupplyAlerts.slice(0, 5).map((alert) => (
              <div
                key={alert.inventoryItemId}
                className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-[var(--pos-text)]">{alert.name}</span>
                  <span className="text-[var(--pos-text-muted)] font-mono-num">
                    {' '}
                    · {alert.sku} · {alert.category}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0 font-mono-num">
                  <span className="text-[var(--pos-text-muted)]">
                    Stock{' '}
                    <strong className="text-[var(--pos-text)]">
                      {alert.quantityOnHand}
                    </strong>{' '}
                    / Reorder {alert.reorderThreshold} {alert.unit}
                  </span>
                  <StatusIndicator
                    tone={alert.severity === 'critical' ? 'error' : 'warning'}
                    label={
                      alert.isOutOfStock
                        ? 'Out of stock'
                        : alert.isBelowMinimum
                          ? 'Critical'
                          : 'Below reorder'
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Render Widgets in Configured Order */}
      {widgets.map((widget) => {
        if (!widget.visible) return null;

        if (widget.id === 'kpis') {
          return (
            <div key={widget.id} className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Card>
                <div className="text-xs text-[var(--pos-text-muted)]">Today&apos;s Sales</div>
                <div className="text-xl font-bold font-mono-num text-[var(--pos-text)] mt-1">
                  {formatCurrency(metrics.todaySales, taxCurr)}
                </div>
                <div className="text-[11px] text-[var(--pos-text-muted)] mt-1">
                  Weekly {formatCurrency(metrics.weeklySales, taxCurr)}
                </div>
              </Card>
              <Card>
                <div className="text-xs text-[var(--pos-text-muted)]">Monthly Sales</div>
                <div className="text-xl font-bold font-mono-num text-[var(--pos-text)] mt-1">
                  {formatCurrency(metrics.monthlySales, taxCurr)}
                </div>
                <div className="text-[11px] text-[var(--pos-text-muted)] mt-1">
                  {metrics.totalTransactions} completed sales
                </div>
              </Card>
              <Card>
                <div className="text-xs text-[var(--pos-text-muted)]">Gross / Net Profit</div>
                <div className="text-xl font-bold font-mono-num text-[#16A34A] mt-1">
                  {formatCurrency(metrics.netProfit, taxCurr)}
                </div>
                <div className="text-[11px] text-[var(--pos-text-muted)] mt-1">
                  Gross {formatCurrency(metrics.grossProfit, taxCurr)} · Exp{' '}
                  {formatCurrency(metrics.totalExpenses, taxCurr)}
                </div>
              </Card>
              <Card>
                <div className="text-xs text-[var(--pos-text-muted)]">Jobs & Receivables</div>
                <div className="text-xl font-bold font-mono-num text-[var(--pos-text)] mt-1">
                  {metrics.pendingJobsCount} active
                </div>
                <div className="text-[11px] text-[var(--pos-text-muted)] mt-1">
                  {metrics.completedJobsCount} done · {formatCurrency(metrics.outstandingBalances, taxCurr)} due
                </div>
              </Card>
            </div>
          );
        }

        if (widget.id === 'daily_sales_7d' || widget.id === 'reorder_watchlist') {
          const salesIdx = widgets.findIndex((w) => w.id === 'daily_sales_7d' && w.visible);
          const reorderIdx = widgets.findIndex((w) => w.id === 'reorder_watchlist' && w.visible);
          const bothVisible = salesIdx !== -1 && reorderIdx !== -1;

          if (bothVisible) {
            const firstId = salesIdx <= reorderIdx ? 'daily_sales_7d' : 'reorder_watchlist';
            if (widget.id !== firstId) return null;

            const salesNode = (
              <DailySalesSummaryChart
                key="daily_sales_7d"
                transactions={transactions}
                expenses={expenses}
                taxCurrency={taxCurr}
                canViewAnalytics={canViewAnalytics}
                onOpenPos={() => setActiveModule('pos')}
                className="lg:col-span-7"
              />
            );
            const reorderNode = (
              <BelowReorderInventoryWidget
                key="reorder_watchlist"
                items={inventory}
                canModifyInventory={canModifyInventory}
                onInspectStock={() => setActiveModule('inventory')}
                onGenerateReorder={(scope) => openReorderRequestModal(scope)}
                className="lg:col-span-5"
              />
            );

            return (
              <div
                key="executive-sales-reorder-row"
                className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
              >
                {firstId === 'daily_sales_7d' ? (
                  <>
                    {salesNode}
                    {reorderNode}
                  </>
                ) : (
                  <>
                    {reorderNode}
                    {salesNode}
                  </>
                )}
              </div>
            );
          }

          if (widget.id === 'daily_sales_7d') {
            return (
              <DailySalesSummaryChart
                key={widget.id}
                transactions={transactions}
                expenses={expenses}
                taxCurrency={taxCurr}
                canViewAnalytics={canViewAnalytics}
                onOpenPos={() => setActiveModule('pos')}
              />
            );
          }

          return (
            <BelowReorderInventoryWidget
              key={widget.id}
              items={inventory}
              canModifyInventory={canModifyInventory}
              onInspectStock={() => setActiveModule('inventory')}
              onGenerateReorder={(scope) => openReorderRequestModal(scope)}
            />
          );
        }

        if (widget.id === 'sales_trend') {
          return (
            <Card key={widget.id}>
              <SalesOverviewDashboard
                transactions={transactions}
                services={services}
                categories={categories}
                expenses={expenses}
                taxCurrency={taxCurr}
                defaultWindowDays={range === 'week' ? 7 : 30}
                canViewAnalytics={canViewAnalytics}
                showTopServices={isVisible('top_services')}
                onOpenPos={() => setActiveModule('pos')}
              />
            </Card>
          );
        }

        if (widget.id === 'top_services' && isVisible('top_services') && !isVisible('sales_trend')) {
          return (
            <div key={widget.id} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <h2 className="text-sm font-semibold text-[var(--pos-text)] mb-3">
                  Best-Selling Services
                </h2>
                <BreakdownBarList items={metrics.topServices} taxCurrency={taxCurr} />
              </Card>

              {isVisible('payment_breakdown') && (
                <Card>
                  <h2 className="text-sm font-semibold text-[var(--pos-text)] mb-3">
                    Payment Method Breakdown
                  </h2>
                  <BreakdownBarList items={metrics.paymentBreakdown} taxCurrency={taxCurr} />
                </Card>
              )}
            </div>
          );
        }

        if (widget.id === 'payment_breakdown' && (isVisible('sales_trend') || !isVisible('top_services'))) {
          return (
            <Card key={widget.id}>
              <h2 className="text-sm font-semibold text-[var(--pos-text)] mb-3">
                Payment Method Breakdown
              </h2>
              <BreakdownBarList items={metrics.paymentBreakdown} taxCurrency={taxCurr} />
            </Card>
          );
        }

        if (widget.id === 'pending_jobs') {
          const activeJobs = printJobs
            .filter((j) => !['completed', 'cancelled'].includes(j.productionStatus))
            .slice(0, 5);
          return (
            <Card key={widget.id}>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-[var(--pos-text)]">
                  Pending Print Jobs ({metrics.pendingJobsCount})
                </h2>
                <Button variant="ghost" size="sm" onClick={() => setActiveModule('jobs')}>
                  Open Queue
                </Button>
              </div>
              {activeJobs.length === 0 ? (
                <p className="text-xs text-[var(--pos-text-muted)] py-4">
                  No pending print jobs in the production queue.
                </p>
              ) : (
                <div className="divide-y divide-[var(--pos-border)]">
                  {activeJobs.map((job) => (
                    <div key={job.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[var(--pos-text)] truncate">
                          {job.jobOrderNumber} · {job.title}
                        </div>
                        <div className="text-xs text-[var(--pos-text-muted)] truncate">
                          {job.customerName} · Due {new Date(job.deadline).toLocaleDateString()}
                        </div>
                      </div>
                      <StatusIndicator
                        tone={job.productionStatus === 'ready_for_pickup' ? 'success' : 'warning'}
                        label={job.productionStatus.replace(/_/g, ' ')}
                      />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          );
        }

        if (widget.id === 'low_stock') {
          const displayedAlerts =
            nearingForecasts.length > 0
              ? nearingForecasts
              : metrics.lowStockItems.map((item) => forecastMap.get(item.id)).filter(Boolean);

          return (
            <Card key={widget.id}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--pos-text)]">
                    Predictive Reorder &amp; Low-Stock Alerts ({displayedAlerts.length})
                  </h2>
                  <p className="text-[11px] text-[var(--pos-text-muted)]">
                    Velocity-based reorder suggestions for items nearing or below threshold
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {canModifyInventory && displayedAlerts.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        openReorderRequestModal(
                          belowMinimumItems.length >= 2
                            ? 'below_minimum'
                            : 'nearing_threshold',
                        )
                      }
                    >
                      <ClipboardList className="w-3.5 h-3.5" />
                      Reorder Request List
                    </Button>
                  )}
                  {canModifyInventory && (
                    <Button variant="ghost" size="sm" onClick={() => setActiveModule('inventory')}>
                      Manage Stock
                    </Button>
                  )}
                </div>
              </div>
              {displayedAlerts.length === 0 ? (
                <p className="text-xs text-[var(--pos-text-muted)] py-3">
                  All consumables and supplies have healthy runway above reorder thresholds.
                </p>
              ) : (
                <div className="divide-y divide-[var(--pos-border)]">
                  {displayedAlerts.map((f) => {
                    if (!f) return null;
                    return (
                      <div
                        key={f.inventoryItemId}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--pos-text)] truncate">
                            {f.name}
                          </div>
                          <div className="text-xs text-[var(--pos-text-muted)] font-mono-num">
                            {f.sku} · Reorder {f.reorderLevel} {f.unit}
                            {f.minimumThreshold > 0 ? ` · Min ${f.minimumThreshold} ${f.unit}` : ''}
                            {f.weightedDailyVelocity > 0
                              ? ` · ${f.weightedDailyVelocity}/day (${
                                  f.daysUntilStockout !== null ? `~${f.daysUntilStockout}d left` : 'active'
                                })`
                              : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {f.suggestedOrderQty > 0 && (
                            <span className="text-xs font-mono-num font-semibold text-[var(--pos-primary)]">
                              Suggest +{f.suggestedOrderQty} {f.unit}
                            </span>
                          )}
                          <StatusIndicator
                            tone={
                              f.currentStock <= 0 || f.isBelowMinimum
                                ? 'error'
                                : 'warning'
                            }
                            label={
                              f.currentStock <= 0
                                ? `Out of stock (${f.currentStock} ${f.unit})`
                                : f.isBelowMinimum
                                  ? `Below min (${f.currentStock} ${f.unit})`
                                  : f.isAtReorder
                                    ? `Low (${f.currentStock} ${f.unit})`
                                    : `${f.daysUntilThreshold ?? 0}d to threshold (${f.currentStock} ${f.unit})`
                            }
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          );
        }

        if (widget.id === 'inventory_by_supplier') {
          return (
            <Card key={widget.id}>
              <InventorySupplierChart
                items={inventory}
                taxCurrency={taxCurr}
                onManageInventory={() => setActiveModule('inventory')}
              />
            </Card>
          );
        }

        if (widget.id === 'recent_transactions') {
          return (
            <div key={widget.id} className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--pos-text)]">
                  Recent Transactions
                </h2>
                <span className="text-xs text-[var(--pos-text-muted)]">
                  Click any row for receipt or void/refund
                </span>
              </div>
              <DataTable
                rows={transactions.filter((t) => t.type === 'sale').slice(0, 8)}
                rowKey={(t) => t.id}
                onRowClick={(t) => setSelectedTxn(t)}
                columns={[
                  {
                    key: 'receipt',
                    label: 'Order #',
                    render: (t) => (
                      <div>
                        <div className="font-mono-num font-semibold text-xs">{t.receiptNumber}</div>
                        <div className="text-[11px] text-[var(--pos-text-muted)]">
                          {new Date(t.createdAt).toLocaleString()}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: 'customer',
                    label: 'Customer',
                    render: (t) => <span>{t.customerName}</span>,
                  },
                  {
                    key: 'items',
                    label: 'Items',
                    hideOnMobile: true,
                    render: (t) => (
                      <span className="text-xs text-[var(--pos-text-muted)]">
                        {t.items.length} item(s)
                      </span>
                    ),
                  },
                  {
                    key: 'status',
                    label: 'Status',
                    render: (t) => (
                      <StatusIndicator
                        tone={
                          t.paymentStatus === 'paid'
                            ? 'success'
                            : t.paymentStatus === 'partial'
                              ? 'warning'
                              : 'error'
                        }
                        label={t.paymentStatus}
                      />
                    ),
                  },
                  {
                    key: 'total',
                    label: 'Total',
                    align: 'right',
                    render: (t) => (
                      <span className="font-mono-num font-semibold">
                        {formatCurrency(t.totalAmount, taxCurr)}
                      </span>
                    ),
                  },
                ]}
              />
            </div>
          );
        }

        return null;
      })}

      {/* Customize Widgets Modal */}
      <Modal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        title="Customize Dashboard Widgets"
        subtitle="Reorder or hide dashboard cards"
        maxWidth="sm"
        footer={
          <Button size="sm" onClick={() => setCustomizeOpen(false)}>
            Done
          </Button>
        }
      >
        <div className="space-y-2">
          {widgets.map((w, idx) => (
            <div
              key={w.id}
              className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-[var(--pos-border)]"
            >
              <span className="text-sm font-medium text-[var(--pos-text)]">{w.label}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => void moveWidget(w.id, -1)}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={idx === widgets.length - 1}
                  onClick={() => void moveWidget(w.id, 1)}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void toggleWidget(w.id)}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {w.visible ? (
                    <Eye className="w-4 h-4 text-[var(--pos-primary)]" />
                  ) : (
                    <EyeOff className="w-4 h-4 text-[var(--pos-text-muted)]" />
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      </Modal>

      {/* Transaction Action / Receipt Modal */}
      <ReceiptModal
        open={Boolean(selectedTxn)}
        onClose={() => setSelectedTxn(null)}
        transaction={selectedTxn}
      />
    </div>
  );
};
