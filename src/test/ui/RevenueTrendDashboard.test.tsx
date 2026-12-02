import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { RevenueTrendDashboard } from '../../components/finance/RevenueTrendDashboard.tsx';
import { ExpensesReportsModule } from '../../modules/finance/ExpensesReportsModule.tsx';
import { computeDailyRevenueSeries } from '../../shared/financeModel.ts';
import { DEFAULT_SETTINGS, DEMO_SERVICES } from '../../shared/defaults.ts';
import type { ExpenseRecord, Transaction } from '../../shared/types.ts';

function buildTestSale(id: string, isoDate: string, totalAmount: number, amountPaid = totalAmount): Transaction {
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
        costTotal: Number((totalAmount * 0.3).toFixed(2)),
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
    amountPaid,
    changeAmount: 0,
    balanceDue: Math.max(0, totalAmount - amountPaid),
    paymentStatus: amountPaid >= totalAmount ? 'paid' : 'partial',
    payments: [],
    notes: '',
    syncStatus: 'synced',
    createdAt: isoDate,
  };
}

describe('Financial Dashboard & 30-Day Recharts Revenue Trends', () => {
  it('renders 30-day revenue summary cards, Recharts container, and interactive view toggles', async () => {
    const nowMs = Date.UTC(2026, 10, 28, 12, 0, 0, 0);
    const transactions: Transaction[] = [
      buildTestSale('1', '2026-11-10T10:00:00.000Z', 1200),
      buildTestSale('2', '2026-11-24T14:00:00.000Z', 2400, 2000),
      buildTestSale('3', '2026-11-28T09:00:00.000Z', 900),
    ];
    const expenses: ExpenseRecord[] = [
      {
        id: 'exp-1',
        category: 'printing_materials',
        description: 'Paper boxes',
        amount: 500,
        vendor: 'PaperOne',
        recordedBy: 'Admin',
        expenseDate: '2026-11-24',
        createdAt: '2026-11-24T08:00:00.000Z',
      },
    ];

    const summary = computeDailyRevenueSeries({ transactions, expenses, nowMs });

    const { user } = renderWithProviders(
      <RevenueTrendDashboard
        summary={summary}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
      />,
    );

    expect(screen.getByText('30-Day Revenue & Cash Flow Trends')).toBeInTheDocument();
    expect(screen.getByText(/30 days · 3 active sales days · 3 orders/i)).toBeInTheDocument();
    expect(screen.getByText('Period Revenue')).toBeInTheDocument();
    expect(screen.getByText('Peak Sales Day')).toBeInTheDocument();
    expect(screen.getByTestId('revenue-trend-chart')).toBeInTheDocument();

    // Toggle visualization mode between Area Trend and Daily Bars
    const areaBtn = screen.getByRole('button', { name: 'Area Trend' });
    const barsBtn = screen.getByRole('button', { name: 'Daily Bars' });
    expect(areaBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(barsBtn);
    expect(barsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(areaBtn).toHaveAttribute('aria-pressed', 'false');

    // Toggle 7-Day Avg and Expenses series buttons
    const avgBtn = screen.getByRole('button', { name: '7-Day Avg' });
    const expBtn = screen.getByRole('button', { name: 'Expenses' });
    expect(avgBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(avgBtn);
    expect(avgBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(expBtn);
    expect(expBtn).toHaveAttribute('aria-pressed', 'false');
  });

  it('displays empty state with Record First Sale action when no activity exists', async () => {
    const onOpenPos = vi.fn();
    const emptySummary = computeDailyRevenueSeries({
      transactions: [],
      expenses: [],
      nowMs: Date.UTC(2026, 10, 28, 12, 0, 0, 0),
    });

    const { user } = renderWithProviders(
      <RevenueTrendDashboard
        summary={emptySummary}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        onOpenPos={onOpenPos}
      />,
    );

    expect(
      screen.getByText(/No revenue or expense activity in this 30-day window/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Record First Sale' }));
    expect(onOpenPos).toHaveBeenCalledTimes(1);
  });

  it('renders Financial Dashboard inside ExpensesReportsModule with 7D, 30D, and 90D range presets', async () => {
    const { user } = renderWithProviders(<ExpensesReportsModule />);

    expect(screen.getByRole('button', { name: 'Financial Dashboard' })).toBeInTheDocument();
    expect(screen.getByText('30-Day Revenue & Cash Flow Trends')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '7D' }));
    expect(screen.getByText('7-Day Revenue & Cash Flow Trends')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '90D' }));
    expect(screen.getByText('90-Day Revenue & Cash Flow Trends')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '30D' }));
    expect(screen.getByText('30-Day Revenue & Cash Flow Trends')).toBeInTheDocument();
  });
});
