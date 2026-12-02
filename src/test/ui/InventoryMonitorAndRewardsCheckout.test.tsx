import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEFAULT_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_CUSTOMERS,
  DEMO_INVENTORY,
  DEMO_SERVICES,
  DEMO_TRANSACTIONS,
} from '../../shared/defaults.ts';
import { evaluateCriticalSupplyThresholds } from '../../services/inventoryMonitorService.ts';
import type { Customer, InventoryItem, Transaction } from '../../shared/types.ts';

const MOCK_LOW_SUPPLIES: InventoryItem[] = [
  {
    ...DEMO_INVENTORY[0],
    id: 'inv-cyan-ink',
    sku: 'INK-C-100',
    name: 'Cyan Eco Ink 1L',
    category: 'Inks & Toner',
    itemType: 'consumable',
    unit: 'bottle',
    quantityOnHand: 2,
    reorderLevel: 10,
    minimumThreshold: 4,
    reorderQuantity: 12,
  },
  {
    ...DEMO_INVENTORY[0],
    id: 'inv-vinyl-roll',
    sku: 'MED-V-200',
    name: 'Tarpaulin Roll 13oz',
    category: 'Large Format Media',
    itemType: 'consumable',
    unit: 'roll',
    quantityOnHand: 5,
    reorderLevel: 8,
    minimumThreshold: 2,
    reorderQuantity: 10,
  },
];

const MOCK_REWARDS_CUSTOMER: Customer = {
  ...DEMO_CUSTOMERS[0],
  id: 'cust-rewards-1',
  name: 'Elena Santos',
  loyaltyPoints: 420,
  totalSpent: 2800,
  discountPercent: 0,
};

const MOCK_ZERO_POINTS_CUSTOMER: Customer = {
  ...DEMO_CUSTOMERS[0],
  id: 'cust-rewards-0',
  name: 'Marco Cruz',
  loyaltyPoints: 0,
  totalSpent: 0,
  discountPercent: 0,
};

const MOCK_CUSTOMER_HISTORY: Transaction[] = [
  {
    ...DEMO_TRANSACTIONS[0],
    id: 'txn-elena-1',
    receiptNumber: 'OR-2026-8801',
    type: 'sale',
    customerId: 'cust-rewards-1',
    customerName: 'Elena Santos',
    totalAmount: 1800,
    loyaltyPointsEarned: 180,
    loyaltyPointsRedeemed: 0,
    loyaltyDiscountAmount: 0,
    paymentStatus: 'paid',
    createdAt: '2026-11-28T11:00:00.000Z',
  },
  {
    ...DEMO_TRANSACTIONS[0],
    id: 'txn-elena-2',
    receiptNumber: 'OR-2026-8750',
    type: 'sale',
    customerId: 'cust-rewards-1',
    customerName: 'Elena Santos',
    totalAmount: 1000,
    loyaltyPointsEarned: 100,
    loyaltyPointsRedeemed: 50,
    loyaltyDiscountAmount: 50,
    paymentStatus: 'paid',
    createdAt: '2026-11-20T09:15:00.000Z',
  },
];

const mockRunCheck = vi.fn();
const mockOpenReorderModal = vi.fn();
const mockSetActiveModule = vi.fn();
const mockNotify = vi.fn();

const initialEval = evaluateCriticalSupplyThresholds(MOCK_LOW_SUPPLIES);

const mockAppState = {
  session: {
    user: {
      id: 'usr-admin',
      username: 'admin',
      fullName: 'Admin User',
      role: 'admin' as const,
    },
  },
  settings: DEFAULT_SETTINGS,
  transactions: MOCK_CUSTOMER_HISTORY,
  printJobs: [],
  inventory: MOCK_LOW_SUPPLIES,
  services: DEMO_SERVICES,
  categories: DEMO_CATEGORIES,
  stockMovements: [],
  expenses: [],
  customers: [MOCK_REWARDS_CUSTOMER, MOCK_ZERO_POINTS_CUSTOMER],
  activeShift: null,
  setActiveModule: mockSetActiveModule,
  saveSettings: vi.fn(),
  hasPermission: () => true,
  belowMinimumItems: [MOCK_LOW_SUPPLIES[0]],
  hasSimultaneousThresholdBreach: false,
  supplyReorderAlerts: initialEval.triggeredAlerts,
  supplyMonitorEvaluation: initialEval,
  runSupplyMonitorCheck: mockRunCheck,
  openReorderRequestModal: mockOpenReorderModal,
  notify: mockNotify,
  submitTransaction: vi.fn(),
  deleteHeldOrder: vi.fn(),
  createCustomer: vi.fn(),
};

vi.mock('../../context/AppContext.tsx', () => ({
  useApp: () => mockAppState,
}));

import { DashboardModule } from '../../modules/dashboard/DashboardModule.tsx';
import { PosModule } from '../../modules/pos/PosModule.tsx';
import { CheckoutModal } from '../../modules/pos/CheckoutModal.tsx';

describe('Background Inventory Monitor & Customer Rewards Checkout UI', () => {
  beforeEach(() => {
    const evalSnapshot = evaluateCriticalSupplyThresholds(MOCK_LOW_SUPPLIES);
    mockRunCheck.mockReset().mockReturnValue(evalSnapshot);
    mockOpenReorderModal.mockReset();
    mockSetActiveModule.mockReset();
    mockNotify.mockReset();
    mockAppState.inventory = MOCK_LOW_SUPPLIES;
    mockAppState.belowMinimumItems = [MOCK_LOW_SUPPLIES[0]];
    mockAppState.hasSimultaneousThresholdBreach = false;
    mockAppState.supplyReorderAlerts = evalSnapshot.triggeredAlerts;
    mockAppState.supplyMonitorEvaluation = evalSnapshot;
  });

  it('displays visual reorder threshold alerts in DashboardModule and triggers inspect, re-check, and reorder actions', async () => {
    const user = userEvent.setup();
    render(<DashboardModule />);

    const alertBanner = screen.getByTestId('dashboard-supply-reorder-alerts');
    expect(alertBanner).toBeInTheDocument();
    expect(
      within(alertBanner).getByText(/2 Printing Supplies Below Reorder Threshold/i),
    ).toBeInTheDocument();
    expect(within(alertBanner).getByText('Cyan Eco Ink 1L')).toBeInTheDocument();
    expect(within(alertBanner).getByText('Tarpaulin Roll 13oz')).toBeInTheDocument();

    await user.click(within(alertBanner).getByRole('button', { name: /Check Now/i }));
    expect(mockRunCheck).toHaveBeenCalledTimes(1);

    await user.click(within(alertBanner).getByRole('button', { name: /Generate Reorder List/i }));
    expect(mockOpenReorderModal).toHaveBeenCalledWith('below_minimum');

    await user.click(within(alertBanner).getByRole('button', { name: /Inspect Stock/i }));
    expect(mockSetActiveModule).toHaveBeenCalledWith('inventory');
  });

  it('hides the dashboard reorder alert panel when all critical printing supplies are above reorder thresholds', () => {
    const healthyInventory: InventoryItem[] = [
      {
        ...DEMO_INVENTORY[0],
        id: 'inv-healthy',
        name: 'Healthy Bond Paper',
        itemType: 'consumable',
        quantityOnHand: 40,
        reorderLevel: 10,
        minimumThreshold: 4,
      },
    ];
    const healthyEval = evaluateCriticalSupplyThresholds(healthyInventory);
    mockAppState.inventory = healthyInventory;
    mockAppState.belowMinimumItems = [];
    mockAppState.supplyReorderAlerts = healthyEval.triggeredAlerts;
    mockAppState.supplyMonitorEvaluation = healthyEval;

    render(<DashboardModule />);
    expect(screen.queryByTestId('dashboard-supply-reorder-alerts')).not.toBeInTheDocument();
  });

  it('shows POS supply alert strip, linked customer rewards balance + purchase history in cart footer and CheckoutModal', async () => {
    const user = userEvent.setup();
    render(<PosModule layoutTier="desktop" />);

    const posAlert = screen.getByTestId('pos-supply-reorder-alert');
    expect(posAlert).toBeInTheDocument();
    expect(within(posAlert).getByText(/Cyan Eco Ink 1L/i)).toBeInTheDocument();

    await user.click(within(posAlert).getByRole('button', { name: /Dismiss supply alert/i }));
    expect(screen.queryByTestId('pos-supply-reorder-alert')).not.toBeInTheDocument();

    // Link Elena Santos who has 420 points and 2 past purchases
    const customerSelect = screen.getAllByRole('combobox')[0];
    await user.selectOptions(customerSelect, 'cust-rewards-1');

    // Add a non-configurable service item to the cart
    const quickService = DEMO_SERVICES.find((s) => !s.requiresConfiguration) || DEMO_SERVICES[0];
    await user.click(screen.getByText(quickService.name));

    // Verify customer rewards balance & history order count appear in POS cart footer
    expect(screen.getByText(/Rewards Balance \(Elena Santos\)/i)).toBeInTheDocument();
    expect(screen.getByText(/420 pts · 2 orders/i)).toBeInTheDocument();

    // Open CheckoutModal
    await user.click(screen.getByRole('button', { name: /Receive payment/i }));

    const checkoutRewards = await screen.findByTestId('checkout-customer-rewards');
    expect(checkoutRewards).toBeInTheDocument();
    expect(screen.getByTestId('checkout-loyalty-balance')).toHaveTextContent('Balance: 420 pts');
    expect(within(checkoutRewards).getByText(/Purchase History \(2 orders\)/i)).toBeInTheDocument();
    expect(within(checkoutRewards).getByText(/OR-2026-8801/)).toBeInTheDocument();
    expect(within(checkoutRewards).getByText(/Lifetime ₱2,800\.00/i)).toBeInTheDocument();
    expect(screen.getByTestId('checkout-loyalty-earned')).toBeInTheDocument();
    expect(screen.getByTestId('checkout-loyalty-projected')).toBeInTheDocument();
  });

  it('displays zero-balance customer rewards card in CheckoutModal when customer has 0 loyalty points', () => {
    render(
      <CheckoutModal
        open={true}
        onClose={vi.fn()}
        totalAmount={250}
        customer={MOCK_ZERO_POINTS_CUSTOMER}
        customerTransactions={[]}
        customerName="Marco Cruz"
        hasLinkedCustomer={true}
        customerAvailablePoints={0}
        isMobileLayout={false}
        onCompletePayment={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const rewardsCard = screen.getByTestId('checkout-customer-rewards');
    expect(rewardsCard).toBeInTheDocument();
    expect(screen.getByTestId('checkout-loyalty-balance')).toHaveTextContent('Balance: 0 pts');
    expect(screen.getByTestId('checkout-loyalty-earned')).toHaveTextContent('+25 pts');
    expect(screen.getByTestId('checkout-loyalty-projected')).toHaveTextContent('25 pts');
    expect(screen.queryByLabelText(/Redeem Points/i)).not.toBeInTheDocument();
  });
});
