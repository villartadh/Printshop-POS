import React, { useEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { useApp } from '../../context/AppContext.tsx';
import { InventoryModule } from '../../modules/inventory/InventoryModule.tsx';
import { InventoryLabelPrintModal } from '../../components/inventory/InventoryLabelPrintModal.tsx';
import {
  DEFAULT_SETTINGS,
  DEFAULT_SUPPLY_CATEGORIES,
  DEMO_CATEGORIES,
  DEMO_INVENTORY,
  DEMO_SERVICES,
  DEMO_STOCK_MOVEMENTS,
  DEMO_SUPPLIERS,
} from '../../shared/defaults.ts';
import { matchInventoryItemFromScan } from '../../shared/barcodeScannerMatch.ts';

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

const InventoryQrHarness: React.FC = () => {
  const ctx = useApp();
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    if (!attempted && ctx.authChecked && !ctx.session) {
      setAttempted(true);
      void ctx.loginWithPin('usr-1', '1234');
    }
  }, [attempted, ctx]);

  return <InventoryModule />;
};

describe('Inventory QR Code Generator & Printable Labels', () => {
  it('opens the Inventory QR Code Label Generator from InventoryModule with SKU and product details', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const pathname = rawUrl.split('?')[0];
      if (pathname.endsWith('/api/auth/status')) {
        return jsonResponse({ needsSetup: false, quickUsers: [] });
      }
      if (pathname.endsWith('/api/auth/pin-login')) {
        return jsonResponse({
          token: 'inv-qr-token',
          user: {
            id: 'usr-1',
            username: 'maria',
            fullName: 'Maria Santos',
            email: 'maria@printshop.local',
            role: 'admin',
            hasPin: true,
            isActive: true,
            preferredLandingModule: 'inventory',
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
      return jsonResponse({ ok: true });
    });

    const { user } = renderWithProviders(<InventoryQrHarness />, { fetchMock });

    await waitFor(() => {
      const buttons = screen.getAllByRole('button', { name: 'QR Labels' });
      expect(buttons[0]).toBeEnabled();
    });

    await user.click(screen.getAllByRole('button', { name: 'QR Labels' })[0]);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Inventory QR Code Label Generator')).toBeInTheDocument();

    const firstItem = DEMO_INVENTORY[0];
    expect(
      within(dialog).getByRole('img', { name: `QR code for ${firstItem.name}` }),
    ).toBeInTheDocument();
    expect(within(dialog).getAllByText(`SKU: ${firstItem.sku}`).length).toBeGreaterThan(0);

    const previewEl = within(dialog).getByTestId('qr-payload-preview');
    const previewText = previewEl.textContent || '';
    const scanCheck = matchInventoryItemFromScan(previewText, DEMO_INVENTORY);
    expect(scanCheck.item?.id).toBe(firstItem.id);

    // Switch QR Payload Content to Compact SKU mode
    await user.selectOptions(
      within(dialog).getByLabelText('QR Payload Content'),
      'compact_sku',
    );
    expect(within(dialog).getByTestId('qr-payload-preview')).toHaveTextContent(firstItem.sku);
  });

  it('supports toggling On-Hand Stock details, copy counts, and printing QR labels', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const targetItem = DEMO_INVENTORY[0];

    const { user } = renderWithProviders(
      <InventoryLabelPrintModal
        open={true}
        onClose={vi.fn()}
        items={[targetItem]}
        allInventory={DEMO_INVENTORY}
        businessName="Print & Copy Studio"
        initialSymbol="qr"
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Inventory QR Code Label Generator')).toBeInTheDocument();

    await user.click(within(dialog).getByLabelText('Store Header'));
    await user.click(within(dialog).getByLabelText('On-Hand Stock'));

    expect(within(dialog).getByText('Print & Copy Studio')).toBeInTheDocument();
    expect(
      within(dialog).getByText(`Stock ${targetItem.quantityOnHand} ${targetItem.unit}`),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', {
        name: `Increase label copies for ${targetItem.name}`,
      }),
    );

    await waitFor(() => {
      expect(
        within(dialog).getAllByRole('img', { name: `QR code for ${targetItem.name}` }),
      ).toHaveLength(2);
    });

    await user.click(within(dialog).getByRole('button', { name: /Print QR Labels \(2\)/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    printSpy.mockRestore();
  });
});
