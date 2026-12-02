import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEFAULT_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_CUSTOMERS,
  DEMO_INVENTORY,
  DEMO_SERVICES,
} from '../../shared/defaults.ts';

const scannerMockState = vi.hoisted(() => ({
  getCameras: vi.fn().mockResolvedValue([]),
  start: vi.fn().mockRejectedValue(new Error('No camera in test environment')),
  stop: vi.fn().mockResolvedValue(undefined),
  clear: vi.fn(),
  scanFileV2: vi.fn(),
  onCameraSuccess: null as null | ((decodedText: string) => void),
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
    start = async (
      target: unknown,
      config: unknown,
      onSuccess: (decodedText: string) => void,
      onError: () => void,
    ) => {
      scannerMockState.onCameraSuccess = onSuccess;
      return scannerMockState.start(target, config, onSuccess, onError);
    };
    stop = scannerMockState.stop;
    clear = scannerMockState.clear;
    scanFileV2 = scannerMockState.scanFileV2;
  },
}));

const mockNotify = vi.fn();
const mockSubmitTransaction = vi.fn().mockResolvedValue({
  transaction: {
    id: 'txn-1',
    receiptNumber: 'OR-1001',
    type: 'sale',
    totalAmount: 4,
  },
});

vi.mock('../../context/AppContext.tsx', () => ({
  useApp: () => ({
    settings: DEFAULT_SETTINGS,
    categories: DEMO_CATEGORIES,
    services: DEMO_SERVICES,
    inventory: DEMO_INVENTORY,
    customers: DEMO_CUSTOMERS,
    transactions: [],
    session: {
      token: 'tok-pos',
      user: { id: 'usr-1', username: 'cashier', fullName: 'Cashier One', role: 'admin' },
    },
    activeShift: null,
    submitTransaction: mockSubmitTransaction,
    deleteHeldOrder: vi.fn(),
    createCustomer: vi.fn(),
    hasPermission: () => true,
    notify: mockNotify,
  }),
}));

import { PosModule } from '../../modules/pos/PosModule.tsx';
import { Html5BarcodeScanner } from '../../components/inventory/Html5BarcodeScanner.tsx';

describe('POS camera barcode checkout & hardware permissions', () => {
  const originalMediaDevices = navigator.mediaDevices;
  const originalPermissions = navigator.permissions;

  beforeEach(() => {
    vi.clearAllMocks();
    scannerMockState.onCameraSuccess = null;
    scannerMockState.getCameras.mockResolvedValue([]);
    scannerMockState.start.mockRejectedValue(new Error('No camera in test environment'));
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: originalPermissions,
    });
  });

  it('scans product barcodes via device camera into POS cart, increments quantity on repeat scan, and launches CheckoutModal', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
        enumerateDevices: vi.fn().mockResolvedValue([
          { kind: 'videoinput', deviceId: 'cam-rear', label: 'Back Camera' },
        ]),
      },
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: vi.fn().mockResolvedValue({
          state: 'granted',
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }),
      },
    });

    scannerMockState.getCameras.mockResolvedValue([{ id: 'cam-rear', label: 'Back Camera' }]);
    scannerMockState.start.mockImplementation(
      async (_target: unknown, _config: unknown, onSuccess: (text: string) => void) => {
        onSuccess('480100200103'); // Photocopy (non-configurable service)
      },
    );

    render(<PosModule layoutTier="desktop" />);

    await user.click(screen.getByRole('button', { name: /Scan barcode or QR/i }));
    expect(await screen.findByText('Camera Barcode Checkout')).toBeInTheDocument();

    // First camera scan adds Photocopy and keeps scanner open in continuous mode
    await waitFor(() => expect(screen.getByText(/Recent Scans \(1\)/i)).toBeInTheDocument());
    expect(screen.getByText(/Cart: 1 line\(s\) · ₱2\.00/i)).toBeInTheDocument();

    // Scan same barcode again via Manual / USB input to verify quantity increment instead of duplicate line
    const manualInput = screen.getByLabelText(/Manual \/ USB Scanner Input/i);
    await user.type(manualInput, '480100200103');
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => expect(screen.getByText(/Recent Scans \(2\)/i)).toBeInTheDocument());
    expect(screen.getByText(/Qty 2/i)).toBeInTheDocument();
    expect(screen.getByText(/Cart: 1 line\(s\) · ₱4\.00/i)).toBeInTheDocument();

    // Proceed directly from scanner to CheckoutModal
    await user.click(screen.getByRole('button', { name: /Checkout \(1\)/i }));
    expect(await screen.findByTestId('checkout-payable-total')).toHaveTextContent('₱4.00');

    // Can return to scanner mid-checkout via Scan Item
    await user.click(screen.getByRole('button', { name: /Scan Item/i }));
    expect(await screen.findByText('Camera Barcode Checkout')).toBeInTheDocument();
  });

  it('requests camera hardware permission when blocked or prompt and starts live camera on grant', async () => {
    const user = userEvent.setup();
    const stopTrack = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => [{ stop: stopTrack }],
    });
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'cam-1', label: 'Back Camera' },
    ]);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, enumerateDevices },
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: vi.fn().mockResolvedValue({
          state: 'denied',
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }),
      },
    });

    scannerMockState.start.mockRejectedValueOnce(new Error('Permission denied'));

    render(
      <Html5BarcodeScanner
        active={true}
        autoStart={true}
        onScan={vi.fn()}
      />,
    );

    const allowBtn = await screen.findByRole('button', { name: /Allow Camera Access/i });
    await waitFor(() => expect(screen.getByText('Camera Permission Blocked')).toBeInTheDocument());

    scannerMockState.start.mockResolvedValueOnce(undefined);
    await user.click(allowBtn);

    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    expect(stopTrack).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByText(/Camera hardware permission granted/i)).toBeInTheDocument(),
    );
  });
});
