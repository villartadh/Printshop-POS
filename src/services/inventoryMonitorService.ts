import type { InventoryItem } from '../types/inventory.ts';

export type SupplyMonitorSeverity = 'critical' | 'warning';

export interface SupplyReorderAlertItem {
  inventoryItemId: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  quantityOnHand: number;
  reorderThreshold: number;
  minimumThreshold: number;
  shortfall: number;
  suggestedReorderQty: number;
  supplier: string;
  severity: SupplyMonitorSeverity;
  isOutOfStock: boolean;
  isBelowMinimum: boolean;
  isBelowReorderThreshold: boolean;
}

export interface InventoryMonitorEvaluation {
  checkedAt: string;
  monitoredSupplyCount: number;
  triggeredAlerts: SupplyReorderAlertItem[];
  criticalCount: number;
  warningCount: number;
  alertSignature: string;
}

export function resolveReorderThreshold(
  item: Pick<InventoryItem, 'reorderLevel' | 'reorderThreshold'>,
): number {
  const raw = item.reorderThreshold ?? item.reorderLevel ?? 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function isCriticalPrintingSupply(
  item: Pick<InventoryItem, 'itemType' | 'reorderLevel' | 'reorderThreshold' | 'minimumThreshold'>,
): boolean {
  if (!item) return false;
  if (item.itemType === 'consumable') return true;
  return resolveReorderThreshold(item) > 0 || (Number(item.minimumThreshold) || 0) > 0;
}

/**
 * Evaluates inventory items against their defined reorder thresholds and minimum thresholds.
 * Triggers an alert whenever stock counts for critical printing supplies drop below the defined reorder threshold.
 */
export function evaluateCriticalSupplyThresholds(
  items: InventoryItem[],
  now: Date = new Date(),
): InventoryMonitorEvaluation {
  const safeItems = Array.isArray(items) ? items.filter(Boolean) : [];
  const monitored = safeItems.filter(isCriticalPrintingSupply);
  const triggeredAlerts: SupplyReorderAlertItem[] = [];

  for (const item of monitored) {
    const stock = Math.max(0, Number(item.currentStock ?? item.quantityOnHand) || 0);
    const reorderThreshold = resolveReorderThreshold(item);
    const minimumThreshold = Math.max(0, Number(item.minimumThreshold) || 0);

    const isOutOfStock = stock <= 0;
    const isBelowMinimum = minimumThreshold > 0 && stock < minimumThreshold;
    const isBelowReorderThreshold =
      reorderThreshold > 0 ? stock < reorderThreshold : isOutOfStock;

    if (!isBelowReorderThreshold && !isBelowMinimum && !isOutOfStock) {
      continue;
    }

    const severity: SupplyMonitorSeverity =
      isOutOfStock || isBelowMinimum ? 'critical' : 'warning';
    const targetBaseline = Math.max(reorderThreshold, minimumThreshold);
    const shortfall = Math.max(0, Number((targetBaseline - stock).toFixed(2)));
    const configuredOrderQty = Math.max(0, Number(item.reorderQuantity) || 0);
    const suggestedReorderQty =
      configuredOrderQty > 0
        ? Math.max(configuredOrderQty, Math.ceil(shortfall))
        : Math.max(1, Math.ceil(targetBaseline * 2 - stock));

    triggeredAlerts.push({
      inventoryItemId: item.id,
      sku: item.sku,
      name: item.name,
      category: item.category || 'Supplies',
      unit: item.unit || 'unit',
      quantityOnHand: stock,
      reorderThreshold,
      minimumThreshold,
      shortfall,
      suggestedReorderQty,
      supplier: item.supplierInfo?.name || item.supplier || '',
      severity,
      isOutOfStock,
      isBelowMinimum,
      isBelowReorderThreshold,
    });
  }

  triggeredAlerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    if (a.isOutOfStock !== b.isOutOfStock) return a.isOutOfStock ? -1 : 1;
    const ratioA = a.reorderThreshold > 0 ? a.quantityOnHand / a.reorderThreshold : 0;
    const ratioB = b.reorderThreshold > 0 ? b.quantityOnHand / b.reorderThreshold : 0;
    if (Math.abs(ratioA - ratioB) > 0.001) return ratioA - ratioB;
    return a.name.localeCompare(b.name);
  });

  const criticalCount = triggeredAlerts.filter((a) => a.severity === 'critical').length;
  const warningCount = triggeredAlerts.length - criticalCount;
  const alertSignature = triggeredAlerts
    .map((a) => `${a.inventoryItemId}:${a.severity}:${a.quantityOnHand}`)
    .join('|');

  return {
    checkedAt: now.toISOString(),
    monitoredSupplyCount: monitored.length,
    triggeredAlerts,
    criticalCount,
    warningCount,
    alertSignature,
  };
}

export interface InventoryMonitorServiceOptions {
  getInventory: () => InventoryItem[];
  intervalMs?: number;
  onEvaluate?: (evaluation: InventoryMonitorEvaluation) => void;
  onAlertTriggered?: (
    newlyBreached: SupplyReorderAlertItem[],
    evaluation: InventoryMonitorEvaluation,
  ) => void;
}

export interface InventoryMonitorServiceController {
  start: () => void;
  stop: () => void;
  checkNow: () => InventoryMonitorEvaluation;
  isRunning: () => boolean;
}

/**
 * Background service that periodically monitors inventory stock levels against defined reorder thresholds
 * and fires alert callbacks whenever critical printing supplies drop below threshold.
 */
export function createInventoryMonitorService(
  options: InventoryMonitorServiceOptions,
): InventoryMonitorServiceController {
  const intervalMs = Math.max(1_000, options.intervalMs ?? 30_000);
  let timerId: ReturnType<typeof setInterval> | null = null;
  let lastAlertedMap = new Map<string, { severity: SupplyMonitorSeverity; qty: number }>();
  let initialized = false;

  const checkNow = (): InventoryMonitorEvaluation => {
    const evaluation = evaluateCriticalSupplyThresholds(options.getInventory());
    options.onEvaluate?.(evaluation);

    const newlyBreached: SupplyReorderAlertItem[] = [];
    const nextMap = new Map<string, { severity: SupplyMonitorSeverity; qty: number }>();

    for (const alert of evaluation.triggeredAlerts) {
      nextMap.set(alert.inventoryItemId, {
        severity: alert.severity,
        qty: alert.quantityOnHand,
      });

      const prev = lastAlertedMap.get(alert.inventoryItemId);
      const isNewBreach = !prev;
      const becameMoreSevere =
        prev &&
        ((prev.severity === 'warning' && alert.severity === 'critical') ||
          alert.quantityOnHand < prev.qty);

      if (initialized && (isNewBreach || becameMoreSevere)) {
        newlyBreached.push(alert);
      }
    }

    lastAlertedMap = nextMap;
    initialized = true;

    if (newlyBreached.length > 0) {
      options.onAlertTriggered?.(newlyBreached, evaluation);
    }

    return evaluation;
  };

  const start = () => {
    if (timerId !== null) return;
    checkNow();
    timerId = setInterval(() => {
      checkNow();
    }, intervalMs);
  };

  const stop = () => {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  return {
    start,
    stop,
    checkNow,
    isRunning: () => timerId !== null,
  };
}
