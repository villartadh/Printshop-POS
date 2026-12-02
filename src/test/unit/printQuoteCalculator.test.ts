import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import {
  calculateDynamicPrintQuote,
  PAPER_TYPE_PRESETS,
  resolveVolumeDiscountPercent,
} from '../../shared/printQuoteCalculator.ts';

describe('printQuoteCalculator utility', () => {
  const taxCurr = DEFAULT_SETTINGS.taxAndCurrency;

  it('resolves tiered bulk volume discounts accurately', () => {
    expect(resolveVolumeDiscountPercent(1)).toBe(0);
    expect(resolveVolumeDiscountPercent(24)).toBe(0);
    expect(resolveVolumeDiscountPercent(25)).toBe(10);
    expect(resolveVolumeDiscountPercent(99)).toBe(10);
    expect(resolveVolumeDiscountPercent(100)).toBe(18);
    expect(resolveVolumeDiscountPercent(250)).toBe(25);
  });

  it('calculates square-foot area pricing for feet and inches consistently', () => {
    const quoteFt = calculateDynamicPrintQuote(
      {
        width: 3,
        height: 2,
        dimensionUnit: 'ft',
        paperTypeId: 'tarpaulin_13oz',
        quantity: 2,
      },
      taxCurr,
    );

    expect(quoteFt.areaSqFt).toBe(6);
    expect(quoteFt.totalAreaSqFt).toBe(12);
    expect(quoteFt.baseUnitPrice).toBe(150); // 6 sq ft * 25/sq ft
    expect(quoteFt.finalTotal).toBe(300);

    const quoteIn = calculateDynamicPrintQuote(
      {
        width: 36,
        height: 24,
        dimensionUnit: 'in',
        paperTypeId: 'tarpaulin_13oz',
        quantity: 2,
      },
      taxCurr,
    );

    expect(quoteIn.areaSqFt).toBe(6);
    expect(quoteIn.finalTotal).toBe(300);
  });

  it('applies double-sided coverage only on supported paper types', () => {
    const cardstock = calculateDynamicPrintQuote(
      {
        width: 1,
        height: 1,
        dimensionUnit: 'ft',
        paperTypeId: 'cardstock_250gsm',
        quantity: 1,
        doubleSided: true,
      },
      taxCurr,
    );
    expect(cardstock.sidesMultiplier).toBe(1.75);
    expect(cardstock.finalTotal).toBe(38.5); // 22 * 1.75

    const photoGloss = calculateDynamicPrintQuote(
      {
        width: 1,
        height: 1,
        dimensionUnit: 'ft',
        paperTypeId: 'glossy_photo_260gsm',
        quantity: 1,
        doubleSided: true,
      },
      taxCurr,
    );
    expect(photoGloss.sidesMultiplier).toBe(1);
    expect(photoGloss.finalTotal).toBe(28);
  });

  it('combines finishing, bulk discount, 25% rush surcharge, and design fee', () => {
    const quote = calculateDynamicPrintQuote(
      {
        width: 2,
        height: 2,
        dimensionUnit: 'ft',
        paperTypeId: 'matte_120gsm',
        quantity: 25,
        finishing: 'matte_lamination',
        isRush: true,
        designFee: 150,
      },
      taxCurr,
    );

    // 4 sq ft * (12 + 8 finishing) = 80/unit * 25 = 2000
    expect(quote.baseUnitPrice).toBe(80);
    expect(quote.subtotalBeforeDiscount).toBe(2000);
    expect(quote.bulkDiscountPercent).toBe(10);
    expect(quote.volumeDiscountSavings).toBe(200);
    // discounted = 1800, rush = 25% = 450, designFee = 150 -> 2400
    expect(quote.rushSurcharge).toBe(450);
    expect(quote.designFee).toBe(150);
    expect(quote.finalTotal).toBe(2400);
    expect(quote.summaryLabel).toContain('2×2 ft');
    expect(quote.summaryLabel).toContain('120gsm Matte Coated');
    expect(quote.summaryLabel).toContain('Matte Lamination');
    expect(quote.summaryLabel).toContain('Rush');
    expect(quote.summaryLabel).toContain('Qty 25');
  });

  it('converts cm and m dimensions accurately', () => {
    const metric = calculateDynamicPrintQuote(
      {
        width: 1,
        height: 1,
        dimensionUnit: 'm',
        paperTypeId: PAPER_TYPE_PRESETS[0].id,
        quantity: 1,
      },
      taxCurr,
    );
    expect(metric.areaSqM).toBe(1);
    expect(metric.areaSqFt).toBeCloseTo(10.7639, 3);
  });
});
