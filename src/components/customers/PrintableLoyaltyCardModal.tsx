import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Copy, Download, Printer, QrCode } from 'lucide-react';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import {
  buildLoyaltyMemberCode,
  encodeLoyaltyCardQrPayload,
} from '../../shared/loyaltyCardQr.ts';
import {
  LOYALTY_AMOUNT_PER_POINT,
  LOYALTY_REDEEM_VALUE_PER_POINT,
  formatCurrency,
} from '../../shared/pricingEngine.ts';
import type { BrandingConfig, Customer, TaxAndCurrencyConfig } from '../../shared/types.ts';
import { escapeHtml } from '../../shared/escapeHtml.ts';
import { Button, Select } from '../ui/Primitives.tsx';
import { Modal } from '../ui/Overlays.tsx';
import { QrCodeSvg } from '../ui/QrCodeSvg.tsx';

type CardThemePreset = 'clean' | 'teal' | 'slate';

export interface PrintableLoyaltyCardModalProps {
  open: boolean;
  onClose: () => void;
  customer: Customer | null;
  customers?: Customer[];
  onSelectCustomer?: (customer: Customer) => void;
  branding?: BrandingConfig;
  taxCurrency?: TaxAndCurrencyConfig;
  onNotify?: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const CARD_THEME_STYLES: Record<
  CardThemePreset,
  {
    label: string;
    cardClass: string;
    mutedClass: string;
    dividerClass: string;
    accentTextClass: string;
    qrFrameClass: string;
  }
> = {
  clean: {
    label: 'Print-Saver White',
    cardClass: 'bg-white text-slate-900 border border-slate-300',
    mutedClass: 'text-slate-600',
    dividerClass: 'border-slate-200',
    accentTextClass: 'text-[#0F766E]',
    qrFrameClass: 'bg-white border border-slate-200',
  },
  teal: {
    label: 'Brand Teal',
    cardClass: 'bg-[#0B3445] text-white border border-[#0D9488]',
    mutedClass: 'text-slate-300',
    dividerClass: 'border-white/15',
    accentTextClass: 'text-[#5EEAD4]',
    qrFrameClass: 'bg-white border border-white/20',
  },
  slate: {
    label: 'Executive Dark',
    cardClass: 'bg-slate-900 text-slate-100 border border-slate-700',
    mutedClass: 'text-slate-400',
    dividerClass: 'border-slate-700',
    accentTextClass: 'text-amber-300',
    qrFrameClass: 'bg-white border border-slate-700',
  },
};

export const PrintableLoyaltyCardModal: React.FC<PrintableLoyaltyCardModalProps> = ({
  open,
  onClose,
  customer,
  customers = [],
  onSelectCustomer,
  branding = DEFAULT_SETTINGS.branding,
  taxCurrency = DEFAULT_SETTINGS.taxAndCurrency,
  onNotify,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string>(customer?.id ?? customers[0]?.id ?? '');
  const [cardTheme, setCardTheme] = useState<CardThemePreset>('clean');
  const [copies, setCopies] = useState<1 | 2 | 4 | 8>(1);
  const [showContactInfo, setShowContactInfo] = useState(true);
  const [showPointsBalance, setShowPointsBalance] = useState(true);
  const [includeBackSide, setIncludeBackSide] = useState(true);

  useEffect(() => {
    if (!open) return;
    if (customer?.id) {
      setSelectedId(customer.id);
    } else if (customers.length > 0 && !customers.some((c) => c.id === selectedId)) {
      setSelectedId(customers[0].id);
    }
  }, [open, customer?.id, customers, selectedId]);

  const activeCustomer = useMemo(() => {
    if (customer && (!selectedId || customer.id === selectedId)) {
      return customer;
    }
    return customers.find((c) => c.id === selectedId) ?? customer ?? null;
  }, [customer, customers, selectedId]);

  const memberCode = activeCustomer ? buildLoyaltyMemberCode(activeCustomer) : '';
  const qrPayload = useMemo(
    () =>
      activeCustomer
        ? encodeLoyaltyCardQrPayload(activeCustomer, branding.storeId)
        : '',
    [activeCustomer, branding.storeId],
  );

  const theme = CARD_THEME_STYLES[cardTheme];
  const cardIndices = useMemo(
    () => Array.from({ length: copies }, (_, idx) => idx),
    [copies],
  );

  const handlePrint = () => {
    if (!activeCustomer) return;
    if (typeof window.print !== 'function') {
      onNotify?.('Browser printing is unavailable in this environment.', 'error');
      return;
    }
    window.print();
  };

  const handleCopyPayload = async () => {
    if (!qrPayload) return;
    try {
      await navigator.clipboard.writeText(qrPayload);
      onNotify?.(`Copied loyalty QR payload for ${activeCustomer?.name}.`, 'success');
    } catch {
      onNotify?.('Unable to copy QR payload automatically.', 'error');
    }
  };

  const handleExportHtml = () => {
    if (!sheetRef.current || !activeCustomer) return;
    const cardsHtml = Array.from(
      sheetRef.current.querySelectorAll('[data-loyalty-card-item="true"]'),
    )
      .map((node) => node.outerHTML)
      .join('\n');

    const bgHex =
      cardTheme === 'teal' ? '#0B3445' : cardTheme === 'slate' ? '#0F172A' : '#FFFFFF';
    const fgHex = cardTheme === 'clean' ? '#0F172A' : '#F8FAFC';
    const mutedHex =
      cardTheme === 'teal' ? '#CBD5E1' : cardTheme === 'slate' ? '#94A3B8' : '#475569';
    const accentHex =
      cardTheme === 'teal' ? '#5EEAD4' : cardTheme === 'slate' ? '#FCD34D' : '#0F766E';
    const borderHex =
      cardTheme === 'teal' ? '#0D9488' : cardTheme === 'slate' ? '#334155' : '#CBD5E1';

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline';" />
  <title>Loyalty Card — ${escapeHtml(activeCustomer.name)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 12mm;
      background: #ffffff;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .sheet {
      display: grid;
      grid-template-columns: repeat(auto-fit, 85.6mm);
      gap: 8mm;
      justify-content: start;
    }
    .loyalty-card {
      width: 85.6mm;
      min-height: 54mm;
      border-radius: 3mm;
      padding: 4mm;
      background: ${bgHex};
      color: ${fgHex};
      border: 1px solid ${borderHex};
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      break-inside: avoid;
      page-break-inside: avoid;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .loyalty-card-back {
      background: #ffffff;
      color: #0f172a;
      border: 1px dashed #94a3b8;
    }
    .card-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .card-muted { color: ${mutedHex}; font-size: 9px; }
    .card-accent { color: ${accentHex}; }
    .qr-box { background: #ffffff; padding: 3px; border-radius: 4px; flex-shrink: 0; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    @media print { body { margin: 8mm; } }
  </style>
</head>
<body>
  <div class="sheet">
    ${cardsHtml}
  </div>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `loyalty-card-${memberCode.toLowerCase()}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Printable Loyalty Card"
      subtitle="Generate a scannable QR loyalty membership card for POS checkout and customer lookup"
      maxWidth="xl"
      footer={
        <div className="print-hidden w-full flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!activeCustomer}
              onClick={() => void handleCopyPayload()}
            >
              <Copy className="w-3.5 h-3.5" />
              Copy QR Payload
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!activeCustomer}
              onClick={handleExportHtml}
            >
              <Download className="w-3.5 h-3.5" />
              Export Card HTML
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button type="button" size="sm" disabled={!activeCustomer} onClick={handlePrint}>
              <Printer className="w-3.5 h-3.5" />
              Print Card{copies > 1 ? `s (${copies})` : ''}
            </Button>
          </div>
        </div>
      }
    >
      {!activeCustomer ? (
        <div className="py-10 text-center text-sm text-[var(--pos-text-muted)]">
          Select or create a customer first to generate a printable loyalty card.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Configuration Controls */}
          <div className="print-hidden space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {customers.length > 0 && (
                <Select
                  label="Customer Member"
                  value={activeCustomer.id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedId(nextId);
                    const found = customers.find((c) => c.id === nextId);
                    if (found) onSelectCustomer?.(found);
                  }}
                  options={customers.map((c) => ({
                    value: c.id,
                    label: `${c.name} (${Math.max(0, Math.floor(c.loyaltyPoints))} pts)`,
                  }))}
                />
              )}
              <Select
                label="Card Finish"
                value={cardTheme}
                onChange={(e) => setCardTheme(e.target.value as CardThemePreset)}
                options={Object.entries(CARD_THEME_STYLES).map(([id, cfg]) => ({
                  value: id,
                  label: cfg.label,
                }))}
              />
              <Select
                label="Cards Per Print Sheet"
                value={String(copies)}
                onChange={(e) => setCopies(Number(e.target.value) as 1 | 2 | 4 | 8)}
                options={[
                  { value: '1', label: '1 Card (Single Wallet Card)' },
                  { value: '2', label: '2 Cards (2-up Sheet)' },
                  { value: '4', label: '4 Cards (4-up Sheet)' },
                  { value: '8', label: '8 Cards (Full A4 Batch)' },
                ]}
              />
            </div>

            <div
              style={{ borderRadius: 'var(--pos-radius)' }}
              className="px-3.5 py-2.5 border border-[var(--pos-border)] bg-[var(--pos-bg)] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--pos-text)]"
            >
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPointsBalance}
                  onChange={(e) => setShowPointsBalance(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[var(--pos-primary)] cursor-pointer"
                />
                <span>Show Current Points Balance</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showContactInfo}
                  onChange={(e) => setShowContactInfo(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[var(--pos-primary)] cursor-pointer"
                />
                <span>Show Contact Details</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeBackSide}
                  onChange={(e) => setIncludeBackSide(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[var(--pos-primary)] cursor-pointer"
                />
                <span>Include Card Back (Terms &amp; Scan Guide)</span>
              </label>
            </div>
          </div>

          {/* Printable Preview Stage */}
          <div className="space-y-2">
            <div className="print-hidden flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--pos-text-muted)]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--pos-text)]">
                <QrCode className="w-3.5 h-3.5 text-[var(--pos-primary)]" />
                CR80 Standard Wallet Size (85.6 × 54 mm)
              </span>
              <span className="font-mono-num">Member Code: {memberCode}</span>
            </div>

            <div
              style={{ borderRadius: 'var(--pos-radius)' }}
              className="p-4 border border-[var(--pos-border)] bg-slate-100 dark:bg-slate-900/70 overflow-x-auto"
            >
              <div
                id="printable-document"
                ref={sheetRef}
                className="mx-auto bg-white text-slate-900 p-4 rounded-lg shadow-sm w-fit min-w-[340px]"
              >
                <div
                  className={`sheet grid gap-4 ${
                    copies > 1 || includeBackSide
                      ? 'grid-cols-1 md:grid-cols-2 print:grid-cols-2'
                      : 'grid-cols-1'
                  }`}
                >
                  {cardIndices.map((idx) => (
                    <React.Fragment key={idx}>
                      {/* Card Front */}
                      <div
                        data-loyalty-card-item="true"
                        data-testid={idx === 0 ? 'loyalty-card-front' : undefined}
                        className={`loyalty-card break-inside-avoid w-[340px] min-h-[214px] rounded-xl p-4 flex flex-col justify-between shadow-xs ${theme.cardClass}`}
                      >
                        <div className="card-row flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className={`text-[10px] font-semibold uppercase tracking-wider ${theme.accentTextClass}`}>
                              Loyalty Member Card
                            </div>
                            <div className="text-sm font-bold leading-tight truncate mt-0.5">
                              {branding.businessName}
                            </div>
                            {branding.tagline && (
                              <div className={`card-muted text-[10px] truncate ${theme.mutedClass}`}>
                                {branding.tagline}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1 text-[10px] font-mono-num font-semibold uppercase shrink-0">
                            <Award className={`w-3.5 h-3.5 ${theme.accentTextClass}`} />
                            <span>{activeCustomer.group}</span>
                          </div>
                        </div>

                        <div className="card-row flex items-center justify-between gap-3 my-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div>
                              <div className={`card-muted text-[9px] uppercase tracking-wider ${theme.mutedClass}`}>
                                Cardholder
                              </div>
                              <div className="text-base font-bold leading-snug truncate">
                                {activeCustomer.name}
                              </div>
                            </div>
                            <div className="font-mono-num text-[11px] font-semibold tracking-wider">
                              {memberCode}
                            </div>
                            {showContactInfo && (activeCustomer.phone || activeCustomer.email) && (
                              <div className={`card-muted text-[10px] truncate ${theme.mutedClass}`}>
                                {activeCustomer.phone || activeCustomer.email}
                              </div>
                            )}
                            {showPointsBalance && (
                              <div className={`text-xs font-mono-num font-semibold ${theme.accentTextClass}`}>
                                {Math.max(0, Math.floor(activeCustomer.loyaltyPoints)).toLocaleString()} pts
                                {activeCustomer.discountPercent > 0
                                  ? ` · ${activeCustomer.discountPercent}% Group Off`
                                  : ''}
                              </div>
                            )}
                          </div>

                          <div className={`qr-box p-1.5 rounded-lg shrink-0 ${theme.qrFrameClass}`}>
                            <QrCodeSvg
                              value={qrPayload}
                              size={88}
                              margin={2}
                              ariaLabel={`Loyalty QR code for ${activeCustomer.name}`}
                            />
                          </div>
                        </div>

                        <div
                          className={`pt-2 border-t flex items-center justify-between gap-2 text-[9.5px] font-mono-num ${theme.dividerClass} ${theme.mutedClass}`}
                        >
                          <span>
                            Earn 1 pt / {formatCurrency(LOYALTY_AMOUNT_PER_POINT, taxCurrency)}
                          </span>
                          <span>
                            1 pt = {formatCurrency(LOYALTY_REDEEM_VALUE_PER_POINT, taxCurrency)}
                          </span>
                        </div>
                      </div>

                      {/* Optional Card Back */}
                      {includeBackSide && (
                        <div
                          data-loyalty-card-item="true"
                          data-testid={idx === 0 ? 'loyalty-card-back' : undefined}
                          className="loyalty-card loyalty-card-back break-inside-avoid w-[340px] min-h-[214px] rounded-xl p-4 bg-white text-slate-900 border border-dashed border-slate-400 flex flex-col justify-between"
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                              <span>Member Benefits &amp; Scan Instructions</span>
                              <span className="font-mono-num">{memberCode}</span>
                            </div>
                            <div className="h-6 w-full rounded bg-slate-900 text-white text-[10px] font-mono-num px-2.5 flex items-center justify-between">
                              <span>SCAN QR AT POS CHECKOUT</span>
                              <span>{branding.storeId}</span>
                            </div>
                          </div>

                          <div className="text-[10.5px] text-slate-700 leading-relaxed space-y-1 my-2">
                            <p>
                              • Present this QR card at the counter before payment to link your
                              profile and earn{' '}
                              <strong className="font-mono-num">
                                1 pt per {formatCurrency(LOYALTY_AMOUNT_PER_POINT, taxCurrency)}
                              </strong>{' '}
                              spent.
                            </p>
                            <p>
                              • Redeem points anytime at checkout ({' '}
                              <strong className="font-mono-num">
                                1 pt = {formatCurrency(LOYALTY_REDEEM_VALUE_PER_POINT, taxCurrency)}
                              </strong>{' '}
                              discount).
                            </p>
                          </div>

                          <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[9.5px] text-slate-500">
                            <span className="truncate">{branding.address}</span>
                            <span className="font-mono-num shrink-0 ml-2">{branding.phone}</span>
                          </div>
                        </div>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
