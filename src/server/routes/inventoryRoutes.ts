import express from 'express';
import { db, writeAuditLog } from '../db.ts';
import { requireAuth, requirePermission, type AuthenticatedRequest } from '../auth.ts';
import { evaluateAndDispatchCriticalAlerts } from '../criticalAlertService.ts';
import { HttpError, parseFiniteNumber, requireNonEmptyString, requirePlainObject } from '../httpUtils.ts';
import { genId, mapInventoryItemRow, mapStockMovementRow } from '../mappers.ts';
import {
  computeSignedStockDelta,
  generateUniqueInventorySku,
  inferReferenceType,
  validateInventoryItemInput,
  validateStockMovementInput,
} from '../../shared/inventoryModel.ts';
import type {
  BulkInventoryUpdatePayload,
  InventoryItem,
  StockMovement,
  StockMovementType,
  SupplierCsvImportPayload,
  SupplyCategory,
} from '../../shared/types.ts';

export const inventoryRouter = express.Router();

export function applyInventoryAdjustment(
  id: string,
  payload: {
    movementType?: StockMovementType;
    quantityDelta?: number;
    unitCost?: number;
    note?: string;
    reference?: string;
    referenceType?: StockMovement['referenceType'];
    occurredAt?: string;
    orderedAt?: string;
    expectedDeliveryAt?: string;
  },
  actorId: string,
  actorName: string,
) {
  const cleanId = requireNonEmptyString(id, 'Inventory item ID', 120);
  const existing = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(cleanId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    throw new HttpError(404, 'Inventory item not found.');
  }

  const resolvedMovementType: StockMovementType = (payload.movementType ||
    'adjustment') as StockMovementType;
  const validation = validateStockMovementInput({
    movementType: resolvedMovementType,
    quantityDelta: payload.quantityDelta,
  });
  if (!validation.valid) {
    throw new HttpError(400, validation.error);
  }

  const parsedDelta = Number(payload.quantityDelta);
  const signedDelta = computeSignedStockDelta(resolvedMovementType, parsedDelta);
  const qtyBefore = Number(existing.quantity_on_hand) || 0;
  const nextQty = Math.max(0, Number((qtyBefore + signedDelta).toFixed(2)));
  const now = new Date().toISOString();
  const effectiveTimestamp =
    typeof payload.occurredAt === 'string' && payload.occurredAt.trim()
      ? payload.occurredAt.trim().slice(0, 64)
      : now;
  const orderedAtStr =
    typeof payload.orderedAt === 'string' && payload.orderedAt.trim()
      ? payload.orderedAt.trim().slice(0, 64)
      : '';
  const expectedDeliveryAtStr =
    typeof payload.expectedDeliveryAt === 'string' && payload.expectedDeliveryAt.trim()
      ? payload.expectedDeliveryAt.trim().slice(0, 64)
      : '';
  const restockedAt =
    signedDelta > 0 && (resolvedMovementType === 'purchase' || resolvedMovementType === 'return')
      ? effectiveTimestamp
      : existing.last_restocked_at
        ? String(existing.last_restocked_at)
        : null;

  const hasCustomUnitCost =
    payload.unitCost !== undefined && payload.unitCost !== null && payload.unitCost !== ('' as unknown);
  const validatedCustomCost = hasCustomUnitCost
    ? Number(parseFiniteNumber(payload.unitCost, 'Unit cost', { min: 0, max: 1_000_000_000 }).toFixed(2))
    : undefined;
  const movementUnitCost = validatedCustomCost ?? (Number(existing.unit_cost) || 0);
  const nextItemUnitCost =
    validatedCustomCost !== undefined &&
    (resolvedMovementType === 'purchase' || resolvedMovementType === 'initial_stock')
      ? validatedCustomCost
      : Number(existing.unit_cost) || 0;

  const movementId = genId('mov');
  const resolvedRefType = payload.referenceType || inferReferenceType(resolvedMovementType);

  const run = db.transaction(() => {
    db.prepare(
      'UPDATE inventory_items SET quantity_on_hand = ?, unit_cost = ?, last_restocked_at = ?, updated_at = ? WHERE id = ?',
    ).run(nextQty, nextItemUnitCost, restockedAt, now, cleanId);
    db.prepare(`
      INSERT INTO stock_movements (
        id, inventory_item_id, item_name, movement_type, quantity_before, quantity_delta,
        balance_after, unit_cost_at_movement, reference_type, reference, performed_by_id,
        performed_by, note, occurred_at, ordered_at, expected_delivery_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      movementId,
      cleanId,
      String(existing.name),
      resolvedMovementType,
      qtyBefore,
      signedDelta,
      nextQty,
      movementUnitCost,
      resolvedRefType,
      typeof payload.reference === 'string' ? payload.reference.trim().slice(0, 120) : '',
      actorId,
      actorName,
      typeof payload.note === 'string' ? payload.note.trim().slice(0, 400) : '',
      effectiveTimestamp,
      orderedAtStr,
      expectedDeliveryAtStr,
      now,
    );
  });
  run();

  if (signedDelta < 0) {
    void evaluateAndDispatchCriticalAlerts({
      targetItemIds: [cleanId],
      actorId,
      actorName,
    }).catch(() => undefined);
  }

  const updatedRow = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(cleanId) as Record<
    string,
    unknown
  >;
  const movementRow = db.prepare('SELECT * FROM stock_movements WHERE id = ?').get(movementId) as Record<
    string,
    unknown
  >;

  return {
    id: cleanId,
    quantityOnHand: nextQty,
    lastRestockedAt: restockedAt,
    updatedAt: now,
    item: mapInventoryItemRow(updatedRow),
    movement: mapStockMovementRow(movementRow),
  };
}

inventoryRouter.get('/inventory', requireAuth, (_req, res) => {
  const supplyCategories: SupplyCategory[] = (
    db.prepare('SELECT * FROM supply_categories ORDER BY sort_order ASC, name ASC').all() as Array<
      Record<string, unknown>
    >
  ).map((sc) => ({
    id: String(sc.id),
    name: String(sc.name),
    description: String(sc.description || ''),
    defaultUnit: String(sc.default_unit || 'pc'),
    sortOrder: Number(sc.sort_order) || 0,
    isDemo: sc.is_demo === 1,
  }));

  const items = (
    db.prepare('SELECT * FROM inventory_items ORDER BY name ASC').all() as Array<
      Record<string, unknown>
    >
  ).map(mapInventoryItemRow);

  const stockMovements = (
    db.prepare('SELECT * FROM stock_movements ORDER BY created_at DESC LIMIT 200').all() as Array<
      Record<string, unknown>
    >
  ).map(mapStockMovementRow);

  res.json({
    items,
    stockMovements,
    supplyCategories,
    serverTime: new Date().toISOString(),
  });
});

inventoryRouter.post(
  '/inventory',
  requireAuth,
  requirePermission('modify_inventory', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const i = req.body as Partial<InventoryItem>;
    const validation = validateInventoryItemInput(i);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }
    const id = genId('inv');
    const now = new Date().toISOString();
    const initialQty = Math.max(0, Number(i.quantityOnHand ?? i.currentStock) || 0);
    const reorderLevel = Math.max(0, Number(i.reorderLevel ?? i.reorderThreshold) || 0);
    const minimumThreshold = Math.max(0, Number(i.minimumThreshold) || 0);
    const reorderQuantity =
      i.reorderQuantity !== undefined
        ? Math.max(0, Number(i.reorderQuantity) || 0)
        : Math.max(reorderLevel * 2, 0);
    const unitCost = Math.max(0, Number(i.unitCost) || 0);
    const itemName = i.name!.trim().slice(0, 160);

    const supplierDetails = i.supplierDetails ?? i.supplierInfo;
    const supplierName = (i.supplier ?? supplierDetails?.name ?? '').trim().slice(0, 140);
    const supplierContact = (i.supplierContact ?? supplierDetails?.contact ?? '').trim().slice(0, 140);
    const supplierSku = (i.supplierSku ?? supplierDetails?.supplierSku ?? '').trim().slice(0, 80);
    const leadTimeDays = Math.max(0, Number(i.leadTimeDays ?? supplierDetails?.leadTimeDays) || 0);

    const existingSkuRows = db
      .prepare('SELECT id, sku FROM inventory_items')
      .all() as Array<{ id: string; sku: string }>;
    const requestedSku = (i.sku || '').trim().slice(0, 80);
    if (requestedSku) {
      const duplicate = existingSkuRows.find(
        (row) => row.sku.trim().toUpperCase() === requestedSku.toUpperCase(),
      );
      if (duplicate) {
        return res.status(400).json({
          error: `SKU "${requestedSku}" is already assigned to another inventory item.`,
        });
      }
    }

    const finalSku =
      requestedSku ||
      generateUniqueInventorySku({
        categoryId: (i.categoryId || '').trim().slice(0, 80),
        categoryName: (i.category || 'Supplies').trim().slice(0, 80),
        supplier: supplierName,
        existingItems: existingSkuRows,
      }).sku;

    const run = db.transaction(() => {
      db.prepare(`
        INSERT INTO inventory_items (
          id, sku, barcode, name, category_id, category, item_type, unit, quantity_on_hand, reserved_quantity,
          reorder_level, minimum_threshold, reorder_quantity, unit_cost, supplier, supplier_contact, supplier_sku,
          lead_time_days, storage_location, last_restocked_at, is_demo, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
      `).run(
        id,
        finalSku,
        (i.barcode || '').trim().slice(0, 80),
        itemName,
        (i.categoryId || '').trim().slice(0, 80),
        (i.category || 'Supplies').trim().slice(0, 80),
        i.itemType === 'finished_product' ? 'finished_product' : 'consumable',
        i.unit!.trim().slice(0, 32),
        initialQty,
        Math.max(0, Number(i.reservedQuantity) || 0),
        reorderLevel,
        minimumThreshold,
        reorderQuantity,
        unitCost,
        supplierName,
        supplierContact,
        supplierSku,
        leadTimeDays,
        (i.storageLocation || '').trim().slice(0, 120),
        initialQty > 0 ? now : null,
        now,
        now,
      );

      if (initialQty > 0) {
        db.prepare(`
          INSERT INTO stock_movements (
            id, inventory_item_id, item_name, movement_type, quantity_before, quantity_delta,
            balance_after, unit_cost_at_movement, reference_type, reference, performed_by_id,
            performed_by, note, occurred_at, created_at
          ) VALUES (?, ?, ?, 'initial_stock', 0, ?, ?, ?, 'system', 'INIT', ?, ?, 'Initial opening stock balance', ?, ?)
        `).run(
          genId('mov'),
          id,
          itemName,
          initialQty,
          initialQty,
          unitCost,
          req.authUser!.id,
          req.authUser!.fullName,
          now,
          now,
        );
      }
    });
    run();

    const created = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(id) as Record<string, unknown>;
    return res.status(201).json(mapInventoryItemRow(created));
  },
);

inventoryRouter.patch(
  '/inventory/bulk',
  requireAuth,
  requirePermission('modify_inventory', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const body = (req.body || {}) as Partial<BulkInventoryUpdatePayload>;
    const rawIds = Array.isArray(body.ids) ? body.ids : [];
    const ids = Array.from(
      new Set(
        rawIds
          .filter((id): id is string => typeof id === 'string')
          .map((id) => id.trim())
          .filter(Boolean),
      ),
    );

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Select at least one inventory item to update.' });
    }
    if (ids.length > 500) {
      return res.status(400).json({ error: 'Cannot bulk-update more than 500 items at once.' });
    }

    const hasCategoryUpdate = body.categoryId !== undefined || body.category !== undefined;
    const hasSupplierUpdate =
      body.supplier !== undefined ||
      body.supplierContact !== undefined ||
      body.supplierSku !== undefined ||
      body.leadTimeDays !== undefined;

    if (!hasCategoryUpdate && !hasSupplierUpdate) {
      return res.status(400).json({
        error: 'Provide a supply category or supplier update to apply.',
      });
    }

    let resolvedCategoryId: string | undefined;
    let resolvedCategoryName: string | undefined;

    if (hasCategoryUpdate) {
      const incomingCatId =
        typeof body.categoryId === 'string' ? body.categoryId.trim() : '';
      const incomingCatName =
        typeof body.category === 'string' ? body.category.trim() : '';

      if (incomingCatId) {
        const catRow = db
          .prepare('SELECT id, name FROM supply_categories WHERE id = ?')
          .get(incomingCatId) as { id: string; name: string } | undefined;
        if (!catRow && !incomingCatName) {
          return res.status(400).json({ error: 'Selected supply category was not found.' });
        }
        resolvedCategoryId = catRow ? catRow.id : incomingCatId;
        resolvedCategoryName = incomingCatName || (catRow ? catRow.name : 'Supplies');
      } else {
        if (!incomingCatName) {
          return res.status(400).json({ error: 'Category name cannot be empty.' });
        }
        resolvedCategoryId = '';
        resolvedCategoryName = incomingCatName;
      }
    }

    const placeholders = ids.map(() => '?').join(', ');
    const existingRows = db
      .prepare(`SELECT * FROM inventory_items WHERE id IN (${placeholders})`)
      .all(...ids) as Array<Record<string, unknown>>;

    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'No matching inventory items found.' });
    }

    const now = new Date().toISOString();
    const incomingSupplier =
      body.supplier !== undefined ? String(body.supplier).trim() : undefined;
    const incomingSupplierContact =
      body.supplierContact !== undefined ? String(body.supplierContact).trim() : undefined;
    const incomingSupplierSku =
      body.supplierSku !== undefined ? String(body.supplierSku).trim() : undefined;
    const incomingLeadTime =
      body.leadTimeDays !== undefined && Number.isFinite(Number(body.leadTimeDays))
        ? Math.max(0, Math.round(Number(body.leadTimeDays)))
        : undefined;

    const updateStmt = db.prepare(`
      UPDATE inventory_items
      SET category_id = ?, category = ?, supplier = ?, supplier_contact = ?,
          supplier_sku = ?, lead_time_days = ?, updated_at = ?
      WHERE id = ?
    `);

    const run = db.transaction(() => {
      for (const existing of existingRows) {
        const nextCategoryId = hasCategoryUpdate
          ? (resolvedCategoryId ?? '')
          : String(existing.category_id || '');
        const nextCategory = hasCategoryUpdate
          ? (resolvedCategoryName ?? String(existing.category || 'Supplies'))
          : String(existing.category || 'Supplies');

        const existingSupplier = String(existing.supplier || '');
        const nextSupplier =
          incomingSupplier !== undefined ? incomingSupplier : existingSupplier;
        const supplierChanged =
          incomingSupplier !== undefined &&
          incomingSupplier.toLowerCase() !== existingSupplier.toLowerCase();

        const nextSupplierContact =
          incomingSupplierContact !== undefined
            ? incomingSupplierContact
            : supplierChanged
              ? ''
              : String(existing.supplier_contact || '');
        const nextSupplierSku =
          incomingSupplierSku !== undefined
            ? incomingSupplierSku
            : supplierChanged
              ? ''
              : String(existing.supplier_sku || '');
        const nextLeadTime =
          incomingLeadTime !== undefined
            ? incomingLeadTime
            : supplierChanged
              ? 0
              : Number(existing.lead_time_days) || 0;

        updateStmt.run(
          nextCategoryId,
          nextCategory,
          nextSupplier,
          nextSupplierContact,
          nextSupplierSku,
          nextLeadTime,
          now,
          String(existing.id),
        );
      }

      const changedParts: string[] = [];
      if (hasCategoryUpdate && resolvedCategoryName) {
        changedParts.push(`category → ${resolvedCategoryName}`);
      }
      if (incomingSupplier !== undefined) {
        changedParts.push(`supplier → ${incomingSupplier || 'Unassigned'}`);
      }
      writeAuditLog(
        req.authUser!.id,
        req.authUser!.fullName,
        'INVENTORY_BULK_UPDATED',
        'inventory_item',
        ids.slice(0, 5).join(','),
        `Bulk updated ${existingRows.length} item(s) (${changedParts.join(', ')})`,
      );
    });
    run();

    const updatedRows = db
      .prepare(`SELECT * FROM inventory_items WHERE id IN (${placeholders}) ORDER BY name ASC`)
      .all(...ids) as Array<Record<string, unknown>>;

    return res.json({
      items: updatedRows.map(mapInventoryItemRow),
      updatedCount: updatedRows.length,
    });
  },
);

inventoryRouter.post(
  '/inventory/supplier-import',
  requireAuth,
  requirePermission('modify_inventory', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const body = (req.body || {}) as Partial<SupplierCsvImportPayload>;
    const rawMappings = Array.isArray(body.mappings) ? body.mappings : [];

    if (rawMappings.length === 0) {
      return res.status(400).json({ error: 'Provide at least one supplier mapping to apply.' });
    }
    if (rawMappings.length > 500) {
      return res.status(400).json({ error: 'Cannot apply more than 500 supplier mappings at once.' });
    }

    const sanitizedMappings = rawMappings
      .filter(
        (m): m is NonNullable<typeof m> =>
          Boolean(m) && typeof m.inventoryItemId === 'string' && m.inventoryItemId.trim().length > 0,
      )
      .map((m) => ({
        inventoryItemId: m.inventoryItemId.trim(),
        supplier:
          typeof m.supplier === 'string' ? m.supplier.trim().slice(0, 160) : undefined,
        supplierContact:
          typeof m.supplierContact === 'string'
            ? m.supplierContact.trim().slice(0, 160)
            : undefined,
        supplierSku:
          typeof m.supplierSku === 'string'
            ? m.supplierSku.trim().slice(0, 80)
            : undefined,
        leadTimeDays:
          m.leadTimeDays !== undefined && Number.isFinite(Number(m.leadTimeDays))
            ? Math.max(0, Math.min(365, Math.round(Number(m.leadTimeDays))))
            : undefined,
        unitCost:
          m.unitCost !== undefined && Number.isFinite(Number(m.unitCost))
            ? Math.max(0, Number(Number(m.unitCost).toFixed(2)))
            : undefined,
      }));

    if (sanitizedMappings.length === 0) {
      return res.status(400).json({ error: 'No valid inventory item IDs were provided.' });
    }

    const now = new Date().toISOString();
    const selectStmt = db.prepare('SELECT * FROM inventory_items WHERE id = ?');
    const updateStmt = db.prepare(`
      UPDATE inventory_items
      SET supplier = ?, supplier_contact = ?, supplier_sku = ?, lead_time_days = ?, unit_cost = ?, updated_at = ?
      WHERE id = ?
    `);

    const updatedIds: string[] = [];

    const run = db.transaction(() => {
      for (const mapping of sanitizedMappings) {
        const existing = selectStmt.get(mapping.inventoryItemId) as
          | Record<string, unknown>
          | undefined;
        if (!existing) continue;

        const nextSupplier =
          mapping.supplier !== undefined && mapping.supplier.length > 0
            ? mapping.supplier
            : String(existing.supplier || '');
        const nextContact =
          mapping.supplierContact !== undefined && mapping.supplierContact.length > 0
            ? mapping.supplierContact
            : String(existing.supplier_contact || '');
        const nextVendorSku =
          mapping.supplierSku !== undefined && mapping.supplierSku.length > 0
            ? mapping.supplierSku
            : String(existing.supplier_sku || '');
        const nextLeadTime =
          mapping.leadTimeDays !== undefined
            ? mapping.leadTimeDays
            : Number(existing.lead_time_days) || 0;
        const nextUnitCost =
          mapping.unitCost !== undefined
            ? mapping.unitCost
            : Number(existing.unit_cost) || 0;

        updateStmt.run(
          nextSupplier,
          nextContact,
          nextVendorSku,
          nextLeadTime,
          nextUnitCost,
          now,
          mapping.inventoryItemId,
        );
        updatedIds.push(mapping.inventoryItemId);
      }

      if (updatedIds.length > 0) {
        const safeFilename =
          typeof body.sourceFilename === 'string'
            ? body.sourceFilename.replace(/[^\w.\- ]+/g, '').slice(0, 80)
            : '';
        writeAuditLog(
          req.authUser!.id,
          req.authUser!.fullName,
          'SUPPLIER_CSV_IMPORTED',
          'inventory_item',
          updatedIds.slice(0, 5).join(','),
          `Mapped suppliers${safeFilename ? ` from ${safeFilename}` : ''} onto ${updatedIds.length} inventory item(s)`,
        );
      }
    });
    run();

    if (updatedIds.length === 0) {
      return res.status(404).json({ error: 'No matching inventory items found to update.' });
    }

    const uniqueIds = Array.from(new Set(updatedIds));
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const updatedRows = db
      .prepare(`SELECT * FROM inventory_items WHERE id IN (${placeholders}) ORDER BY name ASC`)
      .all(...uniqueIds) as Array<Record<string, unknown>>;

    return res.json({
      items: updatedRows.map(mapInventoryItemRow),
      updatedCount: updatedRows.length,
    });
  },
);

inventoryRouter.patch(
  '/inventory/:id',
  requireAuth,
  requirePermission('modify_inventory', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Inventory item not found.' });
    }
    const patch = requirePlainObject(req.body, 'Inventory update payload') as Partial<InventoryItem>;
    const now = new Date().toISOString();

    if (patch.name !== undefined && (typeof patch.name !== 'string' || !patch.name.trim())) {
      return res.status(400).json({ error: 'Item name cannot be empty.' });
    }
    if (patch.unit !== undefined && (typeof patch.unit !== 'string' || !patch.unit.trim())) {
      return res.status(400).json({ error: 'Stock unit cannot be empty.' });
    }

    const patchDetails = patch.supplierDetails ?? patch.supplierInfo;
    const nextSupplier =
      patch.supplier !== undefined
        ? String(patch.supplier).trim().slice(0, 160)
        : patchDetails?.name !== undefined
          ? String(patchDetails.name).trim().slice(0, 160)
          : String(existing.supplier || '');
    const nextSupplierContact =
      patch.supplierContact !== undefined
        ? String(patch.supplierContact).trim().slice(0, 160)
        : patchDetails?.contact !== undefined
          ? String(patchDetails.contact).trim().slice(0, 160)
          : String(existing.supplier_contact || '');
    const nextSupplierSku =
      patch.supplierSku !== undefined
        ? String(patch.supplierSku).trim().slice(0, 80)
        : patchDetails?.supplierSku !== undefined
          ? String(patchDetails.supplierSku).trim().slice(0, 80)
          : String(existing.supplier_sku || '');

    const rawLeadTime = patch.leadTimeDays ?? patchDetails?.leadTimeDays;
    const nextLeadTime =
      rawLeadTime !== undefined
        ? parseFiniteNumber(rawLeadTime, 'Lead time days', { min: 0, max: 3650, integer: true })
        : Number(existing.lead_time_days) || 0;

    const patchReorder = patch.reorderLevel ?? patch.reorderThreshold;

    const nextReservedQty =
      patch.reservedQuantity !== undefined
        ? parseFiniteNumber(patch.reservedQuantity, 'Reserved quantity', { min: 0, max: 1_000_000_000 })
        : Number(existing.reserved_quantity) || 0;
    const nextReorderLevel =
      patchReorder !== undefined
        ? parseFiniteNumber(patchReorder, 'Reorder level', { min: 0, max: 1_000_000_000 })
        : Number(existing.reorder_level) || 0;
    const nextMinThreshold =
      patch.minimumThreshold !== undefined
        ? parseFiniteNumber(patch.minimumThreshold, 'Minimum threshold', { min: 0, max: 1_000_000_000 })
        : Number(existing.minimum_threshold) || 0;
    const nextReorderQty =
      patch.reorderQuantity !== undefined
        ? parseFiniteNumber(patch.reorderQuantity, 'Reorder quantity', { min: 0, max: 1_000_000_000 })
        : Number(existing.reorder_quantity) || 0;
    const nextUnitCost =
      patch.unitCost !== undefined
        ? parseFiniteNumber(patch.unitCost, 'Unit cost', { min: 0, max: 1_000_000_000 })
        : Number(existing.unit_cost) || 0;

    let nextSku = String(existing.sku);
    if (patch.sku !== undefined) {
      const trimmedSku = String(patch.sku).trim();
      if (!trimmedSku) {
        return res.status(400).json({ error: 'SKU cannot be empty.' });
      }
      const duplicate = db
        .prepare('SELECT id FROM inventory_items WHERE LOWER(sku) = LOWER(?) AND id != ?')
        .get(trimmedSku, id) as { id: string } | undefined;
      if (duplicate) {
        return res.status(400).json({
          error: `SKU "${trimmedSku}" is already assigned to another inventory item.`,
        });
      }
      nextSku = trimmedSku;
    }

    db.prepare(`
      UPDATE inventory_items
      SET sku = ?, barcode = ?, name = ?, category_id = ?, category = ?, item_type = ?, unit = ?,
          reserved_quantity = ?, reorder_level = ?, minimum_threshold = ?, reorder_quantity = ?, unit_cost = ?,
          supplier = ?, supplier_contact = ?, supplier_sku = ?, lead_time_days = ?,
          storage_location = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextSku,
      patch.barcode !== undefined ? String(patch.barcode).trim().slice(0, 120) : String(existing.barcode || ''),
      patch.name !== undefined ? String(patch.name).trim().slice(0, 160) : String(existing.name),
      patch.categoryId !== undefined
        ? String(patch.categoryId).trim().slice(0, 80)
        : String(existing.category_id || ''),
      patch.category !== undefined ? String(patch.category).trim().slice(0, 80) : String(existing.category),
      patch.itemType === 'finished_product' || patch.itemType === 'consumable'
        ? patch.itemType
        : String(existing.item_type),
      patch.unit !== undefined ? String(patch.unit).trim().slice(0, 40) : String(existing.unit),
      nextReservedQty,
      nextReorderLevel,
      nextMinThreshold,
      nextReorderQty,
      nextUnitCost,
      nextSupplier,
      nextSupplierContact,
      nextSupplierSku,
      nextLeadTime,
      patch.storageLocation !== undefined
        ? String(patch.storageLocation).trim().slice(0, 120)
        : String(existing.storage_location || ''),
      now,
      id,
    );

    const updated = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(id) as Record<string, unknown>;
    void evaluateAndDispatchCriticalAlerts({
      targetItemIds: [id],
      actorId: req.authUser!.id,
      actorName: req.authUser!.fullName,
    }).catch(() => undefined);
    return res.json(mapInventoryItemRow(updated));
  },
);

inventoryRouter.delete(
  '/inventory/:id',
  requireAuth,
  requirePermission('modify_inventory', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT id, name, sku, quantity_on_hand FROM inventory_items WHERE id = ?').get(id) as
      | { id: string; name: string; sku: string; quantity_on_hand: number }
      | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Inventory item not found.' });
    }

    const run = db.transaction(() => {
      db.prepare('DELETE FROM stock_movements WHERE inventory_item_id = ?').run(id);
      db.prepare('DELETE FROM inventory_items WHERE id = ?').run(id);
      writeAuditLog(
        req.authUser!.id,
        req.authUser!.fullName,
        'INVENTORY_ITEM_DELETED',
        'inventory_item',
        id,
        `Deleted inventory item ${existing.name} (${existing.sku}) with stock ${existing.quantity_on_hand}`,
      );
    });
    run();

    return res.json({ ok: true, id });
  },
);

inventoryRouter.post(
  '/inventory/:id/adjust',
  requireAuth,
  requirePermission('modify_inventory', []),
  (req: AuthenticatedRequest, res) => {
    const result = applyInventoryAdjustment(
      String(req.params.id),
      req.body || {},
      req.authUser!.id,
      req.authUser!.fullName,
    );
    res.json(result);
  },
);
