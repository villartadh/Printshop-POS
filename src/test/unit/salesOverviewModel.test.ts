import { describe, expect, it } from 'vitest';
import { computeSalesOverviewAnalytics } from '../../shared/financeModel.ts';
import { DEMO_CATEGORIES, DEMO_SERVICES } from '../../shared/defaults.ts';
import type { Transaction } from '../../shared/types.ts';

function buildMultiItemSale(params: {
  id: string;
  createdAt: string;
  paymentStatus?: Transaction['paymentStatus'];
  items: Array<{
    serviceId: string;
    serviceName: string;
    units: number;
    lineTotal: number;
    costTotal: number;
  }>;
}): Transaction {
  const totalAmount = params.items.reduce((sum, item) => sum + item.lineTotal, 0);
  return {
    id: params.id,
    receiptNumber: `OR-${params.id}`,
    clientMutationId: `mut-${params.id}`,
    type: 'sale',
    customerId: null,
    customerName: 'Walk-in Customer',
    cashierId: 'usr-mgr',
    cashierName: 'Studio Manager',
    shiftId: null,
    items: params.items.map((item, idx) => ({
      id: `ci-${params.id}-${idx}`,
      serviceId: item.serviceId,
      sku: `SKU-${idx}`,
      serviceName: item.serviceName,
      pricingMethod: 'per_piece',
      unitLabel: 'pc',
      unitPrice: item.units > 0 ? item.lineTotal / item.units : item.lineTotal,
      effectiveQuantity: item.units,
      displaySummary: `${item.units} units`,
      config: {
        quantity: item.units,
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
      lineSubtotal: item.lineTotal,
      lineDiscount: 0,
      lineTotal: item.lineTotal,
      costTotal: item.costTotal,
      requiresProductionJob: false,
      consumables: [],
    })),
    subtotal: totalAmount,
    itemDiscountsTotal: 0,
    orderDiscountType: 'none',
    orderDiscountValue: 0,
    orderDiscountAmount: 0,
    taxAmount: 0,
    totalAmount,
    amountPaid: totalAmount,
    changeAmount: 0,
    balanceDue: 0,
    paymentStatus: params.paymentStatus ?? 'paid',
    payments: [],
    notes: '',
    syncStatus: 'synced',
    createdAt: params.createdAt,
  };
}

describe('computeSalesOverviewAnalytics', () => {
  const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0, 0);

  it('aggregates daily revenue trends and ranks top-selling print services while excluding voided/refunded orders', () => {
    const transactions: Transaction[] = [
      buildMultiItemSale({
        id: 't1',
        createdAt: '2026-11-26T09:00:00.000Z',
        items: [
          {
            serviceId: 'srv-tarpaulin',
            serviceName: 'Tarpaulin',
            units: 40,
            lineTotal: 1600,
            costTotal: 400,
          },
          {
            serviceId: 'srv-bw-print',
            serviceName: 'B&W Print',
            units: 250,
            lineTotal: 500,
            costTotal: 150,
          },
        ],
      }),
      buildMultiItemSale({
        id: 't2',
        createdAt: '2026-11-28T10:30:00.000Z',
        items: [
          {
            serviceId: 'srv-color-print',
            serviceName: 'Color Print',
            units: 100,
            lineTotal: 900,
            costTotal: 250,
          },
          {
            serviceId: 'srv-bw-print',
            serviceName: 'B&W Print',
            units: 150,
            lineTotal: 300,
            costTotal: 90,
          },
        ],
      }),
      // Voided and refunded orders must be excluded
      buildMultiItemSale({
        id: 't-void',
        createdAt: '2026-11-28T11:00:00.000Z',
        paymentStatus: 'voided',
        items: [
          {
            serviceId: 'srv-tarpaulin',
            serviceName: 'Tarpaulin',
            units: 500,
            lineTotal: 12000,
            costTotal: 3000,
          },
        ],
      }),
      buildMultiItemSale({
        id: 't-refund',
        createdAt: '2026-11-27T11:00:00.000Z',
        paymentStatus: 'refunded',
        items: [
          {
            serviceId: 'srv-color-print',
            serviceName: 'Color Print',
            units: 300,
            lineTotal: 3000,
            costTotal: 800,
          },
        ],
      }),
    ];

    const analytics = computeSalesOverviewAnalytics({
      transactions,
      services: DEMO_SERVICES,
      categories: DEMO_CATEGORIES,
      days: 7,
      nowMs,
    });

    expect(analytics.daysWindow).toBe(7);
    expect(analytics.dailyTrend.days).toHaveLength(7);
    expect(analytics.totalRevenue).toBe(3300);
    expect(analytics.totalOrders).toBe(2);
    expect(analytics.totalUnitsSold).toBe(540);
    expect(analytics.averageOrderValue).toBe(1650);
    expect(analytics.grossProfit).toBe(2410);
    expect(analytics.grossMarginPercent).toBe(73);

    // By revenue: Tarpaulin (1600) > Color Print (900) > B&W Print (800)
    expect(analytics.topServicesByRevenue.map((s) => s.serviceName)).toEqual([
      'Tarpaulin',
      'Color Print',
      'B&W Print',
    ]);
    expect(analytics.topService?.serviceName).toBe('Tarpaulin');
    expect(analytics.topService?.categoryName).toBe('Signage');
    expect(analytics.topService?.revenueSharePercent).toBe(48.5);

    // By units: B&W Print (400) > Color Print (100) > Tarpaulin (40)
    expect(analytics.topServicesByUnits.map((s) => s.serviceName)).toEqual([
      'B&W Print',
      'Color Print',
      'Tarpaulin',
    ]);
    expect(analytics.topServicesByUnits[0].unitsSold).toBe(400);
    expect(analytics.topServicesByUnits[0].orderCount).toBe(2);
  });

  it('respects rolling window cutoffs between 7D and 30D', () => {
    const transactions: Transaction[] = [
      buildMultiItemSale({
        id: 'old-sale',
        createdAt: '2026-11-10T10:00:00.000Z',
        items: [
          {
            serviceId: 'srv-id-lace',
            serviceName: 'ID Lace',
            units: 30,
            lineTotal: 2000,
            costTotal: 700,
          },
        ],
      }),
      buildMultiItemSale({
        id: 'recent-sale',
        createdAt: '2026-11-27T10:00:00.000Z',
        items: [
          {
            serviceId: 'srv-bw-print',
            serviceName: 'B&W Print',
            units: 100,
            lineTotal: 300,
            costTotal: 75,
          },
        ],
      }),
    ];

    const weekAnalytics = computeSalesOverviewAnalytics({
      transactions,
      services: DEMO_SERVICES,
      categories: DEMO_CATEGORIES,
      days: 7,
      nowMs,
    });
    expect(weekAnalytics.totalRevenue).toBe(300);
    expect(weekAnalytics.topServicesByRevenue).toHaveLength(1);
    expect(weekAnalytics.topServicesByRevenue[0].serviceName).toBe('B&W Print');

    const monthAnalytics = computeSalesOverviewAnalytics({
      transactions,
      services: DEMO_SERVICES,
      categories: DEMO_CATEGORIES,
      days: 30,
      nowMs,
    });
    expect(monthAnalytics.totalRevenue).toBe(2300);
    expect(monthAnalytics.topServicesByRevenue[0].serviceName).toBe('ID Lace');
  });
});
