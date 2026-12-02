import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const scannerMockState = vi.hoisted(() => ({
  getCameras: vi.fn().mockResolvedValue([]),
  start: vi.fn().mockRejectedValue(new Error('No camera in test environment')),
  stop: vi.fn().mockResolvedValue(undefined),
  clear: vi.fn(),
  scanFileV2: vi.fn(),
}));

vi.mock('html5-qrcode', () => ({
  Html5QrcodeSupportedFormats: {
    QR_CODE: 0,
    CODE_128: 1,
    CODE_39: 2,
    CODE_93: 3,
    EAN_13: 4,
    EAN_8: 5,
    UPC_A: 6,
    UPC_E: 7,
    ITF: 8,
    CODABAR: 9,
    DATA_MATRIX: 10,
    PDF_417: 11,
    AZTEC: 12,
  },
  Html5Qrcode: class MockHtml5Qrcode {
    isScanning = false;
    static getCameras = scannerMockState.getCameras;
    start = scannerMockState.start;
    stop = scannerMockState.stop;
    clear = scannerMockState.clear;
    scanFileV2 = scannerMockState.scanFileV2;
  },
}));

import { InventoryItemDialog } from '../../components/inventory/InventoryItemDialog.tsx';
import { DEFAULT_SUPPLY_CATEGORIES, DEMO_INVENTORY } from '../../shared/defaults.ts';

describe('InventoryItemDialog', () => {
  const originalMediaDevices = navigator.mediaDevices;

  beforeEach(() => {
    vi.clearAllMocks();
    scannerMockState.getCameras.mockResolvedValue([]);
    scannerMockState.start.mockRejectedValue(new Error('No camera in test environment'));
    scannerMockState.scanFileV2.mockReset();
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
  });

  it('auto-updates suggested SKU from category and supplier, supports manual override, and validates duplicates', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <InventoryItemDialog
        open={true}
        onClose={onClose}
        existingItems={DEMO_INVENTORY}
        supplyCategories={DEFAULT_SUPPLY_CATEGORIES}
        onSave={onSave}
      />,
    );

    const skuInput = screen.getByLabelText(/Product SKU/i) as HTMLInputElement;
    expect(skuInput.value).toBe('PAP-GEN-001');

    // Change supply category to Ink & Toner -> updates SKU prefix and default unit
    await user.selectOptions(screen.getByLabelText(/Supply Category/i), 'sup-cat-ink-toner');
    expect(skuInput.value).toBe('INK-GEN-001');
    expect((screen.getByLabelText(/Stock Unit/i) as HTMLInputElement).value).toBe('bottle');

    // Enter supplier -> updates SKU supplier code
    await user.type(screen.getByLabelText(/Supplier Name/i), 'Epson Partner Hub');
    expect(skuInput.value).toBe('INK-EPP-001');

    // Enable manual override and type duplicate SKU from DEMO_INVENTORY
    await user.click(screen.getByRole('button', { name: /Manual Override/i }));
    await user.clear(skuInput);
    await user.type(skuInput, 'MAT-PAP-A4');
    expect(screen.getByText(/is already used by/i)).toBeInTheDocument();

    // Reset back to auto-generated SKU
    await user.click(screen.getByRole('button', { name: /Use Auto/i }));
    expect(skuInput.value).toBe('INK-EPP-001');

    // Fill name and submit
    await user.type(screen.getByLabelText(/Item Name/i), 'Cyan Dye Ink 1L');
    await user.click(screen.getByRole('button', { name: /Save Item/i }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const savedPayload = onSave.mock.calls[0][0];
    expect(savedPayload).toMatchObject({
      name: 'Cyan Dye Ink 1L',
      sku: 'INK-EPP-001',
      categoryId: 'sup-cat-ink-toner',
      unit: 'bottle',
      supplier: 'Epson Partner Hub',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('scans a physical product barcode directly into the Barcode field via html5-qrcode', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });
    scannerMockState.getCameras.mockResolvedValue([
      { id: 'cam-1', label: 'Back Camera' },
    ]);
    scannerMockState.start.mockImplementation(
      async (_target: unknown, _config: unknown, onSuccess: (text: string) => void) => {
        onSuccess('4901234567890');
      },
    );

    render(
      <InventoryItemDialog
        open={true}
        onClose={vi.fn()}
        existingItems={DEMO_INVENTORY}
        supplyCategories={DEFAULT_SUPPLY_CATEGORIES}
        onSave={onSave}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Scan Barcode/i }));

    await waitFor(() =>
      expect(screen.getByText(/Captured barcode: 4901234567890/i)).toBeInTheDocument(),
    );

    const barcodeInput = screen.getByLabelText(/Barcode \(Optional\)/i) as HTMLInputElement;
    expect(barcodeInput.value).toBe('4901234567890');

    await user.type(screen.getByLabelText(/Item Name/i), 'Vinyl Roll Gloss 54in');
    await user.click(screen.getByRole('button', { name: /Save Item/i }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      name: 'Vinyl Roll Gloss 54in',
      barcode: '4901234567890',
    });
  });

  it('validates duplicate physical barcodes and prevents saving conflicts', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    scannerMockState.scanFileV2.mockResolvedValue({ decodedText: '480001001003' });

    render(
      <InventoryItemDialog
        open={true}
        onClose={vi.fn()}
        existingItems={DEMO_INVENTORY}
        supplyCategories={DEFAULT_SUPPLY_CATEGORIES}
        onSave={onSave}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Scan Barcode/i }));
    const fileInput = screen.getByLabelText(/Upload barcode image/i);
    await user.upload(
      fileInput,
      new File(['img'], 'duplicate.png', { type: 'image/png' }),
    );

    await waitFor(() =>
      expect(
        screen.getByText(/Barcode "480001001003" is already assigned to "Laminating Film A4 \(125mic\)"/i),
      ).toBeInTheDocument(),
    );

    await user.type(screen.getByLabelText(/Item Name/i), 'Duplicate Film');
    await user.click(screen.getByRole('button', { name: /Save Item/i }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('pre-fills initialBarcode when opened from an unrecognized scanner lookup', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <InventoryItemDialog
        open={true}
        onClose={vi.fn()}
        initialBarcode="480111222333"
        existingItems={DEMO_INVENTORY}
        supplyCategories={DEFAULT_SUPPLY_CATEGORIES}
        onSave={onSave}
      />,
    );

    const barcodeInput = screen.getByLabelText(/Barcode \(Optional\)/i) as HTMLInputElement;
    expect(barcodeInput.value).toBe('480111222333');

    await user.type(screen.getByLabelText(/Item Name/i), 'Heavy Cardstock 300gsm');
    await user.click(screen.getByRole('button', { name: /Save Item/i }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      name: 'Heavy Cardstock 300gsm',
      barcode: '480111222333',
    });
  });
});
