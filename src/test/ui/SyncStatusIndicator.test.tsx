import React, { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { TopUtilityBar } from '../../components/layout/TopUtilityBar.tsx';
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
import { getOfflineDbStatus, saveOfflineSnapshot } from '../../services/offlineDb.ts';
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

const SyncTestHarness: React.FC<{
  autoSignIn?: boolean;
  onReady?: (ctx: ReturnType<typeof useApp>) => void;
}> = ({ autoSignIn = false, onReady }) => {
  const ctx = useApp();
  const [signedInAttempted, setSignedInAttempted] = useState(false);

  useEffect(() => {
    onReady?.(ctx);
  }, [ctx, onReady]);

  useEffect(() => {
    if (autoSignIn && !signedInAttempted && ctx.authChecked && !ctx.session) {
      setSignedInAttempted(true);
      void ctx.loginWithPin('usr-1', '1234');
    }
  }, [autoSignIn, ctx, signedInAttempted]);

  return (
    <div>
      <TopUtilityBar
        layoutTier="desktop"
        windowWidth={1280}
        activeModule={ctx.activeModule}
        onOpenSearch={vi.fn()}
        onOpenDevices={vi.fn()}
      />
      <div data-testid="toast-region">
        {ctx.toasts.map((t) => (
          <div key={t.id}>{t.text}</div>
        ))}
      </div>
    </div>
  );
};

function makeOfflineSampleTransaction(id = 'txn_off_1'): Transaction {
  const now = new Date().toISOString();
  return {
    id,
    receiptNumber: 'OR-OFF-001',
    clientMutationId: `mut_${id}`,
    type: 'sale',
    customerId: null,
    customerName: 'Walk-in Customer',
    cashierId: 'usr-1',
    cashierName: 'Maria Santos',
    shiftId: null,
    items: [],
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
    payments: [
      {
        id: 'pay-1',
        methodId: 'cash',
        methodName: 'Cash',
        methodType: 'cash',
        amount: 250,
        referenceNumber: '',
        verificationStatus: 'verified',
        paidAt: now,
      },
    ],
    notes: '',
    syncStatus: 'pending_sync',
    createdAt: now,
  };
}

describe('SyncStatusIndicator & Offline DB Monitoring', () => {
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

  it('monitors IndexedDB offline database health and snapshot cache status inside the header popover', async () => {
    await saveOfflineSnapshot('bootstrap', {
      settings: DEFAULT_SETTINGS,
      categories: DEMO_CATEGORIES,
      services: DEMO_SERVICES,
      inventory: DEMO_INVENTORY,
      serverTime: new Date().toISOString(),
    });

    const dbHealth = await getOfflineDbStatus();
    expect(dbHealth.availability).toBe('ready');
    expect(dbHealth.hasCachedSnapshot).toBe(true);
    expect(dbHealth.outboxCount).toBe(0);

    const { user } = renderWithProviders(<SyncTestHarness />);

    const syncButton = await screen.findByRole('button', {
      name: /Offline database and sync status/i,
    });
    expect(syncButton).toHaveAttribute('data-db-status', 'ready');
    expect(syncButton).toHaveTextContent('Synced');

    await user.click(syncButton);

    const dialog = screen.getByRole('dialog', {
      name: /Offline database and sync monitor/i,
    });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('printshop_pos_offline_v1')).toBeInTheDocument();
    expect(screen.getByText('IndexedDB Ready')).toBeInTheDocument();
    expect(screen.getByText(/Cached \(/i)).toBeInTheDocument();
    expect(screen.getByText(/0 pending · 0 conflicts/i)).toBeInTheDocument();
  });

  it('queues local changes while offline and notifies the user in the header when synced with the server', async () => {
    setNavigatorOnline(false);

    let batchSyncCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const pathname = rawUrl.split('?')[0];

      if (pathname.endsWith('/api/auth/status')) {
        return jsonResponse({ needsSetup: false, quickUsers: [] });
      }
      if (pathname.endsWith('/api/auth/pin-login')) {
        return jsonResponse({
          token: 'sync-test-token',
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
        batchSyncCalls += 1;
        const body = JSON.parse(String(init?.body || '{}')) as {
          mutations?: Array<{ clientMutationId: string }>;
        };
        return jsonResponse({
          results: (body.mutations || []).map((m) => ({
            clientMutationId: m.clientMutationId,
            status: 'applied',
          })),
          syncedAt: new Date().toISOString(),
        });
      }
      return jsonResponse({ ok: true });
    });

    let latestCtx: ReturnType<typeof useApp> | null = null;
    const { user } = renderWithProviders(
      <SyncTestHarness
        autoSignIn={true}
        onReady={(ctx) => {
          latestCtx = ctx;
        }}
      />,
      { fetchMock },
    );

    await waitFor(() => expect(latestCtx?.session).not.toBeNull());

    // Queue an offline sale transaction
    await act(async () => {
      await latestCtx!.submitTransaction(makeOfflineSampleTransaction('txn_sync_1'));
    });

    const syncButton = screen.getByRole('button', {
      name: /Offline database and sync status/i,
    });
    expect(syncButton).toHaveTextContent('Offline (1)');

    // Inspect offline queue inside popover
    await user.click(syncButton);
    expect(screen.getByText('POS Sale Checkout')).toBeInTheDocument();
    expect(screen.getByText(/1 pending · 0 conflicts/i)).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Come back online -> triggers automatic sync and shows header confirmation notice
    await act(async () => {
      setNavigatorOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(batchSyncCalls).toBe(1));
    await waitFor(() => {
      expect(syncButton).toHaveTextContent('Synced +1');
    });

    const statusBanner = await screen.findByRole('status');
    expect(statusBanner).toHaveTextContent(/Pending changes synchronized/i);
    expect(statusBanner).toHaveTextContent(/Synced 1 sale with the server/i);
    expect(screen.getByTestId('toast-region')).toHaveTextContent(
      /Synchronized 1 pending local change\(s\) \(1 sale\) with the server\./i,
    );

    // Open popover after sync -> shows last upload summary & 0 pending
    await user.click(syncButton);
    expect(screen.getByText('Last upload completed')).toBeInTheDocument();
    expect(screen.getByText(/0 pending · 0 conflicts/i)).toBeInTheDocument();
  });

  it('surfaces sync conflicts in the header and lets operators remove failed mutations', async () => {
    setNavigatorOnline(false);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const pathname = rawUrl.split('?')[0];

      if (pathname.endsWith('/api/auth/status')) {
        return jsonResponse({ needsSetup: false, quickUsers: [] });
      }
      if (pathname.endsWith('/api/auth/pin-login')) {
        return jsonResponse({
          token: 'sync-test-token',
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
      <SyncTestHarness
        autoSignIn={true}
        onReady={(ctx) => {
          latestCtx = ctx;
        }}
      />,
      { fetchMock },
    );

    await waitFor(() => expect(latestCtx?.session).not.toBeNull());

    await act(async () => {
      await latestCtx!.submitTransaction(makeOfflineSampleTransaction('txn_conflict_1'));
    });

    await act(async () => {
      setNavigatorOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    const syncButton = screen.getByRole('button', {
      name: /Offline database and sync status/i,
    });
    await waitFor(() => expect(syncButton).toHaveTextContent('Sync Issue (1)'));

    await user.click(syncButton);
    expect(screen.getByText('Insufficient stock for item')).toBeInTheDocument();
    expect(screen.getByText(/0 pending · 1 conflict/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Remove failed POS Sale Checkout/i }));
    await waitFor(() => expect(syncButton).toHaveTextContent('Synced'));
    expect(screen.getByText(/0 pending · 0 conflicts/i)).toBeInTheDocument();
  });

  it('gracefully reports unavailable status when IndexedDB is missing', async () => {
    const prevIndexedDb = globalThis.indexedDB;
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    try {
      const status = await getOfflineDbStatus();
      expect(status.availability).toBe('unavailable');
      expect(status.hasCachedSnapshot).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        writable: true,
        value: prevIndexedDb,
      });
    }
  });

  it('displays explicit online, offline, and active syncing PWA states driven by IndexedDB queue', async () => {
    let resolveSyncRequest: ((value: Response) => void) | null = null;
    setNavigatorOnline(true);

    const fetchMock = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const pathname = rawUrl.split('?')[0];

      if (pathname.endsWith('/api/auth/status')) {
        return jsonResponse({ needsSetup: false, quickUsers: [] });
      }
      if (pathname.endsWith('/api/auth/pin-login')) {
        return jsonResponse({
          token: 'pwa-sync-token',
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
        return await new Promise<Response>((resolve) => {
          resolveSyncRequest = resolve;
        });
      }
      return jsonResponse({ ok: true });
    });

    let latestCtx: ReturnType<typeof useApp> | null = null;
    const { user } = renderWithProviders(
      <SyncTestHarness
        autoSignIn={true}
        onReady={(ctx) => {
          latestCtx = ctx;
        }}
      />,
      { fetchMock },
    );

    await waitFor(() => expect(latestCtx?.session).not.toBeNull());

    const syncButton = screen.getByRole('button', {
      name: /Offline database and sync status/i,
    });
    expect(syncButton).toHaveAttribute('data-sync-state', 'online');
    expect(syncButton).toHaveTextContent('Online · Synced');

    await act(async () => {
      setNavigatorOnline(false);
      window.dispatchEvent(new Event('offline'));
    });

    await waitFor(() => expect(syncButton).toHaveAttribute('data-sync-state', 'offline'));
    expect(syncButton).toHaveTextContent('Offline');

    await act(async () => {
      await latestCtx!.submitTransaction(makeOfflineSampleTransaction('txn_pwa_1'));
    });
    expect(syncButton).toHaveTextContent('Offline (1)');

    await act(async () => {
      setNavigatorOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(syncButton).toHaveAttribute('data-sync-state', 'syncing'));
    expect(syncButton).toHaveTextContent('Syncing (1)');

    await act(async () => {
      resolveSyncRequest?.(
        jsonResponse({
          results: [{ clientMutationId: 'mut_txn_pwa_1', status: 'applied' }],
          syncedAt: new Date().toISOString(),
        }),
      );
    });

    await waitFor(() => expect(syncButton).toHaveAttribute('data-sync-state', 'online'));
    expect(syncButton).toHaveTextContent('Online · Synced +1');

    await user.click(syncButton);
    expect(screen.getByText(/PWA Sync & Offline Database/i)).toBeInTheDocument();
  });
});
