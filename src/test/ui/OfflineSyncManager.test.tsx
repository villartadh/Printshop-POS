import React, { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { OfflineSyncManager } from '../../modules/sync/OfflineSyncManager.tsx';
import { useApp } from '../../context/AppContext.tsx';
import {
  DEFAULT_SETTINGS,
  DEFAULT_SUPPLY_CATEGORIES,
  DEMO_CATEGORIES,
  DEMO_INVENTORY,
  DEMO_SERVICES,
  DEMO_STOCK_MOVEMENTS,
  DEMO_SUPPLIERS,
} from '../../shared/defaults.ts';
import type { Transaction } from '../../shared/types.ts';

function jsonResponse(body: unknown, status = 200): Response {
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

function makeOfflineTxn(
  id: string,
  receiptNumber: string,
  overrides: Partial<Transaction> = {},
): Transaction {
  const now = new Date().toISOString();
  return {
    id,
    receiptNumber,
    clientMutationId: `mut_${id}`,
    type: 'sale',
    customerId: 'cust-missing',
    customerName: 'Missing Client',
    cashierId: 'usr-1',
    cashierName: 'Maria Santos',
    shiftId: null,
    items: [
      {
        id: 'line-1',
        serviceId: 'svc-1',
        categoryId: 'cat-1',
        sku: 'SVC-A4-CLR',
        serviceName: 'A4 Color Print',
        pricingMethod: 'per_page',
        unitLabel: 'page',
        unitPrice: 25,
        effectiveQuantity: 10,
        displaySummary: '10 pages',
        config: {
          quantity: 10,
          pages: 1,
          copies: 1,
          width: 0,
          height: 0,
          dimensionUnit: 'ft',
          selectedAttributes: {},
          isRush: false,
          designFee: 0,
          laborFee: 0,
          notes: '',
        },
        discountType: 'none',
        discountValue: 0,
        lineSubtotal: 250,
        lineDiscount: 0,
        lineTotal: 250,
        costTotal: 100,
        requiresProductionJob: false,
        consumables: [],
      },
    ],
    subtotal: 250,
    itemDiscountsTotal: 0,
    orderDiscountType: 'none',
    orderDiscountValue: 0,
    orderDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 250,
    amountPaid: 250,
    changeAmount: 0,
    balanceDue: 0,
    paymentStatus: 'paid',
    payments: [],
    notes: '',
    syncStatus: 'pending_sync',
    createdAt: now,
    ...overrides,
  };
}

const SyncManagerHarness: React.FC<{
  onReady?: (ctx: ReturnType<typeof useApp>) => void;
}> = ({ onReady }) => {
  const ctx = useApp();
  const [signedInAttempted, setSignedInAttempted] = useState(false);

  useEffect(() => {
    onReady?.(ctx);
  }, [ctx, onReady]);

  useEffect(() => {
    if (!signedInAttempted && ctx.authChecked && !ctx.session) {
      setSignedInAttempted(true);
      void ctx.loginWithPin('usr-1', '1234');
    }
  }, [ctx, signedInAttempted]);

  return <OfflineSyncManager />;
};

describe('OfflineSyncManager UI', () => {
  const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');

  const setNavigatorOnline = (online: boolean) => {
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      get: () => online,
    });
  };

  beforeEach(() => {
    setNavigatorOnline(true);
  });

  afterEach(() => {
    if (originalOnLineDescriptor) {
      Object.defineProperty(Navigator.prototype, 'onLine', originalOnLineDescriptor);
    } else {
      Object.defineProperty(window.navigator, 'onLine', {
        configurable: true,
        get: () => true,
      });
    }
  });

  it('visualizes pending offline transactions and allows manual Edit & Retry conflict resolution after reconnection', async () => {
    setNavigatorOnline(false);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const pathname = rawUrl.split('?')[0];

      if (pathname.endsWith('/api/auth/status')) {
        return jsonResponse({ needsSetup: false, quickUsers: [] });
      }
      if (pathname.endsWith('/api/auth/pin-login')) {
        return jsonResponse({
          token: 'sync-mgr-token',
          user: {
            id: 'usr-1',
            username: 'maria',
            fullName: 'Maria Santos',
            email: 'maria@printshop.local',
            role: 'admin',
            hasPin: true,
            isActive: true,
            preferredLandingModule: 'pos',
            createdAt: new Date().toISOString(),
          },
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        });
      }
      if (pathname.endsWith('/api/bootstrap')) {
        return jsonResponse({
          settings: DEFAULT_SETTINGS,
          categories: DEMO_CATEGORIES,
          supplyCategories: DEFAULT_SUPPLY_CATEGORIES,
          services: DEMO_SERVICES,
          inventory: DEMO_INVENTORY,
          suppliers: DEMO_SUPPLIERS,
          supplierDocuments: [],
          stockMovements: DEMO_STOCK_MOVEMENTS,
          customers: [],
          transactions: [],
          printJobs: [],
          expenses: [],
          shifts: [],
          users: [],
          auditLogs: [],
          serverTime: new Date().toISOString(),
        });
      }
      if (pathname.endsWith('/api/sync/batch')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          mutations?: Array<{ clientMutationId: string; payload?: Transaction }>;
        };
        return jsonResponse({
          results: (body.mutations || []).map((m) => {
            if (m.payload?.customerId) {
              return {
                clientMutationId: m.clientMutationId,
                status: 'error',
                error: 'Customer profile no longer exists on server',
              };
            }
            return {
              clientMutationId: m.clientMutationId,
              status: 'applied',
            };
          }),
          syncedAt: new Date().toISOString(),
        });
      }
      return jsonResponse({ ok: true });
    });

    let latestCtx: ReturnType<typeof useApp> | null = null;
    const { user } = renderWithProviders(
      <SyncManagerHarness onReady={(ctx) => { latestCtx = ctx; }} />,
      { fetchMock },
    );

    await waitFor(() => expect(latestCtx?.session).not.toBeNull());

    await act(async () => {
      await latestCtx!.submitTransaction(makeOfflineTxn('off_1', 'OR-OFF-901'));
    });

    expect(screen.getByText('Offline Sync Manager')).toBeInTheDocument();
    expect(screen.getByText('OR-OFF-901 · Missing Client')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Pending (1)' })).toBeInTheDocument();

    // Come back online -> batch fails with customer error, creating 1 conflict
    await act(async () => {
      setNavigatorOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => {
      expect(screen.getByText(/Customer profile no longer exists on server/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: 'Conflicts (1)' })).toBeInTheDocument();

    // Open guided Conflict Resolution modal and switch to Walk-in Customer
    await user.click(screen.getByRole('button', { name: /Resolve conflict for OR-OFF-901/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Resolve Offline Sync Conflict')).toBeInTheDocument();

    await user.click(
      within(dialog).getByLabelText(/Re-assign to Walk-in Customer/i),
    );
    await user.click(within(dialog).getByRole('button', { name: /Apply Fix & Retry Sync/i }));

    await waitFor(() => {
      expect(
        screen.getByText('All local transactions & stock updates are synchronized'),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: 'Conflicts (0)' })).toBeInTheDocument();
  });

  it('supports filtering queued items and discarding failed local mutations to keep server state', async () => {
    setNavigatorOnline(false);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const pathname = rawUrl.split('?')[0];
      if (pathname.endsWith('/api/auth/status')) return jsonResponse({ needsSetup: false, quickUsers: [] });
      if (pathname.endsWith('/api/auth/pin-login')) {
        return jsonResponse({
          token: 'sync-mgr-token-2',
          user: {
            id: 'usr-1',
            username: 'maria',
            fullName: 'Maria Santos',
            email: 'maria@printshop.local',
            role: 'admin',
            hasPin: true,
            isActive: true,
            preferredLandingModule: 'pos',
            createdAt: new Date().toISOString(),
          },
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        });
      }
      if (pathname.endsWith('/api/bootstrap')) {
        return jsonResponse({
          settings: DEFAULT_SETTINGS,
          categories: DEMO_CATEGORIES,
          supplyCategories: DEFAULT_SUPPLY_CATEGORIES,
          services: DEMO_SERVICES,
          inventory: DEMO_INVENTORY,
          suppliers: DEMO_SUPPLIERS,
          supplierDocuments: [],
          stockMovements: DEMO_STOCK_MOVEMENTS,
          customers: [],
          transactions: [],
          printJobs: [],
          expenses: [],
          shifts: [],
          users: [],
          auditLogs: [],
          serverTime: new Date().toISOString(),
        });
      }
      if (pathname.endsWith('/api/sync/batch')) {
        const body = JSON.parse(String(init?.body || '{}')) as {
          mutations?: Array<{ clientMutationId: string }>;
        };
        return jsonResponse({
          results: (body.mutations || []).map((m) => ({
            clientMutationId: m.clientMutationId,
            status: 'error',
            error: 'Insufficient stock for item',
          })),
          syncedAt: new Date().toISOString(),
        });
      }
      return jsonResponse({ ok: true });
    });

    let latestCtx: ReturnType<typeof useApp> | null = null;
    const { user } = renderWithProviders(
      <SyncManagerHarness onReady={(ctx) => { latestCtx = ctx; }} />,
      { fetchMock },
    );

    await waitFor(() => expect(latestCtx?.session).not.toBeNull());

    await act(async () => {
      await latestCtx!.submitTransaction(
        makeOfflineTxn('off_discard_1', 'OR-OFF-999', {
          customerId: null,
          customerName: 'Walk-in Customer',
        }),
      );
    });

    await act(async () => {
      setNavigatorOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => {
      expect(screen.getByText(/Insufficient stock for item/i)).toBeInTheDocument();
    });

    // Filter to Conflicts
    await user.click(screen.getByRole('tab', { name: 'Conflicts (1)' }));
    expect(screen.getByText('OR-OFF-999 · Walk-in Customer')).toBeInTheDocument();

    // Discard local change cleanly
    await user.click(screen.getByRole('button', { name: /Discard local change OR-OFF-999/i }));

    await waitFor(() => {
      expect(
        screen.getByText('All local transactions & stock updates are synchronized'),
      ).toBeInTheDocument();
    });
    expect(latestCtx!.outbox).toHaveLength(0);
  });
});
