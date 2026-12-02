import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DailyRevenueLineDashboard } from '../../components/finance/DailyRevenueLineDashboard.tsx';
import { DEFAULT_SETTINGS, DEMO_SERVICES } from '../../shared/defaults.ts';
import type { Transaction } from '../../shared/types.ts';

function buildSale(
  id: string,
  isoDate: string,
  totalAmount: number,
  paymentStatus: Transaction['paymentStatus'] = 'paid',
): Transaction {
  return {
    id,
    receiptNumber: `OR-${id}`,
    clientMutationId: `mut-${id}`,
    type: 'sale',
    customerId: null,
    customerName: 'Walk-in Customer',
    cashierId: 'u1',
    cashierName: 'Maria Santos',
    shiftId: null,
    items: [
      {
        id: `ci-${id}`,
        serviceId: DEMO_SERVICES[0].id,
        sku: DEMO_SERVICES[0].sku,
        serviceName: DEMO_SERVICES[0].name,
        pricingMethod: 'per_page',
        unitLabel: 'page',
        unitPrice: totalAmount,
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
        lineSubtotal: totalAmount,
        lineDiscount: 0,
        lineTotal: totalAmount,
        costTotal: Number((totalAmount * 0.25).toFixed(2)),
        requiresProductionJob: false,
        consumables: [],
      },
    ],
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
    paymentStatus,
    payments: [],
    notes: '',
    syncStatus: 'synced',
    createdAt: isoDate,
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

describe('DailyRevenueLineDashboard', () => {
  it('fetches transactions from GET /api/transactions and renders a 30-day Recharts LineChart', async () => {
    const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0, 0);
    const transactions: Transaction[] = [
      buildSale('1', '2026-11-12T10:00:00.000Z', 1500),
      buildSale('2', '2026-11-27T14:30:00.000Z', 3000),
      buildSale('3', '2026-11-28T09:00:00.000Z', 1500),
      // Voided sale must be excluded from aggregated daily revenue
      buildSale('4', '2026-11-28T11:00:00.000Z', 9999, 'voided'),
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/transactions')) {
        return makeJsonResponse({
          transactions,
          windowDays: 30,
          totalCount: transactions.length,
          serverTime: '2026-11-28T12:00:00.000Z',
        });
      }
      return makeJsonResponse({ ok: true });
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    render(
      <DailyRevenueLineDashboard
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        nowMs={nowMs}
      />,
    );

    expect(screen.getByTestId('daily-revenue-loading')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('daily-revenue-line-chart')).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/transactions?days=30&type=sale',
      expect.any(Object),
    );
    expect(screen.getByText('30-Day Daily Revenue (Live API)')).toBeInTheDocument();
    expect(screen.getByText(/30 days · 3 active sales days · 3 orders/i)).toBeInTheDocument();
    expect(screen.getByText('₱6,000.00')).toBeInTheDocument();
    expect(screen.getByText('₱200.00')).toBeInTheDocument();
    expect(screen.getByText('₱3,000.00')).toBeInTheDocument();

    // Toggle 7-Day Avg Line button
    const avgBtn = screen.getByRole('button', { name: '7-Day Avg Line' });
    expect(avgBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(avgBtn);
    expect(avgBtn).toHaveAttribute('aria-pressed', 'false');

    // Refresh Data triggers another API fetch
    await user.click(screen.getByRole('button', { name: 'Refresh Data' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it('shows error state and recovers when Retry succeeds', async () => {
    const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0, 0);
    let attempt = 0;
    const fetchMock = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) {
        return makeJsonResponse({ error: 'Database temporarily busy' }, 503);
      }
      return makeJsonResponse({
        transactions: [buildSale('1', '2026-11-28T09:00:00.000Z', 1200)],
        windowDays: 30,
        totalCount: 1,
        serverTime: '2026-11-28T12:00:00.000Z',
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    render(
      <DailyRevenueLineDashboard
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        nowMs={nowMs}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(screen.getByText('Database temporarily busy')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByTestId('daily-revenue-line-chart')).toBeInTheDocument();
    });
    expect(screen.getAllByText('₱1,200.00').length).toBeGreaterThanOrEqual(1);
  });

  it('renders empty state with Record First Sale action when API returns zero sales', async () => {
    const onOpenPos = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        makeJsonResponse({
          transactions: [],
          windowDays: 30,
          totalCount: 0,
          serverTime: '2026-11-28T12:00:00.000Z',
        }),
      ),
    );

    const user = userEvent.setup();
    render(
      <DailyRevenueLineDashboard
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        onOpenPos={onOpenPos}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/No revenue recorded in the last 30 days/i),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Record First Sale' }));
    expect(onOpenPos).toHaveBeenCalledTimes(1);
  });
});
