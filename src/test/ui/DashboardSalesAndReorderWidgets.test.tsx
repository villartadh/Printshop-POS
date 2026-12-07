import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { DailySalesSummaryChart } from '../../components/dashboard/DailySalesSummaryChart.tsx';
import { BelowReorderInventoryWidget } from '../../components/dashboard/BelowReorderInventoryWidget.tsx';
import { DashboardModule } from '../../modules/dashboard/DashboardModule.tsx';
import { DEFAULT_SETTINGS, DEMO_INVENTORY, DEMO_SERVICES } from '../../shared/defaults.ts';
import type { InventoryItem, Transaction } from '../../shared/types.ts';

function buildTestSale(params: {
  id: string;
  createdAt: string;
  totalAmount: number;
  amountPaid?: number;
  paymentStatus?: Transaction['paymentStatus'];
}): Transaction {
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
        costTotal: Number((params.totalAmount * 0.2).toFixed(2)),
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

describe('Dashboard 7-Day Sales Summary & Below-Reorder Inventory Widgets', () => {
  it('renders 7-day Recharts daily sales summary metrics, toggles Trend/Bars view, and excludes voided sales', async () => {
    const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0, 0);
    const transactions: Transaction[] = [
      buildTestSale({ id: 'old', createdAt: '2026-11-18T10:00:00.000Z', totalAmount: 9000 }),
      buildTestSale({ id: 'd1', createdAt: '2026-11-23T11:00:00.000Z', totalAmount: 1400 }),
      buildTestSale({ id: 'd2', createdAt: '2026-11-26T15:00:00.000Z', totalAmount: 2100 }),
      buildTestSale({ id: 'd3', createdAt: '2026-11-28T09:30:00.000Z', totalAmount: 700 }),
      buildTestSale({
        id: 'voided',
        createdAt: '2026-11-28T10:00:00.000Z',
        totalAmount: 5000,
        paymentStatus: 'voided',
      }),
    ];

    const { user } = renderWithProviders(
      <DailySalesSummaryChart
        transactions={transactions}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        nowMs={nowMs}
      />,
    );

    expect(screen.getByText('Daily Sales Summary (Last 7 Days)')).toBeInTheDocument();
    expect(screen.getByTestId('daily-sales-7d-chart')).toBeInTheDocument();
    expect(screen.getByTestId('daily-sales-7d-total')).toHaveTextContent('₱4,200.00');
    expect(screen.getByTestId('daily-sales-7d-avg')).toHaveTextContent('₱600.00');
    expect(screen.getByTestId('daily-sales-7d-peak')).toHaveTextContent('₱2,100.00');
    expect(screen.getByTestId('daily-sales-7d-today')).toHaveTextContent('₱700.00');

    const trendBtn = screen.getByRole('button', { name: 'Trend' });
    const barsBtn = screen.getByRole('button', { name: 'Bars' });
    expect(trendBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(barsBtn);
    expect(barsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Collected Cash')).toBeInTheDocument();
  });

  it('renders 7-day sales empty state CTA and analytics permission guard', async () => {
    const onOpenPos = vi.fn();
    const { user, rerender } = renderWithProviders(
      <DailySalesSummaryChart
        transactions={[]}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        onOpenPos={onOpenPos}
      />,
    );

    expect(screen.getByTestId('daily-sales-7d-empty')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Record First Sale/i }));
    expect(onOpenPos).toHaveBeenCalledTimes(1);

    rerender(
      <DailySalesSummaryChart
        transactions={[]}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        canViewAnalytics={false}
      />,
    );
    expect(
      screen.getByText(/Your staff role does not include View Analytics access/i),
    ).toBeInTheDocument();
  });

  it('displays inventory items below reorder threshold sorted by urgency and invokes actions', async () => {
    const onInspectStock = vi.fn();
    const onGenerateReorder = vi.fn();
    const items: InventoryItem[] = [
      {
        ...DEMO_INVENTORY[0],
        id: 'item-healthy',
        name: 'Healthy Stock Bond',
        quantityOnHand: 800,
        reorderLevel: 200,
        minimumThreshold: 100,
      },
      {
        ...DEMO_INVENTORY[1],
        id: 'item-warn',
        name: 'Glossy Photo Paper 4R',
        quantityOnHand: 80,
        reorderLevel: 100,
        minimumThreshold: 40,
      },
      {
        ...DEMO_INVENTORY[5],
        id: 'item-out',
        name: 'Sublimation Mug Blank',
        quantityOnHand: 0,
        reorderLevel: 30,
        minimumThreshold: 15,
      },
    ];

    const { user, rerender } = renderWithProviders(
      <BelowReorderInventoryWidget
        items={items}
        canModifyInventory={true}
        onInspectStock={onInspectStock}
        onGenerateReorder={onGenerateReorder}
      />,
    );

    const widget = screen.getByTestId('dashboard-below-reorder-widget');
    expect(within(widget).getByText('Below Reorder Threshold')).toBeInTheDocument();
    expect(within(widget).getByText(/2 items need restock · 1 out of stock/i)).toBeInTheDocument();
    expect(within(widget).queryByText('Healthy Stock Bond')).not.toBeInTheDocument();
    expect(within(widget).getByText('Sublimation Mug Blank')).toBeInTheDocument();
    expect(within(widget).getByText('Glossy Photo Paper 4R')).toBeInTheDocument();

    // Verify out-of-stock appears before below-reorder warning
    const rows = within(widget).getAllByTestId(/^below-reorder-row-/);
    expect(rows[0]).toHaveAttribute('data-testid', 'below-reorder-row-item-out');
    expect(rows[1]).toHaveAttribute('data-testid', 'below-reorder-row-item-warn');

    await user.click(within(widget).getByRole('button', { name: /Reorder List/i }));
    expect(onGenerateReorder).toHaveBeenCalledWith('below_minimum');

    await user.click(within(widget).getByRole('button', { name: /Inspect Stock/i }));
    expect(onInspectStock).toHaveBeenCalledTimes(1);

    rerender(
      <BelowReorderInventoryWidget
        items={[items[0]]}
        canModifyInventory={true}
        onInspectStock={onInspectStock}
      />,
    );
    expect(screen.getByTestId('below-reorder-empty')).toBeInTheDocument();
  });

  it('embeds both 7-day Daily Sales Summary and Below Reorder Threshold widgets on DashboardModule', async () => {
    renderWithProviders(<DashboardModule />);

    expect(await screen.findByTestId('daily-sales-summary-widget')).toBeInTheDocument();
    expect(screen.getByTestId('daily-sales-7d-empty')).toBeInTheDocument();

    const reorderWidget = screen.getByTestId('dashboard-below-reorder-widget');
    expect(reorderWidget).toBeInTheDocument();
    expect(within(reorderWidget).getByText('Below Reorder Threshold')).toBeInTheDocument();
    expect(screen.getByTestId('below-reorder-empty')).toBeInTheDocument();
  });
});
