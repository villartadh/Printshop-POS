import React, { useEffect, useState } from 'react';
import { CheckCircle2, QrCode, ScanBarcode, ShoppingCart } from 'lucide-react';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import type { TaxAndCurrencyConfig, Transaction } from '../../shared/types.ts';
import { Button, Input, Select } from '../ui/Primitives.tsx';
import { EmptyState, Modal } from '../ui/Overlays.tsx';
import { Html5BarcodeScanner, playBarcodeBeep } from '../inventory/Html5BarcodeScanner.tsx';

export interface PosScanEntry {
  id: string;
  code: string;
  matched: boolean;
  kind: 'service' | 'customer' | 'unknown';
  label: string;
  detail?: string;
  requiresConfiguration?: boolean;
  scannedAt: string;
}

interface PosQuickModalsProps {
  taxCurrency: TaxAndCurrencyConfig;
  // Custom item modal
  customItemOpen: boolean;
  onCloseCustomItem: () => void;
  customName: string;
  onChangeCustomName: (val: string) => void;
  customPrice: string;
  onChangeCustomPrice: (val: string) => void;
  customQty: string;
  onChangeCustomQty: (val: string) => void;
  onSubmitCustomItem: (e: React.FormEvent) => void;
  // Order discount modal
  discountModalOpen: boolean;
  onCloseDiscountModal: () => void;
  orderDiscountType: 'none' | 'percent' | 'fixed';
  onChangeOrderDiscountType: (val: 'none' | 'percent' | 'fixed') => void;
  orderDiscountValue: number;
  onChangeOrderDiscountValue: (val: number) => void;
  // Recall held orders modal
  recallModalOpen: boolean;
  onCloseRecallModal: () => void;
  heldOrders: Transaction[];
  onRecallOrder: (held: Transaction) => Promise<void>;
  // Quick add customer modal
  quickCustomerOpen: boolean;
  onCloseQuickCustomer: () => void;
  newCustName: string;
  onChangeNewCustName: (val: string) => void;
  newCustPhone: string;
  onChangeNewCustPhone: (val: string) => void;
  onSubmitQuickCustomer: () => Promise<void>;
  // Scanner lookup modal (QR loyalty card + SKU/barcode)
  scannerOpen: boolean;
  onCloseScanner: () => void;
  searchQuery: string;
  onChangeSearchQuery: (val: string) => void;
  onScanCode: (code: string) => boolean;
  onScanCodeDetailed?: (code: string) => {
    matched: boolean;
    kind: 'service' | 'customer' | 'unknown';
    label: string;
    detail?: string;
    requiresConfiguration?: boolean;
  };
  defaultContinuousScan?: boolean;
  scannerMode?: 'barcode' | 'loyalty';
  cartItemCount?: number;
  cartTotal?: number;
  onProceedToCheckout?: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export const PosQuickModals: React.FC<PosQuickModalsProps> = ({
  taxCurrency,
  customItemOpen,
  onCloseCustomItem,
  customName,
  onChangeCustomName,
  customPrice,
  onChangeCustomPrice,
  customQty,
  onChangeCustomQty,
  onSubmitCustomItem,
  discountModalOpen,
  onCloseDiscountModal,
  orderDiscountType,
  onChangeOrderDiscountType,
  orderDiscountValue,
  onChangeOrderDiscountValue,
  recallModalOpen,
  onCloseRecallModal,
  heldOrders,
  onRecallOrder,
  quickCustomerOpen,
  onCloseQuickCustomer,
  newCustName,
  onChangeNewCustName,
  newCustPhone,
  onChangeNewCustPhone,
  onSubmitQuickCustomer,
  scannerOpen,
  onCloseScanner,
  searchQuery,
  onChangeSearchQuery,
  onScanCode,
  onScanCodeDetailed,
  defaultContinuousScan = false,
  scannerMode = 'barcode',
  cartItemCount = 0,
  cartTotal = 0,
  onProceedToCheckout,
  onNotify,
}) => {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [continuousScan, setContinuousScan] = useState(defaultContinuousScan);
  const [scanHistory, setScanHistory] = useState<PosScanEntry[]>([]);

  useEffect(() => {
    if (scannerOpen) {
      setContinuousScan(defaultContinuousScan);
      setScanHistory([]);
    }
  }, [scannerOpen, defaultContinuousScan]);

  const handleResolvedScan = (decodedText: string) => {
    const trimmed = decodedText.trim();
    if (!trimmed) return;

    const detailed: {
      matched: boolean;
      kind: 'service' | 'customer' | 'unknown';
      label: string;
      detail?: string;
      requiresConfiguration?: boolean;
    } = onScanCodeDetailed
      ? onScanCodeDetailed(trimmed)
      : (() => {
          const matched = onScanCode(trimmed);
          return {
            matched,
            kind: matched ? 'service' : 'unknown',
            label: matched ? trimmed : `Unrecognized code "${trimmed}"`,
          };
        })();

    if (soundEnabled) {
      playBarcodeBeep(detailed.matched);
    }

    setScanHistory((prev) => [
      {
        id: `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        code: trimmed,
        matched: detailed.matched,
        kind: detailed.kind,
        label: detailed.label,
        detail: detailed.detail,
        requiresConfiguration: detailed.requiresConfiguration,
        scannedAt: new Date().toISOString(),
      },
      ...prev.slice(0, 9),
    ]);

    if (detailed.matched) {
      if (detailed.requiresConfiguration || !continuousScan) {
        onCloseScanner();
      }
    }
  };

  return (
    <>
      <Modal
        open={customItemOpen}
        onClose={onCloseCustomItem}
        title="Add Custom Service"
        subtitle="One-off print job or manual line item"
        maxWidth="sm"
      >
        <form onSubmit={onSubmitCustomItem} className="space-y-3.5">
          <Input
            label="Service / Item Description"
            placeholder="e.g. Custom Die-Cut Vinyl Sticker"
            value={customName}
            onChange={(e) => onChangeCustomName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={`Unit Price (${taxCurrency.currencySymbol})`}
              type="number"
              min="1"
              step="0.01"
              value={customPrice}
              onChange={(e) => onChangeCustomPrice(e.target.value)}
              required
            />
            <Input
              label="Quantity"
              type="number"
              min="1"
              value={customQty}
              onChange={(e) => onChangeCustomQty(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={onCloseCustomItem}>
              Cancel
            </Button>
            <Button type="submit">Add to Order</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={discountModalOpen}
        onClose={onCloseDiscountModal}
        title="Order Discount"
        maxWidth="sm"
        footer={
          <Button size="sm" onClick={onCloseDiscountModal}>
            Apply
          </Button>
        }
      >
        <div className="space-y-3">
          <Select
            label="Discount Type"
            value={orderDiscountType}
            onChange={(e) =>
              onChangeOrderDiscountType(e.target.value as 'none' | 'percent' | 'fixed')
            }
            options={[
              { value: 'none', label: 'No Discount' },
              { value: 'percent', label: 'Percentage (%)' },
              { value: 'fixed', label: `Fixed Amount (${taxCurrency.currencySymbol})` },
            ]}
          />
          {orderDiscountType !== 'none' && (
            <Input
              label={orderDiscountType === 'percent' ? 'Discount (%)' : 'Discount Amount'}
              type="number"
              min="0"
              step="0.01"
              value={orderDiscountValue}
              onChange={(e) =>
                onChangeOrderDiscountValue(Math.max(0, Number(e.target.value) || 0))
              }
            />
          )}
        </div>
      </Modal>

      <Modal
        open={recallModalOpen}
        onClose={onCloseRecallModal}
        title="Recall Held Orders"
        maxWidth="md"
      >
        {heldOrders.length === 0 ? (
          <EmptyState
            title="No held orders"
            description="Orders put on hold during checkout will appear here."
          />
        ) : (
          <div className="space-y-2.5">
            {heldOrders.map((h) => (
              <div
                key={h.id}
                className="p-3 rounded-lg border border-[var(--pos-border)] flex items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold text-[var(--pos-text)]">
                    {h.receiptNumber} · {h.customerName}
                  </div>
                  <div className="text-xs text-[var(--pos-text-muted)]">
                    {h.items.length} item(s) · {formatCurrency(h.totalAmount, taxCurrency)}
                  </div>
                </div>
                <Button size="sm" onClick={() => void onRecallOrder(h)}>
                  Recall
                </Button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <Modal
        open={quickCustomerOpen}
        onClose={onCloseQuickCustomer}
        title="Quick Add Customer"
        maxWidth="sm"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await onSubmitQuickCustomer();
          }}
          className="space-y-3"
        >
          <Input
            label="Customer Name"
            value={newCustName}
            onChange={(e) => onChangeNewCustName(e.target.value)}
            required
          />
          <Input
            label="Phone Number"
            value={newCustPhone}
            onChange={(e) => onChangeNewCustPhone(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={onCloseQuickCustomer}>
              Cancel
            </Button>
            <Button type="submit">Save &amp; Select</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={scannerOpen}
        onClose={onCloseScanner}
        title={scannerMode === 'loyalty' ? 'Scan Loyalty Card QR' : 'Camera Barcode Checkout'}
        subtitle={
          scannerMode === 'loyalty'
            ? "Scan a customer's Loyalty Card QR to link their profile, or enter a product barcode"
            : 'Scan product barcodes directly into the cart, or scan a Loyalty Card QR'
        }
        maxWidth="md"
        footer={
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono-num text-[var(--pos-text-muted)]">
              {cartItemCount > 0
                ? `Cart: ${cartItemCount} line(s) · ${formatCurrency(cartTotal, taxCurrency)}`
                : 'Supports EAN-13, UPC-A, Code 128 & Loyalty QR'}
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={onCloseScanner}>
                Close
              </Button>
              {onProceedToCheckout && (
                <Button
                  type="button"
                  size="sm"
                  disabled={cartItemCount === 0}
                  onClick={() => {
                    onCloseScanner();
                    onProceedToCheckout();
                  }}
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  Checkout{cartItemCount > 0 ? ` (${cartItemCount})` : ''}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50">
            <label className="flex items-center gap-2 text-xs font-medium text-[var(--pos-text)] cursor-pointer">
              <input
                type="checkbox"
                checked={continuousScan}
                onChange={(e) => setContinuousScan(e.target.checked)}
                className="h-4 w-4 accent-[var(--pos-primary)]"
              />
              <span>Keep camera open for multi-item scanning</span>
            </label>
            <span className="text-[11px] text-[var(--pos-text-muted)]">
              {continuousScan ? 'Rapid entry mode' : 'Closes on first match'}
            </span>
          </div>

          <Html5BarcodeScanner
            active={scannerOpen}
            compact
            title="POS Camera QR & Barcode Scanner"
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((prev) => !prev)}
            onScan={(decodedText) => handleResolvedScan(decodedText)}
            onError={(msg) => onNotify?.(msg, 'error')}
          >
            {scanHistory.length > 0 && (
              <div className="pt-2 border-t border-[var(--pos-border)] space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[var(--pos-text-muted)]">
                  <span>Recent Scans ({scanHistory.length})</span>
                  <button
                    type="button"
                    onClick={() => setScanHistory([])}
                    className="text-[var(--pos-primary)] hover:underline cursor-pointer normal-case font-medium"
                  >
                    Clear log
                  </button>
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1">
                  {scanHistory.map((entry) => (
                    <div
                      key={entry.id}
                      className={`px-2.5 py-1.5 rounded-md border text-xs flex items-center justify-between gap-2 ${
                        entry.matched
                          ? 'border-[#16A34A]/30 bg-[#16A34A]/5 text-[var(--pos-text)]'
                          : 'border-[#D97706]/30 bg-[#D97706]/5 text-[var(--pos-text)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {entry.matched ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                        ) : (
                          <ScanBarcode className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                        )}
                        <span className="font-medium truncate">{entry.label}</span>
                      </div>
                      <span className="text-[11px] font-mono-num text-[var(--pos-text-muted)] shrink-0">
                        {entry.detail || entry.code}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!searchQuery.trim()) return;
                handleResolvedScan(searchQuery);
              }}
              className="pt-2 border-t border-[var(--pos-border)] flex items-end gap-2"
            >
              <Input
                label="Manual / USB Scanner Input"
                placeholder="Scan or enter barcode (e.g. 480100200103), SKU, or Loyalty QR..."
                autoFocus
                className="font-mono-num"
                value={searchQuery}
                onChange={(e) => onChangeSearchQuery(e.target.value)}
              />
              <Button type="submit" variant="outline" className="shrink-0">
                <QrCode className="w-3.5 h-3.5" />
                Apply
              </Button>
            </form>
          </Html5BarcodeScanner>
        </div>
      </Modal>
    </>
  );
};
