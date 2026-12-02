import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Link2,
  PackagePlus,
  Plus,
  ScanBarcode,
} from 'lucide-react';
import type {
  InventoryItem,
  StockAdjustmentPayload,
  StockMovement,
  StockMovementType,
} from '../../types/inventory.ts';
import type { TaxAndCurrencyConfig } from '../../shared/types.ts';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import {
  extractSupplierInfo,
  getInventoryStockStatus,
  getSuggestedRestockQuantity,
  isBelowMinimumThreshold,
} from '../../shared/inventoryModel.ts';
import {
  matchInventoryItemFromScan,
  type InventoryScanMatchResult,
  type ScanMatchMethod,
} from '../../shared/barcodeScannerMatch.ts';
import { Button, Card, Input, Select, StatusIndicator } from '../ui/Primitives.tsx';
import { Modal } from '../ui/Overlays.tsx';
import { Html5BarcodeScanner, playBarcodeBeep } from './Html5BarcodeScanner.tsx';

export interface BarcodeReceivingScannerModalProps {
  open: boolean;
  onClose: () => void;
  inventory: InventoryItem[];
  taxAndCurrency?: TaxAndCurrencyConfig;
  canEditCatalog?: boolean;
  onAdjustStock: (itemId: string, payload: StockAdjustmentPayload) => Promise<StockMovement>;
  onAssignBarcode?: (itemId: string, barcode: string) => Promise<InventoryItem>;
  onCreateItemWithBarcode?: (barcode: string) => void;
  onNotify?: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const MATCH_METHOD_LABELS: Record<ScanMatchMethod, string> = {
  barcode: 'Matched by Barcode',
  sku: 'Matched by SKU',
  supplier_sku: 'Matched by Vendor SKU',
  id: 'Matched by Item ID',
};

interface SessionReceiveEntry {
  id: string;
  itemId: string;
  itemName: string;
  sku: string;
  unit: string;
  quantityDelta: number;
  quantityBefore: number;
  balanceAfter: number;
  unitCost: number;
  reference: string;
  scannedCode: string;
  timestamp: string;
}

function defaultReceivingReference(): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `RCV-${stamp}`;
}

export const BarcodeReceivingScannerModal: React.FC<BarcodeReceivingScannerModalProps> = ({
  open,
  onClose,
  inventory,
  taxAndCurrency = DEFAULT_SETTINGS.taxAndCurrency,
  canEditCatalog = false,
  onAdjustStock,
  onAssignBarcode,
  onCreateItemWithBarcode,
  onNotify,
}) => {
  const isMountedRef = useRef(true);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Manual / USB barcode input
  const [manualCode, setManualCode] = useState('');

  // Receiving session controls
  const [reference, setReference] = useState(defaultReceivingReference);
  const [movementType, setMovementType] = useState<StockMovementType>('purchase');
  const [autoReceiveOnScan, setAutoReceiveOnScan] = useState(false);
  const [autoReceiveQty, setAutoReceiveQty] = useState('1');

  // Active scan result & adjustment form
  const [scanResult, setScanResult] = useState<InventoryScanMatchResult | null>(null);
  const [receiveQty, setReceiveQty] = useState('1');
  const [receiveUnitCost, setReceiveUnitCost] = useState('');
  const [receiveNote, setReceiveNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Unmatched barcode assignment
  const [linkItemId, setLinkItemId] = useState('');
  const [linkingBarcode, setLinkingBarcode] = useState(false);

  // Session receiving log
  const [sessionEntries, setSessionEntries] = useState<SessionReceiveEntry[]>([]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Reset form state cleanly on modal open
  useEffect(() => {
    if (!open) return;
    setReference(defaultReceivingReference());
    setScanResult(null);
    setManualCode('');
    setReceiveNote('');
    setLinkItemId(inventory[0]?.id ?? '');
    lastScanRef.current = { code: '', at: 0 };
    // Intentionally reset on open only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const applyStockUpdate = useCallback(
    async (
      item: InventoryItem,
      qtyNumber: number,
      costValue: number | undefined,
      scannedCode: string,
      noteText: string,
    ) => {
      const movement = await onAdjustStock(item.id, {
        movementType,
        quantityDelta: qtyNumber,
        unitCost: costValue,
        reference: reference.trim(),
        referenceType:
          movementType === 'purchase'
            ? 'purchase_order'
            : movementType === 'return'
              ? 'return'
              : 'manual',
        note: noteText.trim() || `Received via barcode/QR scanner (${scannedCode})`,
      });

      const entry: SessionReceiveEntry = {
        id: movement.id,
        itemId: item.id,
        itemName: item.name,
        sku: item.sku,
        unit: item.unit,
        quantityDelta: movement.quantityDelta,
        quantityBefore: movement.quantityBefore ?? item.quantityOnHand,
        balanceAfter: movement.balanceAfter,
        unitCost: costValue ?? item.unitCost,
        reference: reference.trim(),
        scannedCode,
        timestamp: new Date().toISOString(),
      };
      setSessionEntries((prev) => [entry, ...prev]);
      return movement;
    },
    [movementType, onAdjustStock, reference],
  );

  const handleScannedText = useCallback(
    (rawText: string, source: 'camera' | 'file' | 'manual') => {
      const trimmed = rawText.trim();
      if (!trimmed) return;

      const now = Date.now();
      if (
        source === 'camera' &&
        lastScanRef.current.code === trimmed &&
        now - lastScanRef.current.at < 1800
      ) {
        return;
      }
      lastScanRef.current = { code: trimmed, at: now };

      const match = matchInventoryItemFromScan(trimmed, inventory);
      setScanResult(match);
      setManualCode(match.normalizedCode || trimmed);

      if (soundEnabled) {
        playBarcodeBeep(Boolean(match.item));
      }

      if (!match.item) {
        if (!linkItemId && inventory.length > 0) {
          setLinkItemId(inventory[0].id);
        }
        onNotify?.(`No inventory item matched code "${match.normalizedCode}".`, 'info');
        return;
      }

      const matchedItem = match.item;
      const suggested =
        match.suggestedQty ??
        (autoReceiveOnScan
          ? Math.max(0.1, Number(autoReceiveQty) || 1)
          : getSuggestedRestockQuantity(matchedItem) || 1);
      const nextCost =
        match.suggestedUnitCost !== undefined
          ? match.suggestedUnitCost
          : matchedItem.unitCost;

      setReceiveQty(String(suggested));
      setReceiveUnitCost(String(nextCost));
      setReceiveNote('');

      if (autoReceiveOnScan) {
        const autoQty = match.suggestedQty ?? (Number(autoReceiveQty) || 1);
        if (autoQty > 0) {
          setSubmitting(true);
          void applyStockUpdate(
            matchedItem,
            autoQty,
            nextCost,
            match.normalizedCode,
            'Instant scan receive',
          )
            .catch((err) => {
              onNotify?.(
                err instanceof Error ? err.message : 'Unable to update stock level.',
                'error',
              );
            })
            .finally(() => {
              if (isMountedRef.current) setSubmitting(false);
            });
        }
      }
    },
    [
      inventory,
      soundEnabled,
      linkItemId,
      onNotify,
      autoReceiveOnScan,
      autoReceiveQty,
      applyStockUpdate,
    ],
  );

  const liveMatchedItem = useMemo(() => {
    if (!scanResult?.item) return null;
    return inventory.find((i) => i.id === scanResult.item?.id) ?? scanResult.item;
  }, [inventory, scanResult]);

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    handleScannedText(manualCode, 'manual');
  };

  const handleConfirmReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveMatchedItem) return;

    const parsedQty = Number(receiveQty);
    if (!Number.isFinite(parsedQty) || parsedQty === 0) {
      onNotify?.('Enter a valid non-zero quantity.', 'error');
      return;
    }

    const parsedCost =
      receiveUnitCost.trim() !== '' &&
      Number.isFinite(Number(receiveUnitCost)) &&
      Number(receiveUnitCost) >= 0
        ? Number(receiveUnitCost)
        : undefined;

    setSubmitting(true);
    try {
      await applyStockUpdate(
        liveMatchedItem,
        parsedQty,
        parsedCost,
        scanResult?.normalizedCode || liveMatchedItem.sku,
        receiveNote,
      );
      setReceiveNote('');
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Unable to update stock level.',
        'error',
      );
    } finally {
      if (isMountedRef.current) setSubmitting(false);
    }
  };

  const handleAssignAndSelect = async () => {
    if (!scanResult?.normalizedCode || !linkItemId || !onAssignBarcode) return;
    setLinkingBarcode(true);
    try {
      const updated = await onAssignBarcode(linkItemId, scanResult.normalizedCode);
      setScanResult({
        rawCode: scanResult.rawCode,
        normalizedCode: scanResult.normalizedCode,
        item: updated,
        matchedBy: 'barcode',
        suggestedQty: scanResult.suggestedQty,
        suggestedUnitCost: scanResult.suggestedUnitCost,
      });
      const suggested =
        scanResult.suggestedQty ?? (getSuggestedRestockQuantity(updated) || 1);
      setReceiveQty(String(suggested));
      setReceiveUnitCost(String(updated.unitCost));
      onNotify?.(
        `Linked barcode "${scanResult.normalizedCode}" to ${updated.name}.`,
        'success',
      );
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Unable to link barcode.',
        'error',
      );
    } finally {
      if (isMountedRef.current) setLinkingBarcode(false);
    }
  };

  const sessionTotals = useMemo(() => {
    const totalUnits = sessionEntries.reduce(
      (sum, entry) => sum + entry.quantityDelta,
      0,
    );
    const totalValue = sessionEntries.reduce(
      (sum, entry) => sum + Math.max(0, entry.quantityDelta) * entry.unitCost,
      0,
    );
    return {
      count: sessionEntries.length,
      totalUnits: Number(totalUnits.toFixed(2)),
      totalValue: Number(totalValue.toFixed(2)),
    };
  }, [sessionEntries]);

  const projectedBalance = useMemo(() => {
    if (!liveMatchedItem) return 0;
    const qty = Number(receiveQty) || 0;
    const delta =
      movementType === 'purchase' || movementType === 'return'
        ? Math.abs(qty)
        : movementType === 'adjustment'
          ? qty
          : -Math.abs(qty);
    return Math.max(0, Number((liveMatchedItem.quantityOnHand + delta).toFixed(2)));
  }, [liveMatchedItem, receiveQty, movementType]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Scan Barcode / QR to Receive Stock"
      subtitle="Use your device camera, barcode image, or handheld scanner to receive deliveries and update inventory counts"
      maxWidth="xl"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[var(--pos-text-muted)] font-mono-num">
            Session: <strong className="text-[var(--pos-text)]">{sessionTotals.count}</strong>{' '}
            update{sessionTotals.count === 1 ? '' : 's'} ·{' '}
            <strong className="text-[var(--pos-text)]">
              {sessionTotals.totalUnits >= 0 ? `+${sessionTotals.totalUnits}` : sessionTotals.totalUnits}
            </strong>{' '}
            units · {formatCurrency(sessionTotals.totalValue, taxAndCurrency)}
          </div>
          <Button variant="secondary" type="button" onClick={onClose}>
            Done Receiving
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Camera Viewport + Image / Manual Input */}
        <div className="lg:col-span-6 space-y-3">
          <Card className="space-y-3">
            <Html5BarcodeScanner
              active={open}
              soundEnabled={soundEnabled}
              onToggleSound={() => setSoundEnabled((prev) => !prev)}
              onScan={(decodedText, source) => handleScannedText(decodedText, source)}
              onError={(msg) => onNotify?.(msg, 'error')}
            >
              {/* Manual / USB Scanner Fallback */}
              <div className="pt-2 border-t border-[var(--pos-border)]">
                <form onSubmit={handleManualLookup} className="flex items-end gap-2">
                  <Input
                    label="Manual / USB Scanner Input"
                    placeholder="Scan or type barcode, SKU, or QR payload..."
                    className="font-mono-num"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                  />
                  <Button type="submit" variant="outline" className="shrink-0">
                    Lookup
                  </Button>
                </form>
              </div>
            </Html5BarcodeScanner>
          </Card>

          {/* Batch Receiving Mode Controls */}
          <Card className="space-y-3">
            <div className="text-xs font-semibold text-[var(--pos-text)]">
              Receiving Session Settings
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Delivery / PO Reference #"
                className="font-mono-num"
                placeholder="e.g. PO-2026-042"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
              <Select
                label="Stock Update Type"
                value={movementType}
                onChange={(e) => setMovementType(e.target.value as StockMovementType)}
                options={[
                  { value: 'purchase', label: 'Purchase / Delivery Received (+)' },
                  { value: 'return', label: 'Supplier / Customer Return (+)' },
                  { value: 'adjustment', label: 'Manual Count Adjustment (+/-)' },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[var(--pos-border)]">
              <label className="flex items-center gap-2 text-xs text-[var(--pos-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoReceiveOnScan}
                  onChange={(e) => setAutoReceiveOnScan(e.target.checked)}
                  className="h-4 w-4 accent-[var(--pos-primary)]"
                />
                <span>Auto-receive immediately on each camera scan</span>
              </label>
              {autoReceiveOnScan && (
                <div className="w-28">
                  <Input
                    aria-label="Default auto-receive quantity"
                    type="number"
                    min="0.1"
                    step="0.1"
                    className="font-mono-num"
                    value={autoReceiveQty}
                    onChange={(e) => setAutoReceiveQty(e.target.value)}
                  />
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* Right Column: Matched Item Receiving Form & Session History */}
        <div className="lg:col-span-6 space-y-3">
          {!scanResult ? (
            <Card className="py-10 text-center space-y-2.5">
              <ScanBarcode className="w-8 h-8 mx-auto text-[var(--pos-text-muted)] opacity-45" />
              <div className="text-sm font-semibold text-[var(--pos-text)]">
                Ready to scan incoming stock
              </div>
              <p className="text-xs text-[var(--pos-text-muted)] max-w-sm mx-auto leading-relaxed">
                Hold an item&apos;s barcode or QR label inside the camera frame, upload a photo of a label, or type a SKU/barcode to update on-hand stock.
              </p>
            </Card>
          ) : !liveMatchedItem ? (
            <Card className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <StatusIndicator tone="warning" label="Unrecognized Code" />
                  <h4 className="text-sm font-semibold text-[var(--pos-text)] mt-1">
                    No matching inventory item found
                  </h4>
                  <p className="text-xs text-[var(--pos-text-muted)] mt-0.5">
                    Scanned code:{' '}
                    <strong className="font-mono-num text-[var(--pos-text)]">
                      {scanResult.normalizedCode}
                    </strong>
                  </p>
                </div>
              </div>

              {canEditCatalog && (onCreateItemWithBarcode || (onAssignBarcode && inventory.length > 0)) ? (
                <div className="space-y-3 pt-2 border-t border-[var(--pos-border)]">
                  {onCreateItemWithBarcode && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--pos-border)]">
                      <div className="text-xs text-[var(--pos-text-muted)]">
                        New physical product not yet in inventory?
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => onCreateItemWithBarcode(scanResult.normalizedCode)}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Create New Item with Barcode
                      </Button>
                    </div>
                  )}

                  {onAssignBarcode && inventory.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="text-xs font-medium text-[var(--pos-text)]">
                        Or assign this scanned code as the barcode for an existing item:
                      </div>
                      <Select
                        label="Select Inventory Item"
                        value={linkItemId}
                        onChange={(e) => setLinkItemId(e.target.value)}
                        options={inventory.map((i) => ({
                          value: i.id,
                          label: `${i.name} (${i.sku} · On hand: ${i.quantityOnHand} ${i.unit})`,
                        }))}
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setScanResult(null)}
                        >
                          Dismiss
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          loading={linkingBarcode}
                          onClick={() => void handleAssignAndSelect()}
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          Link Barcode to Item
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[var(--pos-text-muted)]">
                  Verify the item&apos;s SKU or barcode in Inventory Management, or ask a manager to link this barcode.
                </p>
              )}
            </Card>
          ) : (
            <Card className="space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[var(--pos-border)]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--pos-text-muted)]">
                    <span className="font-medium text-[var(--pos-success)]">
                      {scanResult.matchedBy
                        ? MATCH_METHOD_LABELS[scanResult.matchedBy]
                        : 'Item Selected'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{liveMatchedItem.sku}</span>
                    {liveMatchedItem.barcode && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">
                          Barcode: {liveMatchedItem.barcode}
                        </span>
                      </>
                    )}
                  </div>
                  <h4 className="text-base font-bold text-[var(--pos-text)] mt-0.5 truncate">
                    {liveMatchedItem.name}
                  </h4>
                  <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5">
                    {extractSupplierInfo(liveMatchedItem).name || 'No supplier assigned'}
                    {liveMatchedItem.storageLocation
                      ? ` · Bin: ${liveMatchedItem.storageLocation}`
                      : ''}
                  </div>
                </div>

                <StatusIndicator
                  tone={
                    isBelowMinimumThreshold(liveMatchedItem) ||
                    getInventoryStockStatus(liveMatchedItem) === 'out_of_stock'
                      ? 'error'
                      : getInventoryStockStatus(liveMatchedItem) === 'low_stock'
                        ? 'warning'
                        : 'success'
                  }
                  label={
                    getInventoryStockStatus(liveMatchedItem) === 'out_of_stock'
                      ? 'Out of Stock'
                      : getInventoryStockStatus(liveMatchedItem) === 'low_stock'
                        ? 'Low Stock'
                        : 'In Stock'
                  }
                />
              </div>

              {/* Current vs Projected Stock Strip */}
              <div className="grid grid-cols-3 gap-3 text-xs py-1">
                <div>
                  <div className="text-[11px] text-[var(--pos-text-muted)]">Current On Hand</div>
                  <div className="text-sm font-bold font-mono-num text-[var(--pos-text)] mt-0.5">
                    {liveMatchedItem.quantityOnHand} {liveMatchedItem.unit}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--pos-text-muted)]">Reorder Level</div>
                  <div className="text-sm font-semibold font-mono-num text-[var(--pos-text-muted)] mt-0.5">
                    {liveMatchedItem.reorderLevel} {liveMatchedItem.unit}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--pos-text-muted)]">After Update</div>
                  <div className="text-sm font-bold font-mono-num text-[var(--pos-success)] mt-0.5">
                    {projectedBalance} {liveMatchedItem.unit}
                  </div>
                </div>
              </div>

              <form onSubmit={handleConfirmReceive} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label={`Quantity (${liveMatchedItem.unit})`}
                    type="number"
                    step="0.1"
                    className="font-mono-num"
                    value={receiveQty}
                    onChange={(e) => setReceiveQty(e.target.value)}
                    required
                  />
                  <Input
                    label={`Unit Cost (${taxAndCurrency.currencySymbol})`}
                    type="number"
                    min="0"
                    step="0.01"
                    className="font-mono-num"
                    value={receiveUnitCost}
                    onChange={(e) => setReceiveUnitCost(e.target.value)}
                  />
                </div>

                {/* Quick Quantity Presets */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[1, 5, 10, 25, 50].map((preset) => (
                    <Button
                      key={preset}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setReceiveQty((prev) =>
                          String(Math.max(0, (Number(prev) || 0) + preset)),
                        )
                      }
                    >
                      +{preset}
                    </Button>
                  ))}
                  {getSuggestedRestockQuantity(liveMatchedItem) > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setReceiveQty(
                          String(getSuggestedRestockQuantity(liveMatchedItem)),
                        )
                      }
                    >
                      Restock ({getSuggestedRestockQuantity(liveMatchedItem)})
                    </Button>
                  )}
                </div>

                <Input
                  label="Receiving Note (Optional)"
                  placeholder="e.g. Box 1 of 3 checked in good condition"
                  value={receiveNote}
                  onChange={(e) => setReceiveNote(e.target.value)}
                />

                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setScanResult(null)}
                  >
                    Clear
                  </Button>
                  <Button type="submit" size="sm" loading={submitting}>
                    <PackagePlus className="w-3.5 h-3.5" />
                    Confirm &amp; Update Stock
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {/* Session Received Log */}
          <Card padded={false} className="overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--pos-border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--pos-success)]" />
                <h4 className="text-sm font-semibold text-[var(--pos-text)]">
                  Received This Session ({sessionEntries.length})
                </h4>
              </div>
              {sessionEntries.length > 0 && (
                <span className="text-[11px] font-mono-num text-[var(--pos-text-muted)]">
                  {sessionTotals.totalUnits >= 0
                    ? `+${sessionTotals.totalUnits}`
                    : sessionTotals.totalUnits}{' '}
                  units
                </span>
              )}
            </div>

            {sessionEntries.length === 0 ? (
              <div className="py-6 px-4 text-center text-xs text-[var(--pos-text-muted)]">
                Scanned stock updates will appear here as items are checked in.
              </div>
            ) : (
              <div className="divide-y divide-[var(--pos-border)] max-h-56 overflow-y-auto">
                {sessionEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--pos-text)] truncate">
                        {entry.itemName}
                      </div>
                      <div className="text-[11px] font-mono-num text-[var(--pos-text-muted)]">
                        {entry.sku}
                        {entry.reference ? ` · ${entry.reference}` : ''} ·{' '}
                        {new Date(entry.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono-num">
                      <div
                        className={`font-semibold ${
                          entry.quantityDelta >= 0
                            ? 'text-[var(--pos-success)]'
                            : 'text-[var(--pos-error)]'
                        }`}
                      >
                        {entry.quantityDelta >= 0
                          ? `+${entry.quantityDelta}`
                          : entry.quantityDelta}{' '}
                        {entry.unit}
                      </div>
                      <div className="text-[11px] text-[var(--pos-text-muted)]">
                        {entry.quantityBefore} → {entry.balanceAfter}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </Modal>
  );
};
