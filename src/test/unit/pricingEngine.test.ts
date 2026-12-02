import { describe, it, expect } from 'vitest';
import {
  calculateCartItemTotals,
  calculateOrderTotals,
  calculateServicePrice,
  convertToFeet,
  evaluateFormulaExpression,
  formatCurrency,
  getDefaultServiceSelection,
  roundAmount,
} from '../../shared/pricingEngine.ts';
import { DEFAULT_SETTINGS, DEMO_SERVICES } from '../../shared/defaults.ts';
import type { CartItem, PrintService, TaxAndCurrencyConfig } from '../../shared/types.ts';

const baseCurrency: TaxAndCurrencyConfig = {
  ...DEFAULT_SETTINGS.taxAndCurrency,
  currencyCode: 'PHP',
  currencySymbol: '₱',
  decimalPlaces: 2,
  taxEnabled: false,
  taxRatePercent: 12,
  taxInclusive: true,
  roundingMode: 'none',
};

describe('pricingEngine', () => {
  it('rounds amounts according to configured rounding modes', () => {
    expect(roundAmount(12.345, baseCurrency)).toBe(12.35);
    expect(roundAmount(12.37, { ...baseCurrency, roundingMode: 'nearest_0_25' })).toBe(12.25);
    expect(roundAmount(12.38, { ...baseCurrency, roundingMode: 'nearest_0_25' })).toBe(12.5);
    expect(roundAmount(12.49, { ...baseCurrency, roundingMode: 'nearest_1' })).toBe(12);
    expect(roundAmount(12.51, { ...baseCurrency, roundingMode: 'nearest_1' })).toBe(13);
  });

  it('formats currency safely including non-finite fallback', () => {
    expect(formatCurrency(1250.5, baseCurrency)).toBe('₱1,250.50');
    expect(formatCurrency(Number.NaN, baseCurrency)).toBe('₱0.00');
  });

  it('converts dimensions accurately to feet', () => {
    expect(convertToFeet(10, 'ft')).toBe(10);
    expect(convertToFeet(24, 'in')).toBe(2);
    expect(convertToFeet(30.48, 'cm')).toBeCloseTo(1, 4);
    expect(convertToFeet(1, 'm')).toBeCloseTo(3.28084, 4);
    expect(convertToFeet(-5, 'ft')).toBe(0);
  });

  it('evaluates safe arithmetic formulas and rejects unsafe identifiers', () => {
    expect(
      evaluateFormulaExpression('base * areaSqFt * qty + designFee', {
        base: 20,
        areaSqFt: 6,
        qty: 2,
        designFee: 50,
      }),
    ).toBe(290);

    expect(evaluateFormulaExpression('process.exit(1)', { base: 10 })).toBeNull();
    expect(evaluateFormulaExpression('window.location', { base: 10 })).toBeNull();
    expect(evaluateFormulaExpression('', { base: 10 })).toBeNull();
  });

  it('calculates per-page printing with bulk tiers, attributes, rush fee, and extra fees', () => {
    const bwService = DEMO_SERVICES.find((s) => s.id === 'srv-bw-print')!;
    const selection = getDefaultServiceSelection(bwService);
    selection.pages = 60;
    selection.copies = 1;
    selection.selectedAttributes = { paperSize: 'legal', sides: 'double' };
    selection.isRush = true;
    selection.designFee = 25;
    selection.laborFee = 15;

    // effectiveQty = 60 -> hits minQty 50 tier (unit base = 2.5)
    // attributesDelta = +1.0 (legal) - 0.5 (double) = +0.5 => unitPrice = 3.0
    // baseSubtotal = 3.0 * 60 = 180; rush 25% = 45; extraFees = 40; lineSubtotal = 265
    const result = calculateServicePrice(bwService, selection, baseCurrency);
    expect(result.effectiveQuantity).toBe(60);
    expect(result.unitPrice).toBe(3);
    expect(result.baseSubtotal).toBe(180);
    expect(result.rushAmount).toBe(45);
    expect(result.extraFees).toBe(40);
    expect(result.lineSubtotal).toBe(265);
    expect(result.displaySummary).toContain('60p × 1c');
    expect(result.displaySummary).toContain('Rush');
  });

  it('calculates per-sqft tarpaulin pricing with inch dimensions', () => {
    const tarpService = DEMO_SERVICES.find((s) => s.id === 'srv-tarpaulin')!;
    const selection = getDefaultServiceSelection(tarpService);
    selection.width = 48; // 4 ft
    selection.height = 36; // 3 ft
    selection.dimensionUnit = 'in';
    selection.quantity = 2; // 12 * 2 = 24 sq ft
    selection.designFee = 150;
    selection.selectedAttributes = { materialType: '15oz', finishing: 'pocket' }; // +8 +5 = +13

    // unitPrice = 25 + 13 = 38; baseSubtotal = 38 * 24 = 912; +150 design = 1062
    const result = calculateServicePrice(tarpService, selection, baseCurrency);
    expect(result.areaSqFt).toBe(12);
    expect(result.effectiveQuantity).toBe(24);
    expect(result.unitPrice).toBe(38);
    expect(result.lineSubtotal).toBe(1062);
  });

  it('calculates formula-based custom service pricing', () => {
    const formulaService: PrintService = {
      ...DEMO_SERVICES[0],
      id: 'srv-formula',
      pricingMethod: 'formula',
      basePrice: 15,
      allowCustomDimensions: true,
      allowRushFee: false,
      bulkTiers: [],
      attributeGroups: [],
      formulaExpression: '(base * areaSqFt * qty) + 50',
    };
    const result = calculateServicePrice(
      formulaService,
      {
        quantity: 2,
        pages: 1,
        copies: 1,
        width: 3,
        height: 2,
        dimensionUnit: 'ft',
        selectedAttributes: {},
        isRush: false,
        designFee: 0,
        laborFee: 0,
        notes: '',
      },
      baseCurrency,
    );
    // (15 * 6 * 2) + 50 = 230
    expect(result.baseSubtotal).toBe(230);
    expect(result.lineSubtotal).toBe(230);
  });

  it('calculates cart line discounts and order totals with inclusive vs exclusive tax', () => {
    const baseItem = {
      id: 'ci-1',
      serviceId: 'srv-bw-print',
      sku: 'PRT-BW-01',
      serviceName: 'B&W Print',
      pricingMethod: 'per_page' as const,
      unitLabel: 'page',
      unitPrice: 10,
      effectiveQuantity: 20,
      displaySummary: '20 pages',
      config: getDefaultServiceSelection(DEMO_SERVICES[0]),
      discountType: 'percent' as const,
      discountValue: 10,
      lineSubtotal: 200,
      costTotal: 50,
      requiresProductionJob: false,
      consumables: [],
    };

    const pctTotals = calculateCartItemTotals(baseItem, baseCurrency);
    expect(pctTotals.lineDiscount).toBe(20);
    expect(pctTotals.lineTotal).toBe(180);

    const fixedTotals = calculateCartItemTotals(
      { ...baseItem, discountType: 'fixed', discountValue: 500 },
      baseCurrency,
    );
    expect(fixedTotals.lineDiscount).toBe(200);
    expect(fixedTotals.lineTotal).toBe(0);

    const cartItems: CartItem[] = [{ ...baseItem, ...pctTotals }];

    // Exclusive 12% VAT after ₱30 order discount => taxableBase = 150, tax = 18, total = 168
    const exclusive = calculateOrderTotals(cartItems, 'fixed', 30, {
      ...baseCurrency,
      taxEnabled: true,
      taxRatePercent: 12,
      taxInclusive: false,
    });
    expect(exclusive.subtotal).toBe(200);
    expect(exclusive.itemDiscountsTotal).toBe(20);
    expect(exclusive.orderDiscountAmount).toBe(30);
    expect(exclusive.taxAmount).toBe(18);
    expect(exclusive.totalAmount).toBe(168);

    // Inclusive 12% VAT with 0 order discount => taxableBase = 180, tax = 180 - 180/1.12 = 19.29, total = 180
    const inclusive = calculateOrderTotals(cartItems, 'none', 0, {
      ...baseCurrency,
      taxEnabled: true,
      taxRatePercent: 12,
      taxInclusive: true,
    });
    expect(inclusive.taxAmount).toBe(19.29);
    expect(inclusive.totalAmount).toBe(180);
  });

  it('handles division by zero, malformed formulas, and non-finite/negative inputs gracefully', () => {
    expect(evaluateFormulaExpression('100 / 0', { base: 10 })).toBeNull();
    expect(evaluateFormulaExpression('(base + 5', { base: 10 })).toBeNull();
    expect(evaluateFormulaExpression('unknownVar + 5', { base: 10 })).toBeNull();
    expect(evaluateFormulaExpression('-10', { base: 10 })).toBeNull();
    expect(evaluateFormulaExpression('-(10) + 25', { base: 10 })).toBe(15);
    expect(evaluateFormulaExpression('base * (qty + 1) / 2', { base: 20, qty: 3 })).toBe(40);

    expect(roundAmount(Number.NaN, { ...baseCurrency, decimalPlaces: -3 })).toBe(0);
    expect(roundAmount(12.3456, { ...baseCurrency, decimalPlaces: 99 })).toBe(12.3456);

    const safeOrder = calculateOrderTotals(
      null as unknown as CartItem[],
      'percent',
      Number.POSITIVE_INFINITY,
      { ...baseCurrency, taxEnabled: true, taxRatePercent: Number.NaN },
    );
    expect(safeOrder).toMatchObject({
      subtotal: 0,
      itemDiscountsTotal: 0,
      orderDiscountAmount: 0,
      taxAmount: 0,
      totalAmount: 0,
      taxRegionId: null,
      taxRegionName: 'Store Default',
      taxBreakdown: [],
    });
  });

  it('calculates regional and product-category tax rates including tax exemptions and mixed carts', () => {
    const templateItem: CartItem = {
      id: 'ci-print',
      serviceId: 'srv-print',
      categoryId: 'cat-printing',
      sku: 'PRT-01',
      serviceName: 'Color Print',
      pricingMethod: 'per_page',
      unitLabel: 'page',
      unitPrice: 100,
      effectiveQuantity: 1,
      displaySummary: '1 page',
      config: getDefaultServiceSelection(DEMO_SERVICES[0]),
      discountType: 'none',
      discountValue: 0,
      lineSubtotal: 100,
      lineDiscount: 0,
      lineTotal: 100,
      costTotal: 40,
      requiresProductionJob: false,
      consumables: [],
    };
    const merchandiseItem: CartItem = {
      ...templateItem,
      id: 'ci-merch',
      serviceId: 'srv-merch',
      categoryId: 'cat-merch',
      sku: 'MRC-01',
      serviceName: 'T-Shirt Sublimation',
      lineSubtotal: 200,
      lineTotal: 200,
    };
    const exemptItem: CartItem = {
      ...templateItem,
      id: 'ci-exempt',
      serviceId: 'srv-exempt',
      categoryId: 'cat-exempt',
      sku: 'EXM-01',
      serviceName: 'Academic Binding',
      lineSubtotal: 100,
      lineTotal: 100,
    };

    const taxConfig: TaxAndCurrencyConfig = {
      ...baseCurrency,
      taxEnabled: true,
      taxName: 'VAT',
      taxRatePercent: 12,
      taxInclusive: false,
      activeRegionId: 'reg-metro',
      regionalTaxRates: [
        {
          id: 'reg-metro',
          name: 'Metro Standard',
          code: 'MTR',
          taxName: 'Regional Sales Tax',
          ratePercent: 10,
          taxInclusive: false,
          isDefault: true,
        },
        {
          id: 'reg-zero',
          name: 'PEZA Economic Zone',
          code: 'PEZA',
          taxName: 'Zero-Rated',
          ratePercent: 0,
          taxInclusive: false,
        },
      ],
      categoryTaxRates: {
        'cat-merch': {
          categoryId: 'cat-merch',
          taxName: 'Merch Levy',
          ratePercent: 15,
          taxExempt: false,
        },
        'cat-exempt': {
          categoryId: 'cat-exempt',
          taxName: 'VAT Exempt',
          ratePercent: 0,
          taxExempt: true,
        },
      },
    };

    const mixedResult = calculateOrderTotals(
      [templateItem, merchandiseItem, exemptItem],
      'none',
      0,
      taxConfig,
      {
        regionId: 'reg-metro',
        categories: [
          { id: 'cat-printing', name: 'Document Printing', sortOrder: 1 },
          { id: 'cat-merch', name: 'Merchandise', sortOrder: 2 },
          { id: 'cat-exempt', name: 'School Services', sortOrder: 3 },
        ],
      },
    );

    // cat-printing inherits active region (10% of 100 = 10)
    // cat-merch overrides with 15% of 200 = 30
    // cat-exempt is tax exempt (0% of 100 = 0)
    // subtotal = 400, total tax = 40, total = 440
    expect(mixedResult.taxRegionId).toBe('reg-metro');
    expect(mixedResult.taxRegionName).toBe('Metro Standard');
    expect(mixedResult.taxAmount).toBe(40);
    expect(mixedResult.totalAmount).toBe(440);
    expect(mixedResult.taxBreakdown).toHaveLength(3);
    expect(mixedResult.taxBreakdown.find((l) => l.source === 'region')).toMatchObject({
      ratePercent: 10,
      taxAmount: 10,
    });
    expect(mixedResult.taxBreakdown.find((l) => l.source === 'category')).toMatchObject({
      ratePercent: 15,
      taxAmount: 30,
    });
    expect(mixedResult.taxBreakdown.find((l) => l.source === 'exempt')).toMatchObject({
      ratePercent: 0,
      taxAmount: 0,
    });

    // Switching to PEZA zero-rated region drops regional tax to 0 while keeping category override
    const pezaResult = calculateOrderTotals(
      [templateItem, exemptItem],
      'fixed',
      20,
      taxConfig,
      { regionId: 'reg-zero' },
    );
    expect(pezaResult.taxRegionName).toBe('PEZA Economic Zone');
    expect(pezaResult.taxAmount).toBe(0);
    expect(pezaResult.totalAmount).toBe(180);
  });
});

