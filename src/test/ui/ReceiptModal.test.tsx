import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { ReceiptModal } from '../../modules/receipts/ReceiptModal.tsx';
import type { Transaction } from '../../shared/types.ts';

function createSampleTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'txn_sample_1',
    receiptNumber: 'OR-104288',
    clientMutationId: 'mut_sample_1',
    type: 'sale',
    customerId: 'cust_1',
    customerName: 'Acme Print Studio',
    cashierId: 'user_1',
    cashierName: 'Maria Santos',
    shiftId: 'shift_1',
    items: [
      {
        id: 'ci_1',
        serviceId: 'srv_1',
        sku: 'DOC-CLR',
        serviceName: 'Color Laser Print',
        pricingMethod: 'per_page',
        unitLabel: 'page',
        unitPrice: 12,
        effectiveQuantity: 10,
        displaySummary: '10 pages × 1 copy · A4',
        config: {
          quantity: 1,
          pages: 10,
          copies: 1,
          width: 1,
          height: 1,
          dimensionUnit: 'ft',
          selectedAttributes: {},
          isRush: false,
          designFee: 0,
          laborFee: 0,
          notes: 'Trim 2mm bleed on all edges',
        },
        discountType: 'none',
        discountValue: 0,
        lineSubtotal: 120,
        lineDiscount: 0,
        lineTotal: 120,
        costTotal: 40,
        requiresProductionJob: true,
        consumables: [],
      },
    ],
    subtotal: 120,
    itemDiscountsTotal: 0,
    orderDiscountType: 'none',
    orderDiscountValue: 0,
    orderDiscountAmount: 0,
    taxAmount: 14.4,
    totalAmount: 134.4,
    amountPaid: 150,
    changeAmount: 15.6,
    balanceDue: 0,
    paymentStatus: 'paid',
    payments: [
      {
        id: 'pay_1',
        methodId: 'cash',
        methodName: 'Cash',
        methodType: 'cash',
        amount: 150,
        referenceNumber: '',
        verificationStatus: 'verified',
        paidAt: '2026-11-28T09:30:00.000Z',
      },
    ],
    notes: '',
    syncStatus: 'synced',
    createdAt: '2026-11-28T09:30:00.000Z',
    ...overrides,
  };
}

describe('Receipt Preview Modal', () => {
  it('applies index.css print-specific classes across modal container, stage, and document blocks', () => {
    const txn = createSampleTransaction();
    renderWithProviders(<ReceiptModal open={true} onClose={vi.fn()} transaction={txn} />);

    expect(screen.getByText('Document & Receipt Preview')).toBeInTheDocument();

    expect(document.querySelector('.pos-modal-backdrop')).not.toBeNull();
    expect(document.querySelector('.pos-modal-dialog')).not.toBeNull();
    expect(document.querySelector('.pos-modal-body')).not.toBeNull();
    expect(document.querySelector('.receipt-preview-stage')).not.toBeNull();

    const printable = document.getElementById('printable-document');
    expect(printable).not.toBeNull();
    expect(printable).toHaveClass('font-mono-num');
    expect(printable).toHaveStyle({ width: '315px' }); // default 80mm

    const avoidBreakSections = printable?.querySelectorAll('.break-inside-avoid');
    expect(avoidBreakSections?.length).toBeGreaterThanOrEqual(5);

    const printHiddenBlocks = document.querySelectorAll('.print-hidden');
    expect(printHiddenBlocks.length).toBeGreaterThanOrEqual(2);
  });

  it('switches paper formats, copy modes, and preview zoom before printing', async () => {
    const txn = createSampleTransaction();
    const { user } = renderWithProviders(
      <ReceiptModal open={true} onClose={vi.fn()} transaction={txn} />,
    );

    const printable = document.getElementById('printable-document');
    expect(printable).toHaveStyle({ width: '315px' });

    // Switch to 58mm thermal
    await user.selectOptions(screen.getByLabelText('Paper Format'), '58mm');
    expect(printable).toHaveStyle({ width: '230px' });

    // Switch to A4 sheet
    await user.selectOptions(screen.getByLabelText('Paper Format'), 'A4');
    expect(printable).toHaveStyle({ width: '640px' });

    // Customer copy hides internal item production notes; Internal copy reveals them
    expect(screen.queryByText(/Trim 2mm bleed on all edges/i)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Copy Mode'), 'internal');
    expect(screen.getByText(/Note: Trim 2mm bleed on all edges/i)).toBeInTheDocument();
    expect(screen.getByText('INTERNAL PRODUCTION COPY')).toBeInTheDocument();

    // Preview zoom scales .receipt-preview-stage
    const stage = document.querySelector('.receipt-preview-stage') as HTMLElement;
    expect(stage.style.transform).toBe('');
    await user.click(screen.getByRole('button', { name: '125%' }));
    expect(stage.style.transform).toBe('scale(1.25)');
    await user.click(screen.getByRole('button', { name: '75%' }));
    expect(stage.style.transform).toBe('scale(0.75)');
  });

  it('displays draft and voided status banners and syncs doc type when switching transactions', async () => {
    const draftTxn = createSampleTransaction({
      id: 'draft_1',
      receiptNumber: 'DRAFT-PREVIEW',
      type: 'sale',
    });

    const { rerender } = renderWithProviders(
      <ReceiptModal open={true} onClose={vi.fn()} transaction={draftTxn} isDraft={true} />,
    );

    expect(screen.getByText('DRAFT PREVIEW — NOT YET RECORDED')).toBeInTheDocument();

    const quotationTxn = createSampleTransaction({
      id: 'txn_qt_1',
      receiptNumber: 'QT-2001',
      type: 'quotation',
    });
    rerender(
      <ReceiptModal open={true} onClose={vi.fn()} transaction={quotationTxn} isDraft={false} />,
    );

    expect(screen.getByText('PRINTING QUOTATION')).toBeInTheDocument();
    expect(screen.getByText('QUOTATION — NOT AN OFFICIAL RECEIPT')).toBeInTheDocument();

    const voidedTxn = createSampleTransaction({
      id: 'txn_void_1',
      receiptNumber: 'OR-9999',
      type: 'sale',
      paymentStatus: 'voided',
      voidReason: 'Customer cancelled order',
    });
    rerender(
      <ReceiptModal open={true} onClose={vi.fn()} transaction={voidedTxn} isDraft={false} />,
    );

    expect(screen.getByText('OFFICIAL RECEIPT / SALES SLIP')).toBeInTheDocument();
    expect(screen.getByText(/VOIDED · Customer cancelled order/i)).toBeInTheDocument();
  });

  it('invokes window.print() when Print Document is clicked', async () => {
    const printSpy = vi.fn();
    vi.stubGlobal('print', printSpy);

    const txn = createSampleTransaction();
    const { user } = renderWithProviders(
      <ReceiptModal open={true} onClose={vi.fn()} transaction={txn} />,
    );

    await user.click(screen.getByRole('button', { name: /Print Document/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
  });
});
