import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_SETTINGS, DEMO_CUSTOMERS, DEMO_TRANSACTIONS } from '../../shared/defaults.ts';
import {
  buildLoyaltyMemberCode,
  encodeLoyaltyCardQrPayload,
} from '../../shared/loyaltyCardQr.ts';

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

const mockNotify = vi.fn();
const mockCreateCustomer = vi.fn();
const mockCollectBalance = vi.fn();

vi.mock('../../context/AppContext.tsx', () => ({
  useApp: () => ({
    settings: DEFAULT_SETTINGS,
    notify: mockNotify,
    customers: DEMO_CUSTOMERS,
    transactions: DEMO_TRANSACTIONS,
    printJobs: [],
    createCustomer: mockCreateCustomer,
    collectCustomerBalance: mockCollectBalance,
  }),
}));

import { PrintableLoyaltyCardModal } from '../../components/customers/PrintableLoyaltyCardModal.tsx';
import { CustomersModule } from '../../modules/customers/CustomersModule.tsx';
import { PosQuickModals } from '../../components/pos/PosQuickModals.tsx';

describe('Printable Loyalty Card and QR Scanning features', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scannerMockState.getCameras.mockResolvedValue([]);
    scannerMockState.start.mockRejectedValue(new Error('No camera in test environment'));
    scannerMockState.scanFileV2.mockReset();
  });

  it('generates a printable CR80 loyalty card with a scannable QR code and supports multi-card print', async () => {
    const user = userEvent.setup();
    const printSpy = vi.fn();
    vi.stubGlobal('print', printSpy);

    const customer = DEMO_CUSTOMERS[0];
    render(
      <PrintableLoyaltyCardModal
        open={true}
        onClose={vi.fn()}
        customer={customer}
        customers={DEMO_CUSTOMERS}
        branding={DEFAULT_SETTINGS.branding}
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        onNotify={mockNotify}
      />,
    );

    expect(screen.getByTestId('loyalty-card-front')).toBeInTheDocument();
    expect(screen.getByTestId('loyalty-card-back')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: `Loyalty QR code for ${customer.name}` }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(buildLoyaltyMemberCode(customer)).length).toBeGreaterThanOrEqual(1);

    // Switch to 4 cards per sheet
    await user.selectOptions(screen.getByLabelText('Cards Per Print Sheet'), '4');
    expect(screen.getByRole('button', { name: /Print Cards \(4\)/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Print Cards \(4\)/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('scans a customer loyalty card QR code in CustomersModule to open their Loyalty profile and generate a card', async () => {
    const user = userEvent.setup();
    const targetCustomer = DEMO_CUSTOMERS[1];
    const qrPayload = encodeLoyaltyCardQrPayload(targetCustomer, DEFAULT_SETTINGS.branding.storeId);

    render(<CustomersModule />);

    await user.click(screen.getByRole('button', { name: /Scan Loyalty QR/i }));
    expect(screen.getByText('Scan Loyalty Card QR Code')).toBeInTheDocument();

    const qrInput = screen.getByLabelText(/Manual \/ QR Payload \/ Member Code/i);
    await user.click(qrInput);
    await user.paste(qrPayload);
    await user.click(screen.getByRole('button', { name: 'Lookup' }));

    await user.click(screen.getByRole('button', { name: /Open Loyalty Profile/i }));

    const loyaltySection = await screen.findByLabelText('Customer loyalty summary');
    await user.click(within(loyaltySection).getByRole('button', { name: /Loyalty Card/i }));

    expect(await screen.findByText('Printable Loyalty Card')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: `Loyalty QR code for ${targetCustomer.name}` }),
    ).toBeInTheDocument();
  });

  it('handles QR code scan via image upload in POS scanner modal and closes on match', async () => {
    const user = userEvent.setup();
    const targetCustomer = DEMO_CUSTOMERS[0];
    const qrPayload = encodeLoyaltyCardQrPayload(targetCustomer);
    scannerMockState.scanFileV2.mockResolvedValue({ decodedText: qrPayload });

    const onScanCode = vi.fn().mockReturnValue(true);
    const onCloseScanner = vi.fn();

    render(
      <PosQuickModals
        taxCurrency={DEFAULT_SETTINGS.taxAndCurrency}
        customItemOpen={false}
        onCloseCustomItem={vi.fn()}
        customName=""
        onChangeCustomName={vi.fn()}
        customPrice="50"
        onChangeCustomPrice={vi.fn()}
        customQty="1"
        onChangeCustomQty={vi.fn()}
        onSubmitCustomItem={vi.fn()}
        discountModalOpen={false}
        onCloseDiscountModal={vi.fn()}
        orderDiscountType="none"
        onChangeOrderDiscountType={vi.fn()}
        orderDiscountValue={0}
        onChangeOrderDiscountValue={vi.fn()}
        recallModalOpen={false}
        onCloseRecallModal={vi.fn()}
        heldOrders={[]}
        onRecallOrder={vi.fn()}
        quickCustomerOpen={false}
        onCloseQuickCustomer={vi.fn()}
        newCustName=""
        onChangeNewCustName={vi.fn()}
        newCustPhone=""
        onChangeNewCustPhone={vi.fn()}
        onSubmitQuickCustomer={vi.fn()}
        scannerOpen={true}
        onCloseScanner={onCloseScanner}
        searchQuery=""
        onChangeSearchQuery={vi.fn()}
        onScanCode={onScanCode}
        onNotify={mockNotify}
      />,
    );

    const fileInput = screen.getByLabelText(/Upload barcode image/i);
    const fakeImage = new File(['qr-image'], 'loyalty-qr.png', { type: 'image/png' });
    await user.upload(fileInput, fakeImage);

    await waitFor(() => expect(onScanCode).toHaveBeenCalledWith(qrPayload));
    expect(onCloseScanner).toHaveBeenCalledTimes(1);
  });
});
