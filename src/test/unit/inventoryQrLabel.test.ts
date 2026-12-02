import { describe, expect, it } from 'vitest';
import {
  buildInventoryQrPayload,
  formatInventoryLabelDetails,
  resolveInventoryLabelCode,
} from '../../shared/inventoryQrLabel.ts';
import { matchInventoryItemFromScan } from '../../shared/barcodeScannerMatch.ts';
import { DEMO_INVENTORY } from '../../shared/defaults.ts';

describe('inventoryQrLabel', () => {
  it('builds structured warehouse JSON QR payloads containing SKU and product details that scan back cleanly', () => {
    const target = DEMO_INVENTORY[0];
    const qrPayload = buildInventoryQrPayload(target, {
      mode: 'warehouse_json',
      source: 'sku',
      includeStockDetails: true,
    });

    const parsed = JSON.parse(qrPayload) as Record<string, unknown>;
    expect(parsed.sku).toBe(target.sku);
    expect(parsed.name).toBe(target.name);
    expect(parsed.category).toBe(target.category);
    expect(parsed.unit).toBe(target.unit);
    expect(parsed.onHand).toBe(target.quantityOnHand);
    expect(parsed.reorder).toBe(target.reorderLevel);

    // Must round-trip back to the exact item via the POS/Warehouse scanner matcher
    const matched = matchInventoryItemFromScan(qrPayload, DEMO_INVENTORY);
    expect(matched.item?.id).toBe(target.id);
    expect(matched.matchedBy).not.toBeNull();
  });

  it('supports compact SKU/code mode and extracts normalized label details', () => {
    const target = DEMO_INVENTORY[1] ?? DEMO_INVENTORY[0];
    expect(
      buildInventoryQrPayload(target, { mode: 'compact_sku', source: 'sku' }),
    ).toBe(target.sku);

    expect(resolveInventoryLabelCode({ ...target, barcode: '4801234567890' }, 'barcode')).toBe(
      '4801234567890',
    );
    expect(resolveInventoryLabelCode({ ...target, barcode: '' }, 'barcode')).toBe(target.sku);

    const details = formatInventoryLabelDetails(target);
    expect(details.sku).toBe(target.sku);
    expect(details.name).toBe(target.name);
    expect(details.category).toBeTruthy();
    expect(details.unit).toBeTruthy();
  });
});
