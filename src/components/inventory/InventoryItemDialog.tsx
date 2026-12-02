import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pencil, RotateCcw, ScanBarcode, Sparkles } from 'lucide-react';
import { DEFAULT_SUPPLY_CATEGORIES } from '../../shared/defaults.ts';
import {
  extractSupplierInfo,
  findDuplicateBarcodeItem,
  findDuplicateSkuItem,
  generateUniqueInventorySku,
  getInventoryStockStatus,
  isBelowMinimumThreshold,
  resolveSupplyCategory,
  validateInventoryItemInput,
} from '../../shared/inventoryModel.ts';
import { parseScannedCodePayload } from '../../shared/barcodeScannerMatch.ts';
import type {
  InventoryItem,
  InventoryItemType,
  InventorySupplierInfo,
  SupplyCategory,
} from '../../types/inventory.ts';
import { Button, Input, Select, StatusIndicator } from '../ui/Primitives.tsx';
import { Modal } from '../ui/Overlays.tsx';
import { Html5BarcodeScanner, playBarcodeBeep } from './Html5BarcodeScanner.tsx';

export interface InventoryItemFormValues {
  name: string;
  sku: string;
  barcode?: string;
  categoryId?: string;
  category: string;
  itemType: InventoryItemType;
  unit: string;
  quantityOnHand: number;
  reorderLevel: number;
  minimumThreshold: number;
  reorderQuantity: number;
  unitCost: number;
  supplier: string;
  supplierContact: string;
  supplierSku: string;
  leadTimeDays: number;
  supplierInfo?: InventorySupplierInfo;
  storageLocation: string;
}

export interface InventoryItemDialogProps {
  open: boolean;
  onClose: () => void;
  item?: InventoryItem | null;
  initialBarcode?: string;
  existingItems?: InventoryItem[];
  supplyCategories?: SupplyCategory[];
  currencySymbol?: string;
  onSave: (
    values: InventoryItemFormValues,
    existingItem?: InventoryItem | null,
  ) => Promise<void> | void;
}

export const InventoryItemDialog: React.FC<InventoryItemDialogProps> = ({
  open,
  onClose,
  item = null,
  initialBarcode = '',
  existingItems = [],
  supplyCategories = DEFAULT_SUPPLY_CATEGORIES,
  currencySymbol = '₱',
  onSave,
}) => {
  const formId = useId();
  const skuInputRef = useRef<HTMLInputElement>(null);
  const isEditing = Boolean(item);

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [skuOverride, setSkuOverride] = useState(false);
  const [barcode, setBarcode] = useState('');
  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);
  const [barcodeScanFeedback, setBarcodeScanFeedback] = useState<string | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState('sup-cat-paper');
  const [categoryName, setCategoryName] = useState('Paper');
  const [itemType, setItemType] = useState<InventoryItemType>('consumable');
  const [unit, setUnit] = useState('sheet');

  const [quantityOnHand, setQuantityOnHand] = useState('100');
  const [reorderLevel, setReorderLevel] = useState('50');
  const [minimumThreshold, setMinimumThreshold] = useState('0');
  const [reorderQuantity, setReorderQuantity] = useState('200');
  const [unitCost, setUnitCost] = useState('1.50');
  const [storageLocation, setStorageLocation] = useState('');

  const [supplier, setSupplier] = useState('');
  const [supplierContact, setSupplierContact] = useState('');
  const [supplierSku, setSupplierSku] = useState('');
  const [leadTimeDays, setLeadTimeDays] = useState('0');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) {
      setBarcodeScannerOpen(false);
      return;
    }

    setSubmitError(null);
    setFieldErrors({});
    setSubmitting(false);
    setBarcodeScannerOpen(false);
    setBarcodeScanFeedback(null);

    if (item) {
      const matched = resolveSupplyCategory(
        supplyCategories,
        item.categoryId || item.category,
      );
      const sup = extractSupplierInfo(item);
      setName(item.name);
      setSku(item.sku);
      setSkuOverride(true);
      setBarcode(item.barcode || '');
      setSelectedCategoryId(matched?.id || 'custom');
      setCategoryName(item.category);
      setItemType(item.itemType);
      setUnit(item.unit);
      setQuantityOnHand(String(item.quantityOnHand));
      setReorderLevel(String(item.reorderLevel));
      setMinimumThreshold(String(item.minimumThreshold ?? 0));
      setReorderQuantity(
        String(item.reorderQuantity ?? Math.max(item.reorderLevel * 2, 0)),
      );
      setUnitCost(String(item.unitCost));
      setStorageLocation(item.storageLocation || '');
      setSupplier(sup.name);
      setSupplierContact(sup.contact || '');
      setSupplierSku(sup.supplierSku || '');
      setLeadTimeDays(String(sup.leadTimeDays ?? 0));
    } else {
      const firstCat = supplyCategories[0];
      setName('');
      setSku('');
      setSkuOverride(false);
      setBarcode(initialBarcode || '');
      setSelectedCategoryId(firstCat?.id || 'sup-cat-paper');
      setCategoryName(firstCat?.name || 'Paper');
      setItemType('consumable');
      setUnit(firstCat?.defaultUnit || 'sheet');
      setQuantityOnHand('100');
      setReorderLevel('50');
      setMinimumThreshold('0');
      setReorderQuantity('200');
      setUnitCost('1.50');
      setStorageLocation('');
      setSupplier('');
      setSupplierContact('');
      setSupplierSku('');
      setLeadTimeDays('0');
    }
  }, [open, item, initialBarcode, supplyCategories]);

  const handleSelectSupplyCategory = (val: string) => {
    if (val === 'custom') {
      setSelectedCategoryId('custom');
      return;
    }
    setSelectedCategoryId(val);
    const matched = resolveSupplyCategory(supplyCategories, val);
    if (matched) {
      setCategoryName(matched.name);
      if (!isEditing) {
        setUnit(matched.defaultUnit);
      }
    }
  };

  const suggestedSkuResult = useMemo(() => {
    const resolvedCat =
      selectedCategoryId === 'custom'
        ? undefined
        : resolveSupplyCategory(supplyCategories, selectedCategoryId);
    return generateUniqueInventorySku({
      categoryId: selectedCategoryId === 'custom' ? undefined : selectedCategoryId,
      categoryName:
        selectedCategoryId === 'custom'
          ? categoryName
          : resolvedCat?.name || categoryName,
      supplier,
      existingItems,
      excludeItemId: item?.id,
    });
  }, [
    selectedCategoryId,
    categoryName,
    supplier,
    supplyCategories,
    existingItems,
    item?.id,
  ]);

  const effectiveSku = skuOverride ? sku : suggestedSkuResult.sku;

  const duplicateSkuItem = useMemo(
    () => findDuplicateSkuItem(effectiveSku, existingItems, item?.id),
    [effectiveSku, existingItems, item?.id],
  );

  const duplicateBarcodeItem = useMemo(
    () => findDuplicateBarcodeItem(barcode, existingItems, item?.id),
    [barcode, existingItems, item?.id],
  );

  const knownSuppliers = useMemo(() => {
    const map = new Map<string, string>();
    for (const existing of existingItems) {
      const supName = extractSupplierInfo(existing).name.trim();
      if (supName && !map.has(supName.toLowerCase())) {
        map.set(supName.toLowerCase(), supName);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [existingItems]);

  const enableManualSkuOverride = () => {
    setSku(suggestedSkuResult.sku);
    setSkuOverride(true);
    setFieldErrors((prev) => {
      if (!prev.sku) return prev;
      const next = { ...prev };
      delete next.sku;
      return next;
    });
    window.setTimeout(() => {
      skuInputRef.current?.focus();
      skuInputRef.current?.select();
    }, 0);
  };

  const resetToAutoSku = () => {
    setSku(suggestedSkuResult.sku);
    setSkuOverride(false);
    setFieldErrors((prev) => {
      if (!prev.sku) return prev;
      const next = { ...prev };
      delete next.sku;
      return next;
    });
  };

  const parsedQty = Math.max(0, Number(quantityOnHand) || 0);
  const parsedReorder = Math.max(0, Number(reorderLevel) || 0);
  const parsedMinThreshold = Math.max(0, Number(minimumThreshold) || 0);
  const stockDeltaFromExisting =
    item !== null ? Number((parsedQty - item.quantityOnHand).toFixed(2)) : 0;

  const previewStatus = useMemo(
    () =>
      getInventoryStockStatus({
        quantityOnHand: parsedQty,
        reorderLevel: parsedReorder,
      }),
    [parsedQty, parsedReorder],
  );
  const isPreviewBelowMin = useMemo(
    () =>
      isBelowMinimumThreshold({
        quantityOnHand: parsedQty,
        minimumThreshold: parsedMinThreshold,
      }),
    [parsedQty, parsedMinThreshold],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const nextErrors: Record<string, string> = {};

    const numQty = Number(quantityOnHand);
    const numReorder = Number(reorderLevel);
    const numMinThreshold = Number(minimumThreshold === '' ? '0' : minimumThreshold);
    const numReorderQty = Number(reorderQuantity);
    const numCost = Number(unitCost);
    const numLeadTime = Number(leadTimeDays);
    const finalSku = skuOverride
      ? item && effectiveSku.trim() === item.sku
        ? item.sku
        : effectiveSku.trim().toUpperCase()
      : effectiveSku.trim();

    if (!name.trim()) nextErrors.name = 'Item name is required.';
    if (!finalSku) {
      nextErrors.sku = 'Product SKU is required (or switch back to Auto).';
    } else if (duplicateSkuItem) {
      nextErrors.sku = `SKU "${finalSku}" is already assigned to "${duplicateSkuItem.name}".`;
    }
    if (duplicateBarcodeItem) {
      nextErrors.barcode = `Barcode "${barcode.trim()}" is already assigned to "${duplicateBarcodeItem.name}".`;
    }
    if (!unit.trim()) nextErrors.unit = 'Unit is required.';
    if (selectedCategoryId === 'custom' && !categoryName.trim()) {
      nextErrors.categoryName = 'Category name is required.';
    }
    if (Number.isNaN(numQty) || numQty < 0) {
      nextErrors.quantityOnHand = 'Current stock cannot be negative.';
    }
    if (Number.isNaN(numReorder) || numReorder < 0) {
      nextErrors.reorderLevel = 'Reorder threshold cannot be negative.';
    }
    if (Number.isNaN(numMinThreshold) || numMinThreshold < 0) {
      nextErrors.minimumThreshold = 'Minimum threshold cannot be negative.';
    }
    if (Number.isNaN(numCost) || numCost < 0) {
      nextErrors.unitCost = 'Unit cost cannot be negative.';
    }

    const validation = validateInventoryItemInput({
      name,
      unit,
      quantityOnHand: numQty,
      reorderLevel: numReorder,
      minimumThreshold: numMinThreshold,
      unitCost: numCost,
    });

    if (!validation.valid || Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (!validation.valid) {
        setSubmitError(validation.error);
      }
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      const resolvedCatId =
        selectedCategoryId === 'custom' ? undefined : selectedCategoryId;
      const trimmedSupplier = supplier.trim();
      const trimmedContact = supplierContact.trim();
      const trimmedSupplierSku = supplierSku.trim();
      const safeLeadTime = Math.max(0, Math.round(Number.isNaN(numLeadTime) ? 0 : numLeadTime));

      const supplierInfo: InventorySupplierInfo | undefined = trimmedSupplier
        ? {
            name: trimmedSupplier,
            contact: trimmedContact,
            supplierSku: trimmedSupplierSku,
            leadTimeDays: safeLeadTime,
          }
        : undefined;

      const payload: InventoryItemFormValues = {
        name: name.trim(),
        sku: finalSku,
        barcode: barcode.trim(),
        categoryId: resolvedCatId,
        category: categoryName.trim() || 'Supplies',
        itemType,
        unit: unit.trim(),
        quantityOnHand: Number(numQty.toFixed(2)),
        reorderLevel: Number(numReorder.toFixed(2)),
        minimumThreshold: Number(numMinThreshold.toFixed(2)),
        reorderQuantity: Math.max(
          0,
          Number((Number.isNaN(numReorderQty) ? 0 : numReorderQty).toFixed(2)),
        ),
        unitCost: Number(numCost.toFixed(2)),
        supplier: trimmedSupplier,
        supplierContact: trimmedContact,
        supplierSku: trimmedSupplierSku,
        leadTimeDays: safeLeadTime,
        supplierInfo,
        storageLocation: storageLocation.trim(),
      };

      await onSave(payload, item);
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to save inventory item.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const skuError =
    fieldErrors.sku ||
    (duplicateSkuItem
      ? `SKU "${effectiveSku.trim()}" is already used by "${duplicateSkuItem.name}".`
      : undefined);

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={isEditing ? `Edit Inventory Item · ${item?.name}` : 'Add Inventory Item'}
      subtitle={
        isEditing
          ? `SKU ${item?.sku} · Update stock counts, reorder threshold, and supplier details`
          : 'Create a tracked material or finished product record'
      }
      maxWidth="lg"
      footer={
        <>
          <Button
            variant="secondary"
            type="button"
            disabled={submitting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={submitting}>
            {isEditing ? 'Save Changes' : 'Save Item'}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-5">
        {submitError && (
          <div
            role="alert"
            style={{ borderRadius: 'var(--pos-radius)' }}
            className="px-3.5 py-2.5 text-xs font-medium text-[var(--pos-error)] bg-[var(--pos-error)]/10 border border-[var(--pos-error)]/25"
          >
            {submitError}
          </div>
        )}

        {/* Section 1: Item Identity & Classification */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--pos-text)]">
              Item Details
            </h3>
            <StatusIndicator
              tone={
                previewStatus === 'out_of_stock' || isPreviewBelowMin
                  ? 'error'
                  : previewStatus === 'low_stock'
                    ? 'warning'
                    : 'success'
              }
              label={
                previewStatus === 'out_of_stock'
                  ? 'Out of Stock'
                  : isPreviewBelowMin
                    ? 'Below Minimum'
                    : previewStatus === 'low_stock'
                      ? 'At / Below Reorder'
                      : 'Healthy Stock'
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <Input
              id={`${formId}-name`}
              label="Item Name"
              placeholder="e.g. Glossy Sticker Paper A4"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={fieldErrors.name}
              required
            />
            <div className="flex items-end gap-2">
              <div className="flex-1 min-w-0">
                <Input
                  id={`${formId}-barcode`}
                  label="Barcode (Optional)"
                  placeholder="EAN-13 / UPC-A / Code 128"
                  className="font-mono-num"
                  value={barcode}
                  onChange={(e) => {
                    setBarcode(e.target.value);
                    setBarcodeScanFeedback(null);
                    setFieldErrors((prev) => {
                      if (!prev.barcode) return prev;
                      const next = { ...prev };
                      delete next.barcode;
                      return next;
                    });
                  }}
                  error={
                    fieldErrors.barcode ||
                    (duplicateBarcodeItem
                      ? `Barcode "${barcode.trim()}" is already assigned to "${duplicateBarcodeItem.name}".`
                      : undefined)
                  }
                />
              </div>
              <Button
                type="button"
                variant={barcodeScannerOpen ? 'primary' : 'outline'}
                size="md"
                className="shrink-0 whitespace-nowrap"
                onClick={() => {
                  setBarcodeScanFeedback(null);
                  setBarcodeScannerOpen((prev) => !prev);
                }}
              >
                <ScanBarcode className="w-4 h-4" />
                {barcodeScannerOpen ? 'Hide Scanner' : 'Scan Barcode'}
              </Button>
            </div>
          </div>

          {barcodeScanFeedback && (
            <div
              style={{ borderRadius: 'var(--pos-radius)' }}
              className="px-3 py-2 text-xs text-[var(--pos-success)] bg-[var(--pos-success)]/10 border border-[var(--pos-success)]/25 font-mono-num"
            >
              {barcodeScanFeedback}
            </div>
          )}

          {barcodeScannerOpen && (
            <div
              style={{ borderRadius: 'var(--pos-radius)' }}
              className="p-3.5 border border-[var(--pos-border)] bg-[var(--pos-bg)]/60"
            >
              <Html5BarcodeScanner
                active={barcodeScannerOpen}
                compact
                title="Scan Product Barcode"
                onScan={(decodedText) => {
                  const parsed = parseScannedCodePayload(decodedText);
                  const captured = parsed.normalizedCode || decodedText.trim();
                  if (!captured) return;
                  setBarcode(captured);
                  setSubmitError(null);
                  setFieldErrors((prev) => {
                    if (!prev.barcode) return prev;
                    const next = { ...prev };
                    delete next.barcode;
                    return next;
                  });
                  setBarcodeScanFeedback(`Captured barcode: ${captured}`);
                  setBarcodeScannerOpen(false);
                  playBarcodeBeep(true);
                }}
                onError={(msg) => setSubmitError(msg)}
                onClose={() => setBarcodeScannerOpen(false)}
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              id={`${formId}-type`}
              label="Item Type"
              value={itemType}
              onChange={(e) => setItemType(e.target.value as InventoryItemType)}
              options={[
                { value: 'consumable', label: 'Consumable Material' },
                { value: 'finished_product', label: 'Finished Product' },
              ]}
            />
            <Select
              id={`${formId}-category`}
              label="Supply Category"
              value={selectedCategoryId}
              onChange={(e) => handleSelectSupplyCategory(e.target.value)}
              options={[
                ...supplyCategories.map((sc) => ({
                  value: sc.id,
                  label: `${sc.name} (${sc.defaultUnit})`,
                })),
                { value: 'custom', label: 'Custom Category' },
              ]}
            />
            <Input
              id={`${formId}-unit`}
              label="Stock Unit (sheet, pc, sq ft)"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              error={fieldErrors.unit}
              required
            />
          </div>

          {selectedCategoryId === 'custom' && (
            <Input
              id={`${formId}-custom-category`}
              label="Custom Category Name"
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              error={fieldErrors.categoryName}
              required
            />
          )}

          {/* Product SKU Generator & Manual Override */}
          <div
            style={{ borderRadius: 'var(--pos-radius)' }}
            className="p-3 border border-[var(--pos-border)] bg-[var(--pos-bg)]/60 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={`${formId}-sku`}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--pos-text)]"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--pos-primary)]" />
                <span>Product SKU</span>
                <span className="text-[11px] font-normal text-[var(--pos-text-muted)]">
                  · {skuOverride ? 'Manual Override' : 'Auto-Suggested'}
                </span>
              </label>

              <div className="flex items-center gap-2">
                {skuOverride ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={resetToAutoSku}
                    title={`Apply suggested SKU (${suggestedSkuResult.sku})`}
                  >
                    <RotateCcw className="w-3 h-3" />
                    Use Auto ({suggestedSkuResult.sku})
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={enableManualSkuOverride}
                  >
                    <Pencil className="w-3 h-3" />
                    Manual Override
                  </Button>
                )}
              </div>
            </div>

            <input
              ref={skuInputRef}
              id={`${formId}-sku`}
              type="text"
              value={effectiveSku}
              onChange={(e) => {
                setSkuOverride(true);
                setSku(e.target.value);
                setFieldErrors((prev) => {
                  if (!prev.sku) return prev;
                  const next = { ...prev };
                  delete next.sku;
                  return next;
                });
              }}
              onBlur={() => {
                if (skuOverride && (!item || sku.trim() !== item.sku)) {
                  setSku((prev) => prev.trim().toUpperCase());
                }
              }}
              placeholder={suggestedSkuResult.sku}
              style={{ borderRadius: 'var(--pos-radius)' }}
              className={`w-full min-h-[38px] bg-[var(--pos-surface)] border px-3 py-1.5 text-sm font-mono-num uppercase tracking-wide text-[var(--pos-text)] placeholder:text-[var(--pos-text-muted)]/60 focus:outline-none focus:ring-2 transition-colors ${
                skuError
                  ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                  : 'border-[var(--pos-border)] focus:border-[var(--pos-primary)] focus:ring-[var(--pos-primary)]/15'
              }`}
            />

            {skuError ? (
              <p className="text-xs text-[#DC2626]">{skuError}</p>
            ) : (
              <p className="text-[11px] text-[var(--pos-text-muted)] font-mono-num">
                Pattern: {suggestedSkuResult.categoryCode} (Category) ·{' '}
                {suggestedSkuResult.supplierCode} (Supplier) · #
                {String(suggestedSkuResult.sequence).padStart(3, '0')}
                <span className="font-sans">
                  {skuOverride
                    ? ' — Custom SKU locked until you click Use Auto'
                    : ' — Updates automatically with Supply Category & Supplier'}
                </span>
              </p>
            )}
          </div>
        </div>

        {/* Section 2: Stock Counts & Thresholds */}
        <div className="pt-4 border-t border-[var(--pos-border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[var(--pos-text)]">
              Stock Counts & Thresholds
            </h3>
            {isEditing && stockDeltaFromExisting !== 0 && (
              <span className="text-[11px] font-mono-num text-[var(--pos-primary)]">
                Stock change: {stockDeltaFromExisting > 0 ? `+${stockDeltaFromExisting}` : stockDeltaFromExisting} {unit} (logged automatically)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              id={`${formId}-qty`}
              label={`Current Stock (${unit || 'units'})`}
              type="number"
              min="0"
              step="0.1"
              className="font-mono-num"
              value={quantityOnHand}
              onChange={(e) => setQuantityOnHand(e.target.value)}
              error={fieldErrors.quantityOnHand}
              required
            />
            <Input
              id={`${formId}-reorder`}
              label="Reorder Threshold"
              type="number"
              min="0"
              step="0.1"
              className="font-mono-num"
              value={reorderLevel}
              onChange={(e) => setReorderLevel(e.target.value)}
              error={fieldErrors.reorderLevel}
              required
            />
            <Input
              id={`${formId}-min-threshold`}
              label="Minimum Threshold (Red Alert)"
              type="number"
              min="0"
              step="0.1"
              className="font-mono-num"
              hint="Highlights row in red if stock falls below"
              value={minimumThreshold}
              onChange={(e) => setMinimumThreshold(e.target.value)}
              error={fieldErrors.minimumThreshold}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              id={`${formId}-reorder-qty`}
              label="Suggested Order Qty"
              type="number"
              min="0"
              step="0.1"
              className="font-mono-num"
              value={reorderQuantity}
              onChange={(e) => setReorderQuantity(e.target.value)}
            />
            <Input
              id={`${formId}-cost`}
              label={`Unit Cost (${currencySymbol})`}
              type="number"
              min="0"
              step="0.01"
              className="font-mono-num"
              value={unitCost}
              onChange={(e) => setUnitCost(e.target.value)}
              error={fieldErrors.unitCost}
            />
            <Input
              id={`${formId}-location`}
              label="Storage Location (Rack / Shelf)"
              placeholder="e.g. Rack B · Shelf 3"
              value={storageLocation}
              onChange={(e) => setStorageLocation(e.target.value)}
            />
          </div>
        </div>

        {/* Section 3: Supplier Information */}
        <div className="pt-4 border-t border-[var(--pos-border)] space-y-3">
          <h3 className="text-xs font-semibold text-[var(--pos-text)]">
            Supplier Information
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Input
                id={`${formId}-supplier`}
                label="Supplier Name"
                list={`${formId}-suppliers`}
                placeholder="e.g. Metro Paper & Vinyl Supply"
                hint={`SKU supplier code: ${suggestedSkuResult.supplierCode}`}
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
              />
              <datalist id={`${formId}-suppliers`}>
                {knownSuppliers.map((supName) => (
                  <option key={supName} value={supName} />
                ))}
              </datalist>
            </div>
            <Input
              id={`${formId}-supplier-contact`}
              label="Supplier Contact (Phone / Email)"
              placeholder="e.g. +63 917 555 0142"
              value={supplierContact}
              onChange={(e) => setSupplierContact(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              id={`${formId}-supplier-sku`}
              label="Supplier SKU / Code"
              placeholder="Vendor part number"
              value={supplierSku}
              onChange={(e) => setSupplierSku(e.target.value)}
            />
            <Input
              id={`${formId}-lead-time`}
              label="Lead Time (Days)"
              type="number"
              min="0"
              step="1"
              className="font-mono-num"
              value={leadTimeDays}
              onChange={(e) => setLeadTimeDays(e.target.value)}
            />
          </div>
        </div>
      </form>
    </Modal>
  );
};
