import React, { useCallback, useState } from 'react';
import { Award, CheckCircle2, QrCode, UserCheck } from 'lucide-react';
import { matchCustomerFromQrScan } from '../../shared/loyaltyCardQr.ts';
import type { Customer } from '../../shared/types.ts';
import { Html5BarcodeScanner, playBarcodeBeep } from '../inventory/Html5BarcodeScanner.tsx';
import { Modal } from '../ui/Overlays.tsx';
import { Button, Card, Input, StatusIndicator } from '../ui/Primitives.tsx';

export interface LoyaltyQrScannerModalProps {
  open: boolean;
  onClose: () => void;
  customers: Customer[];
  onCustomerMatched: (customer: Customer) => void;
  onNotify?: (message: string, tone?: 'success' | 'error' | 'info') => void;
  actionLabel?: string;
}

export const LoyaltyQrScannerModal: React.FC<LoyaltyQrScannerModalProps> = ({
  open,
  onClose,
  customers,
  onCustomerMatched,
  onNotify,
  actionLabel = 'Open Loyalty Profile',
}) => {
  const [manualInput, setManualInput] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [lastScanned, setLastScanned] = useState<string>('');
  const [matchedCustomer, setMatchedCustomer] = useState<Customer | null>(null);
  const [noMatchCode, setNoMatchCode] = useState<string | null>(null);

  const handleScanCode = useCallback(
    (rawCode: string, source: 'camera' | 'file' | 'manual') => {
      const trimmed = rawCode.trim();
      if (!trimmed) return;

      setLastScanned(trimmed);
      setManualInput(trimmed);
      const result = matchCustomerFromQrScan(trimmed, customers);

      if (soundEnabled) {
        playBarcodeBeep(Boolean(result.customer));
      }

      if (result.customer) {
        setMatchedCustomer(result.customer);
        setNoMatchCode(null);
        onNotify?.(
          `Matched loyalty member ${result.customer.name} (${result.customer.loyaltyPoints} pts).`,
          'success',
        );
        if (source !== 'manual') {
          onCustomerMatched(result.customer);
          onClose();
        }
      } else {
        setMatchedCustomer(null);
        setNoMatchCode(result.parsed.customerId || result.parsed.memberCode || trimmed);
        onNotify?.('No customer matched that QR code or member ID.', 'info');
      }
    },
    [customers, soundEnabled, onNotify, onCustomerMatched, onClose],
  );

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handleScanCode(manualInput, 'manual');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Scan Loyalty Card QR Code"
      subtitle="Point your camera at a customer's printed Loyalty Card QR, upload an image, or enter their member code"
      maxWidth="md"
      footer={
        <div className="w-full flex items-center justify-between gap-2">
          <span className="text-xs text-[var(--pos-text-muted)]">
            {lastScanned ? 'Last scan captured' : 'Ready to scan QR code'}
          </span>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Card className="space-y-3">
          <Html5BarcodeScanner
            active={open}
            compact
            title="Loyalty QR Camera Scanner"
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((prev) => !prev)}
            onScan={(decodedText, source) => handleScanCode(decodedText, source)}
            onError={(msg) => onNotify?.(msg, 'error')}
          >
            <div className="pt-2 border-t border-[var(--pos-border)]">
              <form onSubmit={handleManualSubmit} className="flex items-end gap-2">
                <Input
                  label="Manual / QR Payload / Member Code"
                  placeholder="Paste QR JSON, MEM-..., phone, or customer ID..."
                  className="font-mono-num"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                />
                <Button type="submit" variant="outline" className="shrink-0">
                  <QrCode className="w-3.5 h-3.5" />
                  Lookup
                </Button>
              </form>
            </div>
          </Html5BarcodeScanner>
        </Card>

        {matchedCustomer && (
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-lg bg-[#16A34A]/10 text-[#16A34A] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--pos-text)] truncate">
                  {matchedCustomer.name}
                </div>
                <div className="text-xs text-[var(--pos-text-muted)] font-mono-num flex items-center gap-2">
                  <span>{matchedCustomer.group.toUpperCase()}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[var(--pos-primary)] font-semibold">
                    <Award className="w-3 h-3" />
                    {matchedCustomer.loyaltyPoints} pts
                  </span>
                </div>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onCustomerMatched(matchedCustomer);
                onClose();
              }}
            >
              <UserCheck className="w-3.5 h-3.5" />
              {actionLabel}
            </Button>
          </Card>
        )}

        {noMatchCode && !matchedCustomer && (
          <div className="p-3 rounded-lg border border-[var(--pos-border)] flex items-center justify-between gap-2 text-xs">
            <div>
              <StatusIndicator tone="warning" label="Member Not Found" />
              <div className="text-[var(--pos-text-muted)] mt-1">
                No customer matched <span className="font-mono-num">{noMatchCode}</span>.
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
