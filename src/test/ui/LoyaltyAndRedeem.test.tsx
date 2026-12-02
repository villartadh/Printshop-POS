import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_SETTINGS, DEMO_CUSTOMERS, DEMO_TRANSACTIONS } from '../../shared/defaults.ts';
import type { Customer, Transaction } from '../../shared/types.ts';

const mockNotify = vi.fn();
const mockCreateCustomer = vi.fn();
const mockCollectBalance = vi.fn();

const MOCK_CUSTOMER: Customer = {
  ...DEMO_CUSTOMERS[0],
  id: 'cust-emma',
  name: 'Emma Carter',
  loyaltyPoints: 1250,
};

const MOCK_TRANSACTIONS: Transaction[] = [
  {
    ...DEMO_TRANSACTIONS[0],
    id: 'txn-emma-older',
    receiptNumber: 'OR-2026-1001',
    customerId: 'cust-emma',
    customerName: 'Emma Carter',
    loyaltyPointsEarned: 48,
    loyaltyPointsRedeemed: 0,
    loyaltyDiscountAmount: 0,
    totalAmount: 480,
    createdAt: '2026-11-20T09:00:00.000Z',
  },
  {
    ...DEMO_TRANSACTIONS[0],
    id: 'txn-emma-newer',
    receiptNumber: 'OR-2026-1015',
    customerId: 'cust-emma',
    customerName: 'Emma Carter',
    loyaltyPointsEarned: 20,
    loyaltyPointsRedeemed: 50,
    loyaltyDiscountAmount: 50,
    totalAmount: 200,
    createdAt: '2026-11-26T14:30:00.000Z',
  },
  {
    ...DEMO_TRANSACTIONS[1],
    id: 'txn-other-customer',
    receiptNumber: 'OR-2026-9999',
    customerId: 'cust-mark',
    customerName: 'Mark Rivera',
    loyaltyPointsEarned: 135,
    createdAt: '2026-11-27T10:00:00.000Z',
  },
];

vi.mock('../../context/AppContext.tsx', () => ({
  useApp: () => ({
    settings: DEFAULT_SETTINGS,
    notify: mockNotify,
    customers: [MOCK_CUSTOMER],
    transactions: MOCK_TRANSACTIONS,
    printJobs: [],
    createCustomer: mockCreateCustomer,
    collectCustomerBalance: mockCollectBalance,
  }),
}));

import { Loyalty } from '../../components/customers/Loyalty.tsx';
import { CustomersModule } from '../../modules/customers/CustomersModule.tsx';
import { CheckoutModal } from '../../modules/pos/CheckoutModal.tsx';

describe('Loyalty component, Customer profile integration, and Redeem Points checkout flow', () => {
  beforeEach(() => {
    mockNotify.mockReset();
  });

  it('renders customer total loyalty points, redemption value, and recent point-earning transactions sorted newest first', async () => {
    const user = userEvent.setup();
    const onPreview = vi.fn();

    render(
      <Loyalty
        customer={MOCK_CUSTOMER}
        transactions={MOCK_TRANSACTIONS}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        onPreviewTransaction={onPreview}
      />,
    );

    expect(screen.getByTestId('loyalty-total-points')).toHaveTextContent('1,250 pts');
    expect(screen.getByText(/Redeem value: ₱1,250\.00/i)).toBeInTheDocument();
    expect(screen.getByText('Recent Point-Earning Transactions (2)')).toBeInTheDocument();
    expect(screen.getByText(/OR-2026-1015/)).toBeInTheDocument();
    expect(screen.getByText(/OR-2026-1001/)).toBeInTheDocument();
    expect(screen.getByText('+20 pts')).toBeInTheDocument();
    expect(screen.getByText('-50 pts')).toBeInTheDocument();
    expect(screen.getByText('+48 pts')).toBeInTheDocument();
    expect(screen.queryByText(/OR-2026-9999/)).not.toBeInTheDocument();

    // Newest transaction appears before older transaction
    const newerEl = screen.getByText(/OR-2026-1015/);
    const olderEl = screen.getByText(/OR-2026-1001/);
    expect(newerEl.compareDocumentPosition(olderEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(screen.getByLabelText('Preview receipt OR-2026-1015'));
    expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({ id: 'txn-emma-newer' }));
  });

  it('integrates Loyalty summary inside the customer profile modal in CustomersModule', async () => {
    const user = userEvent.setup();
    render(<CustomersModule />);

    await user.click(screen.getByText('Emma Carter'));

    expect(await screen.findByLabelText('Customer loyalty summary')).toBeInTheDocument();
    expect(screen.getByTestId('loyalty-total-points')).toHaveTextContent('1,250 pts');
    expect(screen.getByText('Recent Point-Earning Transactions (2)')).toBeInTheDocument();
  });

  it('allows redeeming loyalty points during checkout to discount total and passes redemption details on submit', async () => {
    const user = userEvent.setup();
    const onCompletePayment = vi.fn().mockResolvedValue(undefined);

    render(
      <CheckoutModal
        open={true}
        onClose={vi.fn()}
        totalAmount={500}
        customerName="Emma Carter"
        hasLinkedCustomer={true}
        customerAvailablePoints={300}
        isMobileLayout={false}
        onCompletePayment={onCompletePayment}
      />,
    );

    expect(screen.getByText('Available: 300 pts (1 pt = ₱1.00)')).toBeInTheDocument();

    // Enable Redeem Points (defaults to max redeemable: min(300, 500) = 300 pts)
    await user.click(screen.getByLabelText(/Redeem Points/i));

    expect(screen.getByText('Discount: -₱300.00')).toBeInTheDocument();
    expect(screen.getByTestId('checkout-payable-total')).toHaveTextContent('₱200.00');
    expect(screen.getByText('Earns +20 loyalty pts')).toBeInTheDocument();

    // Customize points to 150
    const ptsInput = screen.getByLabelText(/Points to Redeem/i);
    await user.clear(ptsInput);
    await user.type(ptsInput, '150');

    expect(screen.getByText('Discount: -₱150.00')).toBeInTheDocument();
    expect(screen.getByTestId('checkout-payable-total')).toHaveTextContent('₱350.00');
    expect(screen.getByLabelText(/Amount Tendered/i)).toHaveValue(350);

    await user.click(screen.getByRole('button', { name: /Complete Payment/i }));

    await waitFor(() => expect(onCompletePayment).toHaveBeenCalledTimes(1));
    const [payments, allowPartial, loyaltyRedemption] = onCompletePayment.mock.calls[0];
    expect(allowPartial).toBe(false);
    expect(payments).toHaveLength(1);
    expect(payments[0].amount).toBe(350);
    expect(loyaltyRedemption).toEqual({
      pointsRedeemed: 150,
      discountAmount: 150,
    });
  });
});
