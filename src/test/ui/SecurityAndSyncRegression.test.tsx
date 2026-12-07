import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { escapeHtml } from '../../shared/escapeHtml.ts';
import { NetworkError, isNetworkError } from '../../services/apiClient.ts';
import {
  loadOfflineSnapshot,
  removeOfflineSnapshot,
  saveOfflineSnapshot,
} from '../../services/offlineDb.ts';
import { CheckoutModal } from '../../modules/pos/CheckoutModal.tsx';
import { AuthScreen } from '../../modules/auth/AuthScreen.tsx';
import { AppStateProvider } from '../../context/AppStateContext.tsx';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';

vi.mock('../../context/AppContext.tsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../context/AppContext.tsx')>();
  return {
    ...actual,
    useApp: () => ({
      needsSetup: false,
      settings: DEFAULT_SETTINGS,
      setupAdmin: vi.fn(),
      loginWithPassword: vi.fn(),
      loginWithPin: vi.fn().mockResolvedValue(undefined),
      notify: vi.fn(),
    }),
  };
});

describe('Security, Offline Sync, and UI Regression Guards', () => {
  it('escapes HTML special characters and script injection payloads safely', () => {
    const raw = `<script>alert("xss")</script> & 'quoted'`;
    const escaped = escapeHtml(raw);
    expect(escaped).not.toContain('<script>');
    expect(escaped).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;quoted&#39;');
  });

  it('distinguishes real NetworkError transport failures from client TypeErrors', () => {
    const netErr = new NetworkError('Connection lost');
    const timeoutErr = new NetworkError('Request timed out.');
    const appTypeError = new TypeError("Cannot read properties of undefined (reading 'id')");
    const fetchTypeError = new TypeError('Failed to fetch');

    expect(isNetworkError(netErr)).toBe(true);
    expect(isNetworkError(timeoutErr)).toBe(true);
    expect(isNetworkError(fetchTypeError)).toBe(true);
    expect(isNetworkError(appTypeError)).toBe(false);
    expect(isNetworkError(new Error('Validation failed'))).toBe(false);
  });

  it('removes cached offline snapshots and metadata cleanly on logout', async () => {
    await saveOfflineSnapshot('bootstrap', { sensitive: true });
    expect(await loadOfflineSnapshot('bootstrap')).toEqual({ sensitive: true });

    await removeOfflineSnapshot('bootstrap');
    expect(await loadOfflineSnapshot('bootstrap')).toBeNull();
  });

  it('preserves split payments and loyalty redemption when totalAmount updates in CheckoutModal', async () => {
    const user = userEvent.setup();
    const onCompletePayment = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <CheckoutModal
        open={true}
        onClose={vi.fn()}
        totalAmount={200}
        taxAmount={20}
        customerName="VIP Client"
        hasLinkedCustomer={true}
        customerAvailablePoints={100}
        isMobileLayout={false}
        onCompletePayment={onCompletePayment}
      />,
    );

    const redeemToggle = screen.getByRole('checkbox', { name: /Redeem Points/i });
    await user.click(redeemToggle);
    expect(redeemToggle).toBeChecked();

    await user.click(screen.getByRole('button', { name: 'GCash' }));
    const amountInput = screen.getByLabelText(/Amount Tendered/i);
    await user.clear(amountInput);
    await user.type(amountInput, '50');
    await user.type(screen.getByLabelText(/Reference \/ Approval/i), 'GC-50');
    await user.click(screen.getByRole('button', { name: /Add Split Payment/i }));

    expect(screen.getByText('Split Payments')).toBeInTheDocument();
    expect(screen.getByText(/GCash · GC-50/)).toBeInTheDocument();

    // Simulate totalAmount changing due to regional tax selection while modal remains open
    rerender(
      <CheckoutModal
        open={true}
        onClose={vi.fn()}
        totalAmount={220}
        taxAmount={40}
        customerName="VIP Client"
        hasLinkedCustomer={true}
        customerAvailablePoints={100}
        isMobileLayout={false}
        onCompletePayment={onCompletePayment}
      />,
    );

    expect(screen.getByText('Split Payments')).toBeInTheDocument();
    expect(screen.getByText(/GCash · GC-50/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Redeem Points/i })).toBeChecked();
  });
});

describe('Hardened AuthScreen UI', () => {
  it('omits public quick-user dropdown and API docs link, and requires username + PIN on Cashier PIN tab', async () => {
    const user = userEvent.setup();
    render(
      <AppStateProvider>
        <AuthScreen />
      </AppStateProvider>,
    );

    expect(screen.queryByRole('button', { name: /API Docs/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cashier PIN' }));

    const usernameInput = screen.getByLabelText('Username or Email');
    expect(usernameInput).toBeRequired();

    await user.type(screen.getByPlaceholderText(/Enter 4–6 digit PIN/i), '1234');
    fireEvent.submit(usernameInput.closest('form')!);

    await waitFor(() => {
      expect(
        screen.getByText(/Enter your username or email to sign in with your cashier PIN/i),
      ).toBeInTheDocument();
    });
  });
});
