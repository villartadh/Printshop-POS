import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { SalesOverviewDashboard } from '../../components/finance/SalesOverviewDashboard.tsx';
import { DashboardModule } from '../../modules/dashboard/DashboardModule.tsx';
import { ExpensesReportsModule } from '../../modules/finance/ExpensesReportsModule.tsx';
import { DEFAULT_SETTINGS, DEMO_CATEGORIES, DEMO_SERVICES } from '../../shared/defaults.ts';
import type { Transaction } from '../../shared/types.ts';

function buildSale(params: {
  id: string;
  createdAt: string;
  serviceId: string;
  serviceName: string;
  units: number;
  lineTotal: number;
  costTotal: number;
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
        serviceId: params.serviceId,
        sku: 'SKU-TEST',
        serviceName: params.serviceName,
        pricingMethod: 'per_piece',
        unitLabel: 'pc',
        unitPrice: params.units > 0 ? params.lineTotal / params.units : params.lineTotal,
        effectiveQuantity: params.units,
        displaySummary: `${params.units} units`,
        config: {
          quantity: params.units,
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
        lineSubtotal: params.lineTotal,
        lineDiscount: 0,
        lineTotal: params.lineTotal,
        costTotal: params.costTotal,
        requiresProductionJob: false,
        consumables: [],
      },
    ],
    subtotal: params.lineTotal,
    itemDiscountsTotal: 0,
    orderDiscountType: 'none',
    orderDiscountValue: 0,
    orderDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: params.lineTotal,
    amountPaid: params.lineTotal,
    changeAmount: 0,
    balanceDue: 0,
    paymentStatus: params.paymentStatus ?? 'paid',
    payments: [],
    notes: '',
    syncStatus: 'synced',
    createdAt: params.createdAt,
  };
}

function makeJsonResponse(body: unknown, status = 200): Response {
  const payload = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status >= 200 && status < 300 ? 'OK' : 'Error',
    headers: new Headers({ 'Content-Type': 'application/json' }),
    json: async () => body,
    text: async () => payload,
    blob: async () => new Blob([payload], { type: 'application/json' }),
  } as Response;
}

describe('SalesOverviewDashboard & Manager Analytics Integration', () => {
  it('renders Recharts daily revenue trends and top-selling print services with interactive toggles', async () => {
    const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0, 0);
    const transactions: Transaction[] = [
      buildSale({
        id: '1',
        createdAt: '2026-11-12T10:00:00.000Z',
        serviceId: 'srv-id-lace',
        serviceName: 'ID Lace',
        units: 50,
        lineTotal: 3000,
        costTotal: 900,
      }),
      buildSale({
        id: '2',
        createdAt: '2026-11-26T14:00:00.000Z',
        serviceId: 'srv-tarpaulin',
        serviceName: 'Tarpaulin',
        units: 36,
        lineTotal: 1200,
        costTotal: 320,
      }),
      buildSale({
        id: '3',
        createdAt: '2026-11-28T09:00:00.000Z',
        serviceId: 'srv-bw-print',
        serviceName: 'B&W Print',
        units: 200,
        lineTotal: 600,
        costTotal: 150,
      }),
    ];

    const { user } = renderWithProviders(
      <SalesOverviewDashboard
        transactions={transactions}
        services={DEMO_SERVICES}
        categories={DEMO_CATEGORIES}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        nowMs={nowMs}
      />,
    );

    expect(screen.getByText('Sales Overview')).toBeInTheDocument();
    expect(screen.getByText('Daily Revenue Trends')).toBeInTheDocument();
    expect(screen.getByText('Top-Selling Print Services')).toBeInTheDocument();
    expect(screen.getByTestId('sales-overview-revenue-chart')).toBeInTheDocument();
    expect(screen.getByTestId('sales-overview-services-chart')).toBeInTheDocument();

    // 30-day totals & top service by revenue
    expect(screen.getByTestId('sales-overview-total-revenue')).toHaveTextContent('₱4,800.00');
    expect(screen.getByTestId('sales-overview-total-orders')).toHaveTextContent('3');
    expect(screen.getByTestId('sales-overview-peak-revenue')).toHaveTextContent('₱3,000.00');
    expect(screen.getByTestId('sales-overview-top-service')).toHaveTextContent('ID Lace');

    // Switch Top Services metric to By Units
    const unitsBtn = screen.getByRole('button', { name: 'By Units' });
    await user.click(unitsBtn);
    expect(unitsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/3 services ranked by units printed/i)).toBeInTheDocument();

    // Switch window to 7D (excludes Nov 12 ID Lace order)
    await user.click(screen.getByRole('button', { name: '7D' }));
    expect(screen.getByTestId('sales-overview-total-revenue')).toHaveTextContent('₱1,800.00');
    expect(screen.getByTestId('sales-overview-total-orders')).toHaveTextContent('2');
    expect(screen.getByTestId('sales-overview-top-service')).toHaveTextContent('Tarpaulin');

    // Toggle 7-Day Avg line
    const avgBtn = screen.getByRole('button', { name: '7-Day Avg' });
    expect(avgBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(avgBtn);
    expect(avgBtn).toHaveAttribute('aria-pressed', 'false');
  });

  it('fetches /api/transactions in standalone mode and recovers cleanly from error on Retry', async () => {
    const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0, 0);
    let attempt = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/transactions')) {
        attempt += 1;
        if (attempt === 1) {
          return makeJsonResponse({ error: 'Analytics store unavailable' }, 503);
        }
        return makeJsonResponse({
          transactions: [
            buildSale({
              id: 'api-1',
              createdAt: '2026-11-28T08:30:00.000Z',
              serviceId: 'srv-color-print',
              serviceName: 'Color Print',
              units: 45,
              lineTotal: 450,
              costTotal: 120,
            }),
          ],
          windowDays: 30,
          totalCount: 1,
        });
      }
      return makeJsonResponse({ ok: true });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { user } = renderWithProviders(
      <SalesOverviewDashboard
        services={DEMO_SERVICES}
        categories={DEMO_CATEGORIES}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        nowMs={nowMs}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(screen.getByText('Analytics store unavailable')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByTestId('sales-overview-revenue-chart')).toBeInTheDocument();
    });
    expect(screen.getByTestId('sales-overview-total-revenue')).toHaveTextContent('₱450.00');
    expect(screen.getByTestId('sales-overview-top-service')).toHaveTextContent('Color Print');
  });

  it('renders empty state CTA and RBAC access restriction guard appropriately', async () => {
    const onOpenPos = vi.fn();
    const { user, rerender } = renderWithProviders(
      <SalesOverviewDashboard
        transactions={[]}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        onOpenPos={onOpenPos}
      />,
    );

    expect(
      screen.getByText(/No print sales recorded in this 30-day period/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Record First Sale' }));
    expect(onOpenPos).toHaveBeenCalledTimes(1);

    rerender(
      <SalesOverviewDashboard
        transactions={[]}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        canViewAnalytics={false}
      />,
    );
    expect(screen.getByText('Manager Analytics Permission Required')).toBeInTheDocument();
  });

  it('embeds Sales Overview inside DashboardModule and ExpensesReportsModule Sales Overview tab', async () => {
    const firstRender = renderWithProviders(<DashboardModule />);
    expect(await screen.findByText('Sales Overview')).toBeInTheDocument();
    firstRender.unmount();

    const { user } = renderWithProviders(<ExpensesReportsModule />);
    const salesOverviewTab = screen.getByRole('button', { name: 'Sales Overview' });
    await user.click(salesOverviewTab);
    expect(screen.getByTestId('sales-overview-dashboard')).toBeInTheDocument();
  });
});
