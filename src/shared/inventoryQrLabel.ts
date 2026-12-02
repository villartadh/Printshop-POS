import type { InventoryItem } from '../types/inventory.ts';
import { extractSupplierInfo } from './inventoryModel.ts';

export type QrPayloadMode = 'warehouse_json' | 'compact_sku';
export type InventoryLabelCodeSource = 'sku' | 'barcode' | 'supplier_sku';

export interface InventoryLabelDetails {
  sku: string;
  name: string;
  category: string;
  unit: string;
  storageLocation: string;
  supplierName: string;
  supplierSku: string;
  barcode: string;
  quantityOnHand: number;
  reorderLevel: number;
  minimumThreshold: number;
  unitCost: number;
}

export function resolveInventoryLabelCode(
  item: InventoryItem,
  source: InventoryLabelCodeSource = 'sku',
): string {
  if (source === 'barcode') {
    return (item.barcode || '').trim() || item.sku;
  }
  if (source === 'supplier_sku') {
    const sup = extractSupplierInfo(item);
    return (sup.supplierSku || '').trim() || item.sku;
  }
  return item.sku;
}

export function formatInventoryLabelDetails(
  item: InventoryItem,
): InventoryLabelDetails {
  const sup = extractSupplierInfo(item);
  return {
    sku: item.sku,
    name: item.name,
    category: item.category || 'Supplies',
    unit: item.unit || 'pcs',
    storageLocation: (item.storageLocation || '').trim(),
    supplierName: (sup.name || '').trim(),
    supplierSku: (sup.supplierSku || '').trim(),
    barcode: (item.barcode || '').trim(),
    quantityOnHand: Number(item.currentStock ?? item.quantityOnHand) || 0,
    reorderLevel: Number(item.reorderThreshold ?? item.reorderLevel) || 0,
    minimumThreshold: Math.max(0, Number(item.minimumThreshold) || 0),
    unitCost: Number(item.unitCost) || 0,
  };
}

export function buildInventoryQrPayload(
  item: InventoryItem,
  options?: {
    mode?: QrPayloadMode;
    source?: InventoryLabelCodeSource;
    includeStockDetails?: boolean;
  },
): string {
  const mode = options?.mode ?? 'warehouse_json';
  const source = options?.source ?? 'sku';
  const primaryCode = resolveInventoryLabelCode(item, source);

  if (mode === 'compact_sku') {
    return primaryCode;
  }

  const details = formatInventoryLabelDetails(item);
  const payload: Record<string, string | number> = {
    sku: details.sku,
    name: details.name,
    category: details.category,
    unit: details.unit,
  };

  if (details.barcode) {
    payload.barcode = details.barcode;
  } else if (primaryCode && primaryCode !== details.sku) {
    payload.barcode = primaryCode;
  }

  if (details.supplierSku) {
    payload.supplierSku = details.supplierSku;
  }
  if (details.storageLocation) {
    payload.location = details.storageLocation;
  }
  if (details.supplierName) {
    payload.supplier = details.supplierName;
  }
  if (options?.includeStockDetails) {
    payload.onHand = details.quantityOnHand;
    payload.reorder = details.reorderLevel;
  }

  return JSON.stringify(payload);
}
