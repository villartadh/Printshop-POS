import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FinancialDashboard } from '../../components/finance/FinancialDashboard.tsx';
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
        costTotal: Number((totalAmount * 0.2).toFixed(2)),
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

describe('FinancialDashboard', () => {
  it('fetches 30 days of transactions from API and renders a responsive Recharts line chart', async () => {
    const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0, 0);
    const transactions: Transaction[] = [
      buildSale('1', '2026-11-10T10:00:00.000Z', 1200),
      buildSale('2', '2026-11-26T14:30:00.000Z', 3300),
      buildSale('3', '2026-11-28T09:00:00.000Z', 1500),
      buildSale('4', '2026-11-28T11:00:00.000Z', 8888, 'refunded'),
    ];

    const fetchMock = vi.fn(async () =>
      makeJsonResponse({
        transactions,
        windowDays: 30,
        totalCount: transactions.length,
        serverTime: '2026-11-28T12:00:00.000Z',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    render(
      <FinancialDashboard
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        nowMs={nowMs}
      />,
    );

    expect(screen.getByTestId('financial-dashboard-loading')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('financial-dashboard-chart')).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/transactions?days=30&type=sale',
      expect.any(Object),
    );
    expect(screen.getByTestId('financial-total-revenue')).toHaveTextContent('₱6,000.00');
    expect(screen.getByTestId('financial-avg-revenue')).toHaveTextContent('₱200.00');
    expect(screen.getByTestId('financial-peak-revenue')).toHaveTextContent('₱3,300.00');
    expect(screen.getByTestId('financial-total-orders')).toHaveTextContent('3');

    const avgBtn = screen.getByRole('button', { name: '7-Day Avg' });
    const cashBtn = screen.getByRole('button', { name: 'Cash Collected' });
    expect(avgBtn).toHaveAttribute('aria-pressed', 'true');
    expect(cashBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(avgBtn);
    await user.click(cashBtn);
    expect(avgBtn).toHaveAttribute('aria-pressed', 'false');
    expect(cashBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it('shows error banner and recovers on Retry click', async () => {
    const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0, 0);
    let call = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        call += 1;
        if (call === 1) {
          return makeJsonResponse({ error: 'Network unavailable' }, 503);
        }
        return makeJsonResponse({
          transactions: [buildSale('1', '2026-11-28T09:00:00.000Z', 900)],
          windowDays: 30,
          totalCount: 1,
          serverTime: '2026-11-28T12:00:00.000Z',
        });
      }),
    );

    const user = userEvent.setup();
    render(
      <FinancialDashboard
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        nowMs={nowMs}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(screen.getByText('Network unavailable')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByTestId('financial-dashboard-chart')).toBeInTheDocument();
    });
    expect(screen.getByTestId('financial-total-revenue')).toHaveTextContent('₱900.00');
  });

  it('renders empty state with Record First Sale action when no sales exist', async () => {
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
      <FinancialDashboard
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        onOpenPos={onOpenPos}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/No transactions recorded in the last 30 days/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Record First Sale' }));
    expect(onOpenPos).toHaveBeenCalledTimes(1);
  });
});
