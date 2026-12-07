import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEMO_CATEGORIES, DEFAULT_SETTINGS, DEMO_SERVICES, DEMO_TRANSACTIONS } from '../../shared/defaults.ts';
import { DEFAULT_ROLE_PERMISSIONS, hasPermission as checkPerm } from '../../shared/permissions.ts';
import type { AppSettings, Transaction, UserAccount } from '../../shared/types.ts';

const mockNotify = vi.fn();
const mockSaveSettings = vi.fn().mockResolvedValue(undefined);
const mockLoginWithPin = vi.fn().mockResolvedValue(undefined);
const mockVoidTransaction = vi.fn().mockResolvedValue(undefined);
const mockRefundTransaction = vi.fn().mockResolvedValue(undefined);

const OWNER_USER: UserAccount = {
  id: 'usr-owner',
  username: 'owner',
  fullName: 'Maria Owner',
  email: 'owner@printshop.local',
  role: 'admin',
  hasPin: true,
  isActive: true,
  createdAt: '2026-11-01T00:00:00.000Z',
};

const STAFF_LIST: UserAccount[] = [
  OWNER_USER,
  {
    id: 'usr-cashier',
    username: 'cashier1',
    fullName: 'Ben Cashier',
    email: 'ben@printshop.local',
    role: 'cashier',
    hasPin: true,
    isActive: true,
    createdAt: '2026-11-02T00:00:00.000Z',
  },
];

let activeTestUser: UserAccount = OWNER_USER;
const activeTestSettings: AppSettings = {
  ...DEFAULT_SETTINGS,
  rolePermissions: DEFAULT_ROLE_PERMISSIONS,
  taxAndCurrency: {
    ...DEFAULT_SETTINGS.taxAndCurrency,
    taxEnabled: true,
    taxName: 'VAT',
    taxRatePercent: 12,
    taxInclusive: false,
    activeRegionId: 'reg-metro',
    regionalTaxRates: [
      {
        id: 'reg-metro',
        name: 'Metro Standard',
        code: 'MTR',
        taxName: 'Regional Sales Tax',
        ratePercent: 10,
        taxInclusive: false,
        isDefault: true,
      },
    ],
    categoryTaxRates: {
      [DEMO_CATEGORIES[0].id]: {
        categoryId: DEMO_CATEGORIES[0].id,
        taxName: 'Print Exempt',
        ratePercent: 0,
        taxExempt: true,
      },
    },
  },
};

vi.mock('../../context/AppContext.tsx', () => ({
  useApp: () => ({
    session: { token: 'tok-test', user: activeTestUser },
    settings: activeTestSettings,
    categories: DEMO_CATEGORIES,
    services: DEMO_SERVICES,
    customers: [],
    transactions: DEMO_TRANSACTIONS,
    activeShift: null,
    users: STAFF_LIST,
    staffList: STAFF_LIST,
    outbox: [],
    isOnline: true,
    isSyncing: false,
    lastSyncedAt: null,
    quickUsers: [
      { id: 'usr-owner', username: 'owner', fullName: 'Maria Owner', role: 'admin', hasPin: true },
      { id: 'usr-cashier', username: 'cashier1', fullName: 'Ben Cashier', role: 'cashier', hasPin: true },
    ],
    isLocked: true,
    setIsLocked: vi.fn(),
    loginWithPin: mockLoginWithPin,
    loginWithPassword: vi.fn(),
    logout: vi.fn(),
    saveSettings: mockSaveSettings,
    resetSettingsToDefaults: vi.fn(),
    setThemeMode: vi.fn(),
    setDensity: vi.fn(),
    syncNow: vi.fn(),
    seedDemo: vi.fn(),
    clearDemo: vi.fn(),
    refreshBootstrap: vi.fn(),
    createStaffAccount: vi.fn(),
    updateStaffAccount: vi.fn(),
    voidTransaction: mockVoidTransaction,
    refundTransaction: mockRefundTransaction,
    hasPermission: (perm: Parameters<typeof checkPerm>[2]) =>
      checkPerm(activeTestUser, activeTestSettings, perm),
    canAccessModule: () => true,
    notify: mockNotify,
  }),
}));

import { SettingsModule } from '../../modules/settings/SettingsModule.tsx';
import { PinLockModal } from '../../modules/auth/PinLockModal.tsx';
import { CheckoutModal } from '../../modules/pos/CheckoutModal.tsx';
import { ReceiptModal } from '../../modules/receipts/ReceiptModal.tsx';

describe('RBAC permissions UI, PIN lock auto-detect, and Checkout/Receipt tax flow', () => {
  beforeEach(() => {
    activeTestUser = OWNER_USER;
    mockNotify.mockReset();
    mockSaveSettings.mockClear();
    mockLoginWithPin.mockClear();
    mockVoidTransaction.mockClear();
    mockRefundTransaction.mockClear();
  });

  it('renders Role Permission Matrix in SettingsModule and saves updated cashier permission', async () => {
    const user = userEvent.setup();
    render(<SettingsModule />);

    await user.click(screen.getByRole('button', { name: 'Users & Devices' }));
    expect(screen.getByText('Role Permission Matrix (RBAC)')).toBeInTheDocument();

    const cashierRefundBox = screen.getByLabelText('cashier Allow Refunds');
    expect(cashierRefundBox).not.toBeChecked();
    await user.click(cashierRefundBox);
    expect(cashierRefundBox).toBeChecked();

    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await waitFor(() => expect(mockSaveSettings).toHaveBeenCalledTimes(1));
    const savedSettings = mockSaveSettings.mock.calls[0][0] as AppSettings;
    expect(savedSettings.rolePermissions?.cashier.allow_refunds).toBe(true);
  });

  it('requires explicit operator selection to unlock inside PinLockModal', async () => {
    const user = userEvent.setup();
    render(<PinLockModal />);

    await user.selectOptions(screen.getByLabelText('Cashier / Operator'), 'usr-cashier');
    await user.type(screen.getByLabelText('PIN'), '4321');
    await user.click(screen.getByRole('button', { name: /Unlock Terminal/i }));

    await waitFor(() => expect(mockLoginWithPin).toHaveBeenCalledWith('usr-cashier', '4321'));
  });

  it('displays regional tax selector and breakdown in CheckoutModal, and renders tax breakdown + RBAC refund button in ReceiptModal', async () => {
    const user = userEvent.setup();
    const onChangeTaxRegion = vi.fn();

    render(
      <CheckoutModal
        open={true}
        onClose={vi.fn()}
        totalAmount={330}
        taxAmount={30}
        taxRegionName="Metro Standard"
        taxBreakdown={[
          {
            id: 'reg-metro',
            label: 'Metro Standard · Regional Sales Tax',
            ratePercent: 10,
            taxableAmount: 300,
            taxAmount: 30,
            taxInclusive: false,
            source: 'region',
          },
        ]}
        regionalTaxRates={activeTestSettings.taxAndCurrency.regionalTaxRates}
        selectedTaxRegionId="reg-metro"
        onChangeTaxRegion={onChangeTaxRegion}
        customerName="Acme Press"
        isMobileLayout={false}
        onCompletePayment={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByText('Tax Details · Metro Standard')).toBeInTheDocument();
    expect(screen.getByText(/Metro Standard · Regional Sales Tax \(10%\)/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Checkout tax region'), '');
    expect(onChangeTaxRegion).toHaveBeenCalledWith('');

    const taxedTxn: Transaction = {
      ...DEMO_TRANSACTIONS[0],
      id: 'txn-tax-receipt-1',
      receiptNumber: 'OR-TAX-01',
      type: 'sale',
      paymentStatus: 'paid',
      taxAmount: 30,
      taxRegionId: 'reg-metro',
      taxRegionName: 'Metro Standard',
      taxRatePercent: 10,
      taxBreakdown: [
        {
          id: 'reg-metro',
          label: 'Metro Standard · Regional Sales Tax',
          ratePercent: 10,
          taxableAmount: 300,
          taxAmount: 30,
          taxInclusive: false,
          source: 'region',
        },
      ],
    };

    const { rerender } = render(
      <ReceiptModal open={true} onClose={vi.fn()} transaction={taxedTxn} />,
    );

    expect(screen.getByText('Tax Region:')).toBeInTheDocument();
    expect(screen.getByText('Metro Standard')).toBeInTheDocument();
    expect(screen.getAllByText(/Metro Standard · Regional Sales Tax \(10%\)/i).length).toBeGreaterThanOrEqual(1);

    // Owner has Refund & Void buttons in ReceiptModal
    await user.click(screen.getByRole('button', { name: /^Refund$/i }));
    await user.type(screen.getByLabelText('Refund Reason'), 'Print smudge');
    await user.click(screen.getByRole('button', { name: /Confirm Refund/i }));
    await waitFor(() => expect(mockRefundTransaction).toHaveBeenCalledWith('txn-tax-receipt-1', 'Print smudge'));

    // Cashier without allow_refunds / allow_voids does NOT see Refund or Void buttons
    activeTestUser = {
      ...OWNER_USER,
      id: 'usr-cashier',
      username: 'cashier1',
      fullName: 'Ben Cashier',
      role: 'cashier',
    };
    rerender(<ReceiptModal open={true} onClose={vi.fn()} transaction={taxedTxn} />);
    expect(screen.queryByRole('button', { name: /^Refund$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Void$/i })).not.toBeInTheDocument();
  });
});
