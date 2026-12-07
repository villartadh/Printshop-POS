import { describe, expect, it } from 'vitest';
import { computeSevenDaySalesSummary } from '../../shared/financeModel.ts';
import { getItemsBelowReorderThreshold } from '../../shared/inventoryModel.ts';
import { DEMO_SERVICES } from '../../shared/defaults.ts';
import type { InventoryItem, Transaction } from '../../shared/types.ts';

function makeSale(params: {
  id: string;
  createdAt: string;
  totalAmount: number;
  amountPaid?: number;
  paymentStatus?: Transaction['paymentStatus'];
  type?: Transaction['type'];
}): Transaction {
  return {
    id: params.id,
    receiptNumber: `OR-${params.id}`,
    clientMutationId: `mut-${params.id}`,
    type: params.type ?? 'sale',
    customerId: null,
    customerName: 'Walk-in Customer',
    cashierId: 'usr-cashier',
    cashierName: 'Cashier',
    shiftId: null,
    items: [
      {
        id: `ci-${params.id}`,
        serviceId: DEMO_SERVICES[0].id,
        sku: DEMO_SERVICES[0].sku,
        serviceName: DEMO_SERVICES[0].name,
        pricingMethod: 'per_page',
        unitLabel: 'page',
        unitPrice: params.totalAmount,
        effectiveQuantity: 1,
        displaySummary: '1 page',
        config: {
          quantity: 1,
          pages: 1,
          copies: 1,
          width: 1,
          height: 1,
          dimensionUnit: 'ft',
          selectedAttributes: {},
          isRush: false,
          designFee: 0,
          laborFee: 0,
          notes: '',
        },
        discountType: 'none',
        discountValue: 0,
        lineSubtotal: params.totalAmount,
        lineDiscount: 0,
        lineTotal: params.totalAmount,
        costTotal: Number((params.totalAmount * 0.25).toFixed(2)),
        requiresProductionJob: false,
        consumables: [],
      },
    ],
    subtotal: params.totalAmount,
    itemDiscountsTotal: 0,
    orderDiscountType: 'none',
    orderDiscountValue: 0,
    orderDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: params.totalAmount,
    amountPaid: params.amountPaid ?? params.totalAmount,
    changeAmount: 0,
    balanceDue: 0,
    paymentStatus: params.paymentStatus ?? 'paid',
    payments: [],
    notes: '',
    syncStatus: 'synced',
    createdAt: params.createdAt,
  };
}

function makeInventoryItem(overrides: Partial<InventoryItem> & { id: string; name: string }): InventoryItem {
  return {
    sku: `SKU-${overrides.id}`,
    category: 'Paper',
    itemType: 'consumable',
    unit: 'sheet',
    quantityOnHand: 100,
    reorderLevel: 50,
    minimumThreshold: 20,
    reorderQuantity: 200,
    unitCost: 1.5,
    supplier: 'PaperOne Supply',
    updatedAt: '2026-11-28T10:00:00.000Z',
    ...overrides,
  };
}

describe('computeSevenDaySalesSummary', () => {
  it('aggregates last 7 zero-filled calendar days, excludes voided/refunded/older orders, and calculates KPIs', () => {
    const nowMs = Date.UTC(2026, 10, 28, 15, 0, 0, 0); // 2026-11-28 (7-day window: Nov 22 .. Nov 28)

    const transactions: Transaction[] = [
      // Outside 7-day window (Nov 21) -> excluded
      makeSale({ id: 'old', createdAt: '2026-11-21T23:59:00.000Z', totalAmount: 5000 }),
      // Nov 22 (day 1)
      makeSale({ id: 'd1', createdAt: '2026-11-22T09:00:00.000Z', totalAmount: 700 }),
      // Nov 25 (day 4, peak day: 1200 + 800 = 2000)
      makeSale({ id: 'd4a', createdAt: '2026-11-25T10:00:00.000Z', totalAmount: 1200 }),
      makeSale({ id: 'd4b', createdAt: '2026-11-25T16:30:00.000Z', totalAmount: 800, amountPaid: 500, paymentStatus: 'partial' }),
      // Voided and refunded today -> excluded
      makeSale({ id: 'void', createdAt: '2026-11-28T10:00:00.000Z', totalAmount: 9999, paymentStatus: 'voided' }),
      makeSale({ id: 'refund', createdAt: '2026-11-28T11:00:00.000Z', totalAmount: 4444, paymentStatus: 'refunded' }),
      // Valid today (Nov 28)
      makeSale({ id: 'today', createdAt: '2026-11-28T13:00:00.000Z', totalAmount: 800 }),
    ];

    const summary = computeSevenDaySalesSummary({ transactions, nowMs });

    expect(summary.days).toHaveLength(7);
    expect(summary.days[0].date).toBe('2026-11-22');
    expect(summary.days[6].date).toBe('2026-11-28');
    expect(summary.days[0].weekday).toBe('Sun');
    expect(summary.days[6].weekday).toBe('Sat');

    expect(summary.totalRevenue).toBe(3500);
    expect(summary.totalCashReceived).toBe(3200);
    expect(summary.totalOrders).toBe(4);
    expect(summary.activeSalesDays).toBe(3);
    expect(summary.averageDailyRevenue).toBe(500);
    expect(summary.averageOrderValue).toBe(875);
    expect(summary.todayRevenue).toBe(800);
    expect(summary.todayOrders).toBe(1);
    expect(summary.peakDay?.date).toBe('2026-11-25');
    expect(summary.peakDay?.revenue).toBe(2000);
  });

  it('returns 7 zeroed days when there are no transactions', () => {
    const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0, 0);
    const summary = computeSevenDaySalesSummary({ transactions: [], nowMs });

    expect(summary.days).toHaveLength(7);
    expect(summary.totalRevenue).toBe(0);
    expect(summary.totalOrders).toBe(0);
    expect(summary.activeSalesDays).toBe(0);
    expect(summary.averageDailyRevenue).toBe(0);
    expect(summary.peakDay).toBeNull();
    expect(summary.days.every((d) => d.revenue === 0 && d.orderCount === 0)).toBe(true);
  });
});

describe('getItemsBelowReorderThreshold', () => {
  it('filters items below or at reorder threshold and sorts by urgency (out of stock -> below min -> below reorder)', () => {
    const items: InventoryItem[] = [
      makeInventoryItem({
        id: 'healthy',
        name: 'Healthy A4 Paper',
        quantityOnHand: 500,
        reorderLevel: 100,
        minimumThreshold: 50,
      }),
      makeInventoryItem({
        id: 'below-reorder',
        name: 'Glossy Photo 4R',
        quantityOnHand: 90,
        reorderLevel: 100,
        minimumThreshold: 40,
        reorderQuantity: 300,
      }),
      makeInventoryItem({
        id: 'critical',
        name: 'Cyan Eco Ink 1L',
        quantityOnHand: 2,
        reorderLevel: 6,
        minimumThreshold: 4,
        reorderQuantity: 12,
      }),
      makeInventoryItem({
        id: 'out',
        name: 'PVC ID Blank',
        quantityOnHand: 0,
        reorderLevel: 50,
        minimumThreshold: 20,
        reorderQuantity: 200,
      }),
    ];

    const entries = getItemsBelowReorderThreshold(items);

    expect(entries.map((e) => e.inventoryItemId)).toEqual([
      'out',
      'critical',
      'below-reorder',
    ]);

    expect(entries[0].severity).toBe('out_of_stock');
    expect(entries[0].deficit).toBe(50);
    expect(entries[0].stockRatioPercent).toBe(0);
    expect(entries[0].suggestedOrderQty).toBe(200);

    expect(entries[1].severity).toBe('critical_below_min');
    expect(entries[1].deficit).toBe(4);
    expect(entries[1].stockRatioPercent).toBe(33);

    expect(entries[2].severity).toBe('below_reorder');
    expect(entries[2].deficit).toBe(10);
    expect(entries[2].stockRatioPercent).toBe(90);
  });
});
