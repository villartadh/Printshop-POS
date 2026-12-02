import { convertToFeet, convertToMeters, roundAmount } from './pricingEngine.ts';
import type { ServiceConfigSelection, TaxAndCurrencyConfig } from './types.ts';

export type PrintFinishingOption =
  | 'none'
  | 'matte_lamination'
  | 'gloss_lamination'
  | 'eyelets_hem';

export interface PaperMediaType {
  id: string;
  name: string;
  weightLabel: string;
  ratePerSqFt: number;
  costPerSqFt: number;
  description: string;
  supportsDoubleSided: boolean;
}

export interface DimensionQuickPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  unit: ServiceConfigSelection['dimensionUnit'];
  recommendedPaperTypeId?: string;
}

export interface PrintQuoteInput {
  width: number;
  height: number;
  dimensionUnit: ServiceConfigSelection['dimensionUnit'];
  paperTypeId: string;
  quantity: number;
  doubleSided?: boolean;
  finishing?: PrintFinishingOption;
  isRush?: boolean;
  designFee?: number;
}

export interface PrintQuoteResult {
  paperType: PaperMediaType;
  width: number;
  height: number;
  dimensionUnit: ServiceConfigSelection['dimensionUnit'];
  areaSqFt: number;
  areaSqIn: number;
  areaSqM: number;
  totalAreaSqFt: number;
  quantity: number;
  sidesMultiplier: number;
  finishingOption: PrintFinishingOption;
  finishingUnitFee: number;
  baseUnitPrice: number;
  bulkDiscountPercent: number;
  discountedUnitPrice: number;
  subtotalBeforeDiscount: number;
  volumeDiscountSavings: number;
  rushSurcharge: number;
  designFee: number;
  finalTotal: number;
  estimatedCost: number;
  estimatedMarginPercent: number | null;
  summaryLabel: string;
}

export const PAPER_TYPE_PRESETS: PaperMediaType[] = [
  {
    id: 'bond_80gsm',
    name: '80gsm Standard Bond',
    weightLabel: '80gsm',
    ratePerSqFt: 5.5,
    costPerSqFt: 1.6,
    description: 'Everyday monochrome & color documents',
    supportsDoubleSided: true,
  },
  {
    id: 'matte_120gsm',
    name: '120gsm Matte Coated',
    weightLabel: '120gsm',
    ratePerSqFt: 12.0,
    costPerSqFt: 3.6,
    description: 'Flyers, posters & presentation sheets',
    supportsDoubleSided: true,
  },
  {
    id: 'cardstock_250gsm',
    name: '250gsm Cardstock',
    weightLabel: '250gsm',
    ratePerSqFt: 22.0,
    costPerSqFt: 6.5,
    description: 'Business cards, certificates & menus',
    supportsDoubleSided: true,
  },
  {
    id: 'glossy_photo_260gsm',
    name: '260gsm Glossy Photo',
    weightLabel: '260gsm',
    ratePerSqFt: 28.0,
    costPerSqFt: 8.2,
    description: 'High-gloss lab photo & display media',
    supportsDoubleSided: false,
  },
  {
    id: 'tarpaulin_13oz',
    name: '13oz Outdoor Tarpaulin',
    weightLabel: '13oz',
    ratePerSqFt: 25.0,
    costPerSqFt: 9.0,
    description: 'Heavy-duty weatherproof banners',
    supportsDoubleSided: false,
  },
  {
    id: 'vinyl_sticker',
    name: 'Adhesive Vinyl Decal',
    weightLabel: 'Vinyl',
    ratePerSqFt: 35.0,
    costPerSqFt: 11.5,
    description: 'Waterproof labels, decals & signage',
    supportsDoubleSided: false,
  },
];

export const PRINT_FINISHING_OPTIONS: Array<{
  id: PrintFinishingOption;
  label: string;
  ratePerSqFt: number;
  costPerSqFt: number;
}> = [
  { id: 'none', label: 'No Finishing', ratePerSqFt: 0, costPerSqFt: 0 },
  { id: 'matte_lamination', label: 'Matte Lamination', ratePerSqFt: 8, costPerSqFt: 2.4 },
  { id: 'gloss_lamination', label: 'Gloss Lamination', ratePerSqFt: 8, costPerSqFt: 2.4 },
  { id: 'eyelets_hem', label: 'Seam + Eyelets', ratePerSqFt: 4, costPerSqFt: 1.2 },
];

export const DIMENSION_QUICK_PRESETS: DimensionQuickPreset[] = [
  {
    id: 'a4',
    label: 'A4 Sheet',
    width: 8.27,
    height: 11.69,
    unit: 'in',
    recommendedPaperTypeId: 'bond_80gsm',
  },
  {
    id: 'a3',
    label: 'A3 Poster',
    width: 11.69,
    height: 16.54,
    unit: 'in',
    recommendedPaperTypeId: 'matte_120gsm',
  },
  {
    id: 'photo_4r',
    label: '4×6 Photo',
    width: 4,
    height: 6,
    unit: 'in',
    recommendedPaperTypeId: 'glossy_photo_260gsm',
  },
  {
    id: 'banner_3x2',
    label: '3×2 ft Banner',
    width: 3,
    height: 2,
    unit: 'ft',
    recommendedPaperTypeId: 'tarpaulin_13oz',
  },
  {
    id: 'tarp_6x4',
    label: '6×4 ft Tarp',
    width: 6,
    height: 4,
    unit: 'ft',
    recommendedPaperTypeId: 'tarpaulin_13oz',
  },
];

export function resolveVolumeDiscountPercent(quantity: number): number {
  const safeQty = Math.max(1, Math.round(Number(quantity) || 1));
  if (safeQty >= 250) return 25;
  if (safeQty >= 100) return 18;
  if (safeQty >= 25) return 10;
  return 0;
}

export function calculateDynamicPrintQuote(
  input: PrintQuoteInput,
  taxCurrency: TaxAndCurrencyConfig,
): PrintQuoteResult {
  const rawWidth = Number.isFinite(Number(input.width)) && Number(input.width) > 0
    ? Number(input.width)
    : 1;
  const rawHeight = Number.isFinite(Number(input.height)) && Number(input.height) > 0
    ? Number(input.height)
    : 1;
  const unit: ServiceConfigSelection['dimensionUnit'] = input.dimensionUnit || 'ft';
  const quantity = Math.max(1, Math.round(Number(input.quantity) || 1));

  const paperType =
    PAPER_TYPE_PRESETS.find((p) => p.id === input.paperTypeId) || PAPER_TYPE_PRESETS[0];
  const finishingOption: PrintFinishingOption = input.finishing || 'none';
  const finishingMeta =
    PRINT_FINISHING_OPTIONS.find((f) => f.id === finishingOption) || PRINT_FINISHING_OPTIONS[0];

  const widthFt = convertToFeet(rawWidth, unit);
  const heightFt = convertToFeet(rawHeight, unit);
  const widthM = convertToMeters(rawWidth, unit);
  const heightM = convertToMeters(rawHeight, unit);

  const areaSqFt = Math.max(0.1, Number((widthFt * heightFt).toFixed(4)));
  const areaSqIn = Number((areaSqFt * 144).toFixed(2));
  const areaSqM = Number((widthM * heightM).toFixed(4));
  const totalAreaSqFt = Number((areaSqFt * quantity).toFixed(2));

  const effectiveDoubleSided = Boolean(input.doubleSided && paperType.supportsDoubleSided);
  const sidesMultiplier = effectiveDoubleSided ? 1.75 : 1;
  const finishingUnitFee = roundAmount(areaSqFt * finishingMeta.ratePerSqFt, taxCurrency);

  const rawPrintUnit = areaSqFt * paperType.ratePerSqFt * sidesMultiplier;
  const baseUnitPrice = roundAmount(rawPrintUnit + finishingUnitFee, taxCurrency);
  const subtotalBeforeDiscount = roundAmount(baseUnitPrice * quantity, taxCurrency);

  const bulkDiscountPercent = resolveVolumeDiscountPercent(quantity);
  const volumeDiscountSavings = roundAmount(
    subtotalBeforeDiscount * (bulkDiscountPercent / 100),
    taxCurrency,
  );
  const discountedSubtotal = Math.max(
    0,
    roundAmount(subtotalBeforeDiscount - volumeDiscountSavings, taxCurrency),
  );
  const discountedUnitPrice = roundAmount(discountedSubtotal / quantity, taxCurrency);

  const rushSurcharge = input.isRush
    ? roundAmount(discountedSubtotal * 0.25, taxCurrency)
    : 0;
  const designFee = roundAmount(
    Math.max(0, Number.isFinite(Number(input.designFee)) ? Number(input.designFee) : 0),
    taxCurrency,
  );

  const finalTotal = roundAmount(discountedSubtotal + rushSurcharge + designFee, taxCurrency);

  const unitMaterialCost =
    areaSqFt * (paperType.costPerSqFt * (effectiveDoubleSided ? 1.5 : 1) + finishingMeta.costPerSqFt);
  const estimatedCost = roundAmount(unitMaterialCost * quantity, taxCurrency);
  const estimatedMarginPercent =
    finalTotal > 0
      ? Number((((finalTotal - estimatedCost) / finalTotal) * 100).toFixed(1))
      : null;

  const summaryParts = [
    `${Number(rawWidth.toFixed(2))}×${Number(rawHeight.toFixed(2))} ${unit}`,
    paperType.name,
  ];
  if (effectiveDoubleSided) summaryParts.push('Double-sided');
  if (finishingOption !== 'none') summaryParts.push(finishingMeta.label);
  if (input.isRush) summaryParts.push('Rush');
  summaryParts.push(`Qty ${quantity}`);

  return {
    paperType,
    width: rawWidth,
    height: rawHeight,
    dimensionUnit: unit,
    areaSqFt,
    areaSqIn,
    areaSqM,
    totalAreaSqFt,
    quantity,
    sidesMultiplier,
    finishingOption,
    finishingUnitFee,
    baseUnitPrice,
    bulkDiscountPercent,
    discountedUnitPrice,
    subtotalBeforeDiscount,
    volumeDiscountSavings,
    rushSurcharge,
    designFee,
    finalTotal,
    estimatedCost,
    estimatedMarginPercent,
    summaryLabel: summaryParts.join(' · '),
  };
}
