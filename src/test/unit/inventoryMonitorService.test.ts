import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createInventoryMonitorService,
  evaluateCriticalSupplyThresholds,
  isCriticalPrintingSupply,
  resolveReorderThreshold,
} from '../../services/inventoryMonitorService.ts';
import type { InventoryItem } from '../../types/inventory.ts';

function buildSupplyItem(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: overrides.id ?? 'inv-1',
    sku: overrides.sku ?? 'SUP-001',
    name: overrides.name ?? 'A4 Bond Paper 80gsm',
    category: overrides.category ?? 'Paper Media',
    itemType: overrides.itemType ?? 'consumable',
    unit: overrides.unit ?? 'reams',
    quantityOnHand: overrides.quantityOnHand ?? 10,
    reorderLevel: overrides.reorderLevel ?? 15,
    reorderThreshold: overrides.reorderThreshold,
    minimumThreshold: overrides.minimumThreshold ?? 5,
    reorderQuantity: overrides.reorderQuantity ?? 30,
    unitCost: overrides.unitCost ?? 180,
    supplier: overrides.supplier ?? 'PaperPro Supply',
    updatedAt: overrides.updatedAt ?? '2026-11-30T10:00:00.000Z',
    ...overrides,
  };
}

describe('inventoryMonitorService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('identifies critical printing supplies and resolves reorder thresholds cleanly', () => {
    const consumable = buildSupplyItem({ itemType: 'consumable', reorderLevel: 20 });
    const configuredProduct = buildSupplyItem({
      id: 'inv-2',
      itemType: 'finished_product',
      reorderLevel: 0,
      reorderThreshold: 8,
      minimumThreshold: 0,
    });
    const unmonitoredFinished = buildSupplyItem({
      id: 'inv-3',
      itemType: 'finished_product',
      reorderLevel: 0,
      reorderThreshold: 0,
      minimumThreshold: 0,
    });

    expect(isCriticalPrintingSupply(consumable)).toBe(true);
    expect(isCriticalPrintingSupply(configuredProduct)).toBe(true);
    expect(isCriticalPrintingSupply(unmonitoredFinished)).toBe(false);
    expect(resolveReorderThreshold(configuredProduct)).toBe(8);
  });

  it('evaluates supplies below reorder threshold and distinguishes warning vs critical severity', () => {
    const items: InventoryItem[] = [
      buildSupplyItem({
        id: 'sup-healthy',
        name: 'Glossy Sticker Roll',
        quantityOnHand: 25,
        reorderLevel: 15,
        minimumThreshold: 5,
      }),
      buildSupplyItem({
        id: 'sup-warning',
        name: 'Cyan Eco-Solvent Ink',
        quantityOnHand: 10,
        reorderLevel: 15,
        minimumThreshold: 5,
        reorderQuantity: 20,
      }),
      buildSupplyItem({
        id: 'sup-critical',
        name: 'Tarpaulin Vinyl 13oz',
        quantityOnHand: 3,
        reorderLevel: 12,
        minimumThreshold: 6,
        reorderQuantity: 25,
      }),
      buildSupplyItem({
        id: 'sup-empty',
        name: 'Laminating Film Matte',
        quantityOnHand: 0,
        reorderLevel: 10,
        minimumThreshold: 4,
      }),
    ];

    const evaluation = evaluateCriticalSupplyThresholds(items, new Date('2026-12-01T08:00:00.000Z'));

    expect(evaluation.checkedAt).toBe('2026-12-01T08:00:00.000Z');
    expect(evaluation.monitoredSupplyCount).toBe(4);
    expect(evaluation.triggeredAlerts).toHaveLength(3);
    expect(evaluation.criticalCount).toBe(2);
    expect(evaluation.warningCount).toBe(1);

    // Sorted critical + out of stock first
    expect(evaluation.triggeredAlerts[0]).toMatchObject({
      inventoryItemId: 'sup-empty',
      severity: 'critical',
      isOutOfStock: true,
      isBelowMinimum: true,
      isBelowReorderThreshold: true,
    });
    expect(evaluation.triggeredAlerts[1]).toMatchObject({
      inventoryItemId: 'sup-critical',
      severity: 'critical',
      isBelowMinimum: true,
      isBelowReorderThreshold: true,
      shortfall: 9,
      suggestedReorderQty: 25,
    });
    expect(evaluation.triggeredAlerts[2]).toMatchObject({
      inventoryItemId: 'sup-warning',
      severity: 'warning',
      isBelowMinimum: false,
      isBelowReorderThreshold: true,
      shortfall: 5,
    });
  });

  it('polls inventory in the background, deduplicates unchanged alerts, and alerts on newly breached or worsened supplies', () => {
    vi.useFakeTimers();

    let liveInventory: InventoryItem[] = [
      buildSupplyItem({
        id: 'sup-ink',
        name: 'Magenta Ink Bottle',
        quantityOnHand: 20,
        reorderLevel: 12,
        minimumThreshold: 4,
      }),
    ];

    const onEvaluate = vi.fn();
    const onAlertTriggered = vi.fn();

    const service = createInventoryMonitorService({
      getInventory: () => liveInventory,
      intervalMs: 10_000,
      onEvaluate,
      onAlertTriggered,
    });

    service.start();
    expect(service.isRunning()).toBe(true);
    expect(onEvaluate).toHaveBeenCalledTimes(1);
    expect(onAlertTriggered).not.toHaveBeenCalled();

    // Advance one interval with stock still healthy -> no duplicate alert trigger
    vi.advanceTimersByTime(10_000);
    expect(onEvaluate).toHaveBeenCalledTimes(2);
    expect(onAlertTriggered).not.toHaveBeenCalled();

    // Stock drops below reorder threshold -> triggers warning alert
    liveInventory = [
      buildSupplyItem({
        id: 'sup-ink',
        name: 'Magenta Ink Bottle',
        quantityOnHand: 8,
        reorderLevel: 12,
        minimumThreshold: 4,
      }),
    ];

    vi.advanceTimersByTime(10_000);
    expect(onAlertTriggered).toHaveBeenCalledTimes(1);
    expect(onAlertTriggered.mock.calls[0][0]).toHaveLength(1);
    expect(onAlertTriggered.mock.calls[0][0][0]).toMatchObject({
      inventoryItemId: 'sup-ink',
      severity: 'warning',
      quantityOnHand: 8,
    });

    // Next interval with same quantity should not re-toast
    vi.advanceTimersByTime(10_000);
    expect(onAlertTriggered).toHaveBeenCalledTimes(1);

    // Drops further below minimum -> triggers critical escalation
    liveInventory = [
      buildSupplyItem({
        id: 'sup-ink',
        name: 'Magenta Ink Bottle',
        quantityOnHand: 2,
        reorderLevel: 12,
        minimumThreshold: 4,
      }),
    ];

    vi.advanceTimersByTime(10_000);
    expect(onAlertTriggered).toHaveBeenCalledTimes(2);
    expect(onAlertTriggered.mock.calls[1][0][0]).toMatchObject({
      inventoryItemId: 'sup-ink',
      severity: 'critical',
      quantityOnHand: 2,
    });

    service.stop();
    expect(service.isRunning()).toBe(false);
    vi.advanceTimersByTime(20_000);
    expect(onEvaluate).toHaveBeenCalledTimes(5);
  });
});
