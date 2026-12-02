import React, { useMemo, useState } from 'react';
import { Calculator, Copy, Plus, RotateCcw, X } from 'lucide-react';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import {
  calculateDynamicPrintQuote,
  DIMENSION_QUICK_PRESETS,
  PAPER_TYPE_PRESETS,
  PRINT_FINISHING_OPTIONS,
  type PrintFinishingOption,
  type PrintQuoteResult,
} from '../../shared/printQuoteCalculator.ts';
import type { ServiceConfigSelection, TaxAndCurrencyConfig } from '../../shared/types.ts';
import { Button, Input, QuantityStepper, Select } from '../ui/Primitives.tsx';

export interface PrintPricingCalculatorProps {
  taxCurrency?: TaxAndCurrencyConfig;
  onAddToOrder?: (quote: PrintQuoteResult) => void;
  onClose?: () => void;
  onNotify?: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

const QUICK_QUANTITIES = [1, 10, 25, 100, 250];

export const PrintPricingCalculator: React.FC<PrintPricingCalculatorProps> = ({
  taxCurrency = DEFAULT_SETTINGS.taxAndCurrency,
  onAddToOrder,
  onClose,
  onNotify,
}) => {
  const [width, setWidth] = useState<number>(3);
  const [height, setHeight] = useState<number>(2);
  const [dimensionUnit, setDimensionUnit] =
    useState<ServiceConfigSelection['dimensionUnit']>('ft');
  const [paperTypeId, setPaperTypeId] = useState<string>('tarpaulin_13oz');
  const [quantity, setQuantity] = useState<number>(1);
  const [doubleSided, setDoubleSided] = useState<boolean>(false);
  const [finishing, setFinishing] = useState<PrintFinishingOption>('none');
  const [isRush, setIsRush] = useState<boolean>(false);
  const [designFee, setDesignFee] = useState<number>(0);

  const selectedPaper = useMemo(
    () => PAPER_TYPE_PRESETS.find((p) => p.id === paperTypeId) || PAPER_TYPE_PRESETS[0],
    [paperTypeId],
  );

  const quote = useMemo(
    () =>
      calculateDynamicPrintQuote(
        {
          width,
          height,
          dimensionUnit,
          paperTypeId,
          quantity,
          doubleSided,
          finishing,
          isRush,
          designFee,
        },
        taxCurrency,
      ),
    [
      width,
      height,
      dimensionUnit,
      paperTypeId,
      quantity,
      doubleSided,
      finishing,
      isRush,
      designFee,
      taxCurrency,
    ],
  );

  const handleReset = () => {
    setWidth(3);
    setHeight(2);
    setDimensionUnit('ft');
    setPaperTypeId('tarpaulin_13oz');
    setQuantity(1);
    setDoubleSided(false);
    setFinishing('none');
    setIsRush(false);
    setDesignFee(0);
  };

  const handleCopySummary = async () => {
    const summaryText = `${quote.summaryLabel} — ${formatCurrency(quote.finalTotal, taxCurrency)} (${formatCurrency(quote.discountedUnitPrice, taxCurrency)}/pc)`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summaryText);
        onNotify?.('Quote summary copied to clipboard.', 'success');
      }
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  return (
    <section
      aria-label="Dynamic Print Pricing Calculator"
      data-testid="print-pricing-calculator"
      style={{ borderRadius: 'var(--pos-radius)' }}
      className="bg-[var(--pos-surface)] border border-[var(--pos-border)] p-4 sm:p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--pos-border)] pb-3.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-[var(--pos-primary)]/10 text-[var(--pos-primary)] flex items-center justify-center shrink-0">
            <Calculator className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[var(--pos-text)]">
              Print Pricing Calculator
            </h2>
            <p className="text-xs text-[var(--pos-text-muted)]">
              Standalone quote estimator by dimensions, paper media, and quantity
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button type="button" variant="outline" size="sm" onClick={handleReset}>
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </Button>
          {onClose && (
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              <X className="w-3.5 h-3.5" />
              Back to Catalog
            </Button>
          )}
        </div>
      </div>

      {/* Main 2-Column Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Inputs */}
        <div className="xl:col-span-7 space-y-4">
          {/* Quick Size Presets */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[var(--pos-text-muted)]">
              Quick Size Presets
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {DIMENSION_QUICK_PRESETS.map((preset) => {
                const isSelected =
                  Math.abs(width - preset.width) < 0.02 &&
                  Math.abs(height - preset.height) < 0.02 &&
                  dimensionUnit === preset.unit;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setWidth(preset.width);
                      setHeight(preset.height);
                      setDimensionUnit(preset.unit);
                      if (preset.recommendedPaperTypeId) {
                        setPaperTypeId(preset.recommendedPaperTypeId);
                      }
                    }}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'border-[var(--pos-primary)] bg-[var(--pos-primary)]/10 text-[var(--pos-primary)]'
                        : 'border-[var(--pos-border)] bg-[var(--pos-bg)]/50 text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dimensions */}
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2.5">
              <Input
                label="Width"
                aria-label="Calculator width"
                type="number"
                step="0.1"
                min="0.1"
                value={width}
                onChange={(e) => setWidth(Math.max(0.1, Number(e.target.value) || 0.1))}
              />
              <Input
                label="Height"
                aria-label="Calculator height"
                type="number"
                step="0.1"
                min="0.1"
                value={height}
                onChange={(e) => setHeight(Math.max(0.1, Number(e.target.value) || 0.1))}
              />
              <Select
                label="Unit"
                aria-label="Calculator unit"
                value={dimensionUnit}
                onChange={(e) =>
                  setDimensionUnit(e.target.value as ServiceConfigSelection['dimensionUnit'])
                }
                options={[
                  { value: 'ft', label: 'Feet (ft)' },
                  { value: 'in', label: 'Inches (in)' },
                  { value: 'cm', label: 'Centimeters (cm)' },
                  { value: 'm', label: 'Meters (m)' },
                ]}
              />
            </div>
            <div className="text-[11px] font-mono-num text-[var(--pos-text-muted)]">
              Print footprint: {quote.areaSqFt.toFixed(2)} sq ft · {quote.areaSqIn.toFixed(0)} sq
              in · {quote.areaSqM.toFixed(3)} m²
            </div>
          </div>

          {/* Paper Type */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="calc-paper-type-select"
                className="text-xs font-medium text-[var(--pos-text-muted)]"
              >
                Paper / Print Media Type
              </label>
              <span className="text-[11px] font-mono-num text-[var(--pos-text-muted)]">
                {formatCurrency(selectedPaper.ratePerSqFt, taxCurrency)} / sq ft
              </span>
            </div>

            <Select
              id="calc-paper-type-select"
              aria-label="Paper type"
              value={paperTypeId}
              onChange={(e) => {
                const nextId = e.target.value;
                setPaperTypeId(nextId);
                const nextPaper = PAPER_TYPE_PRESETS.find((p) => p.id === nextId);
                if (nextPaper && !nextPaper.supportsDoubleSided) {
                  setDoubleSided(false);
                }
              }}
              options={PAPER_TYPE_PRESETS.map((paper) => ({
                value: paper.id,
                label: `${paper.name} (${formatCurrency(paper.ratePerSqFt, taxCurrency)}/sq ft)`,
              }))}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PAPER_TYPE_PRESETS.map((paper) => {
                const active = paper.id === paperTypeId;
                return (
                  <button
                    key={paper.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setPaperTypeId(paper.id);
                      if (!paper.supportsDoubleSided) {
                        setDoubleSided(false);
                      }
                    }}
                    style={{ borderRadius: 'var(--pos-radius)' }}
                    className={`p-2.5 text-left border transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--pos-primary)] bg-[var(--pos-primary)]/10'
                        : 'border-[var(--pos-border)] bg-[var(--pos-bg)]/40 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--pos-text)] truncate">
                        {paper.name}
                      </span>
                      <span className="text-[11px] font-mono-num font-semibold text-[var(--pos-primary)] shrink-0">
                        {formatCurrency(paper.ratePerSqFt, taxCurrency)}/ft²
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 truncate">
                      {paper.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quantity & Finishing */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="calc-quantity-input"
                  className="text-xs font-medium text-[var(--pos-text-muted)]"
                >
                  Quantity
                </label>
                <span className="text-[11px] font-mono-num text-[var(--pos-primary)] font-medium">
                  {quote.bulkDiscountPercent > 0
                    ? `${quote.bulkDiscountPercent}% volume discount`
                    : 'Standard tier (25+ for bulk off)'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  id="calc-quantity-input"
                  aria-label="Calculator quantity"
                  type="number"
                  min="1"
                  step="1"
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Math.round(Number(e.target.value) || 1)))}
                />
                <QuantityStepper
                  value={quantity}
                  onChange={(next) => setQuantity(Math.max(1, next))}
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_QUANTITIES.map((qtyPreset) => (
                  <button
                    key={qtyPreset}
                    type="button"
                    onClick={() => setQuantity(qtyPreset)}
                    className={`px-2 py-1 text-[11px] font-mono-num font-medium rounded-md border cursor-pointer whitespace-nowrap shrink-0 ${
                      quantity === qtyPreset
                        ? 'border-[var(--pos-primary)] bg-[var(--pos-primary)]/10 text-[var(--pos-primary)]'
                        : 'border-[var(--pos-border)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                    }`}
                  >
                    ×{qtyPreset}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <Select
                label="Finishing"
                aria-label="Calculator finishing"
                value={finishing}
                onChange={(e) => setFinishing(e.target.value as PrintFinishingOption)}
                options={PRINT_FINISHING_OPTIONS.map((opt) => ({
                  value: opt.id,
                  label:
                    opt.ratePerSqFt > 0
                      ? `${opt.label} (+${formatCurrency(opt.ratePerSqFt, taxCurrency)}/ft²)`
                      : opt.label,
                }))}
              />

              <Input
                label={`Design / Setup Fee (${taxCurrency.currencySymbol})`}
                aria-label="Calculator design fee"
                type="number"
                min="0"
                step="10"
                value={designFee}
                onChange={(e) => setDesignFee(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          </div>

          {/* Sides & Rush Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label
              className={`flex items-center justify-between gap-3 p-3 rounded-lg border border-[var(--pos-border)] ${
                selectedPaper.supportsDoubleSided
                  ? 'cursor-pointer'
                  : 'opacity-50 cursor-not-allowed'
              }`}
            >
              <div>
                <div className="text-xs font-semibold text-[var(--pos-text)]">
                  Double-Sided Print
                </div>
                <div className="text-[11px] text-[var(--pos-text-muted)]">
                  {selectedPaper.supportsDoubleSided
                    ? 'Applies 1.75× back-side print coverage'
                    : 'Not supported on this media'}
                </div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(doubleSided && selectedPaper.supportsDoubleSided)}
                disabled={!selectedPaper.supportsDoubleSided}
                onChange={(e) => setDoubleSided(e.target.checked)}
                className="h-4 w-4 accent-[var(--pos-primary)]"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[var(--pos-border)] cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[var(--pos-text)]">
                  Rush Production (+25%)
                </div>
                <div className="text-[11px] text-[var(--pos-text-muted)]">
                  Priority same-day counter turnaround
                </div>
              </div>
              <input
                type="checkbox"
                checked={isRush}
                onChange={(e) => setIsRush(e.target.checked)}
                className="h-4 w-4 accent-[var(--pos-primary)]"
              />
            </label>
          </div>
        </div>

        {/* Right: Live Quote Summary */}
        <div className="xl:col-span-5 p-4 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/50 space-y-4">
          <div className="border-b border-[var(--pos-border)] pb-3">
            <div className="text-xs font-medium text-[var(--pos-text-muted)]">
              Estimated Quote Total
            </div>
            <div
              data-testid="calculator-quote-total"
              className="text-2xl font-bold font-mono-num text-[var(--pos-primary)] mt-1"
            >
              {formatCurrency(quote.finalTotal, taxCurrency)}
            </div>
            <p className="text-xs text-[var(--pos-text-muted)] mt-1">{quote.summaryLabel}</p>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--pos-text-muted)]">Effective Unit Price</span>
              <span className="font-mono-num font-semibold text-[var(--pos-text)]">
                {formatCurrency(quote.discountedUnitPrice, taxCurrency)} / pc
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--pos-text-muted)]">Total Media Area</span>
              <span className="font-mono-num text-[var(--pos-text)]">
                {quote.totalAreaSqFt.toFixed(2)} sq ft
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--pos-text-muted)]">Print Subtotal</span>
              <span className="font-mono-num text-[var(--pos-text)]">
                {formatCurrency(quote.subtotalBeforeDiscount, taxCurrency)}
              </span>
            </div>
            {quote.volumeDiscountSavings > 0 && (
              <div className="flex items-center justify-between gap-2 text-[#16A34A]">
                <span>Volume Discount ({quote.bulkDiscountPercent}%)</span>
                <span className="font-mono-num font-semibold">
                  -{formatCurrency(quote.volumeDiscountSavings, taxCurrency)}
                </span>
              </div>
            )}
            {quote.rushSurcharge > 0 && (
              <div className="flex items-center justify-between gap-2 text-[#D97706]">
                <span>Rush Surcharge (25%)</span>
                <span className="font-mono-num font-medium">
                  +{formatCurrency(quote.rushSurcharge, taxCurrency)}
                </span>
              </div>
            )}
            {quote.designFee > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--pos-text-muted)]">Design / Setup Fee</span>
                <span className="font-mono-num text-[var(--pos-text)]">
                  +{formatCurrency(quote.designFee, taxCurrency)}
                </span>
              </div>
            )}
            <div className="pt-2 border-t border-[var(--pos-border)] flex items-center justify-between gap-2 text-[11px] text-[var(--pos-text-muted)]">
              <span>Est. Material Cost</span>
              <span className="font-mono-num">
                {formatCurrency(quote.estimatedCost, taxCurrency)}
                {quote.estimatedMarginPercent !== null
                  ? ` (${quote.estimatedMarginPercent}% margin)`
                  : ''}
              </span>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            {onAddToOrder && (
              <Button
                type="button"
                size="lg"
                className="w-full"
                onClick={() => onAddToOrder(quote)}
              >
                <Plus className="w-4 h-4" />
                Add Quote to Order
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => void handleCopySummary()}
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Quote Summary
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
};
