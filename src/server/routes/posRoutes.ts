import express from 'express';
import { db, writeAuditLog } from '../db.ts';
import {
  requireAuth,
  requirePermission,
  userHasPermission,
  type AuthenticatedRequest,
} from '../auth.ts';
import { evaluateAndDispatchCriticalAlerts } from '../criticalAlertService.ts';
import {
  HttpError,
  optionalString,
  parseFiniteNumber,
  requireNonEmptyString,
  requirePlainObject,
} from '../httpUtils.ts';
import {
  genId,
  mapPrintJobRow,
  mapTransactionRow,
  parseJsonSafe,
  safeFinite,
} from '../mappers.ts';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import {
  LOYALTY_REDEEM_VALUE_PER_POINT,
  buildCustomerReference,
  calculateCartItemTotals,
  calculateLoyaltyPoints,
  calculateLoyaltyRedemption,
  calculateOrderTotals,
  roundAmount,
} from '../../shared/pricingEngine.ts';
import { isSafeEntityId } from '../../shared/security.ts';
import type {
  CartItem,
  Customer,
  CustomerGroup,
  ExpenseRecord,
  PrintJob,
  PrintService,
  ServiceCategory,
  TaxAndCurrencyConfig,
  Transaction,
  UserAccount,
} from '../../shared/types.ts';

export const posRouter = express.Router();

const ALLOWED_TRANSACTION_TYPES = new Set(['sale', 'quotation', 'held']);
const ALLOWED_PAYMENT_STATUSES = new Set(['paid', 'partial', 'unpaid', 'voided', 'refunded']);
const ALLOWED_CUSTOMER_GROUPS = new Set<CustomerGroup>([
  'regular',
  'vip',
  'corporate',
  'student',
  'reseller',
]);
const ALLOWED_EXPENSE_CATEGORIES = new Set<ExpenseRecord['category']>([
  'electricity',
  'ink_toner',
  'printing_materials',
  'maintenance',
  'equipment',
  'labor',
  'rent',
  'other',
]);
const ALLOWED_PRODUCTION_STATUSES = new Set([
  'quotation',
  'awaiting_approval',
  'pending',
  'in_production',
  'quality_checking',
  'ready_for_pickup',
  'completed',
  'cancelled',
]);

export function transactionHasDiscounts(payload: Partial<Transaction> | null | undefined): boolean {
  if (!payload) return false;
  if (
    safeFinite(payload.orderDiscountAmount, 0) > 0 ||
    (payload.orderDiscountType &&
      payload.orderDiscountType !== 'none' &&
      safeFinite(payload.orderDiscountValue, 0) > 0)
  ) {
    return true;
  }
  if (!Array.isArray(payload.items)) return false;
  return payload.items.some(
    (i) =>
      safeFinite(i?.lineDiscount, 0) > 0 ||
      (i?.discountType && i.discountType !== 'none' && safeFinite(i.discountValue, 0) > 0),
  );
}

export function applyTransactionCreation(
  payload: Transaction,
  actorId: string,
  actorName: string,
  actorUser?: UserAccount,
): { transaction: Transaction; duplicate: boolean } {
  if (!payload || typeof payload !== 'object') {
    throw new HttpError(400, 'Transaction payload is required.');
  }
  const clientMutationId = requireNonEmptyString(payload.clientMutationId, 'clientMutationId', 120);
  if (!ALLOWED_TRANSACTION_TYPES.has(payload.type)) {
    throw new HttpError(400, 'Invalid transaction type.');
  }
  if (!ALLOWED_PAYMENT_STATUSES.has(payload.paymentStatus)) {
    throw new HttpError(400, 'Invalid payment status.');
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw new HttpError(400, 'At least one transaction line item is required.');
  }

  const existing = db
    .prepare('SELECT * FROM transactions WHERE client_mutation_id = ?')
    .get(clientMutationId) as Record<string, unknown> | undefined;

  if (existing) {
    return { transaction: mapTransactionRow(existing), duplicate: true };
  }

  const orderDiscountType =
    payload.orderDiscountType === 'percent' || payload.orderDiscountType === 'fixed'
      ? payload.orderDiscountType
      : 'none';
  const orderDiscountValue = parseFiniteNumber(payload.orderDiscountValue, 'Order discount value', {
    min: 0,
    max: orderDiscountType === 'percent' ? 100 : 1_000_000_000,
    fallback: 0,
  });

  const safePayments = Array.isArray(payload.payments)
    ? payload.payments.map((p) => {
        const amt = parseFiniteNumber(p?.amount, 'Payment amount', {
          min: 0,
          max: 1_000_000_000,
          fallback: 0,
        });
        return {
          ...p,
          amount: Number(amt.toFixed(2)),
        };
      })
    : [];

  const rawLoyaltyRedeemed: unknown = payload.loyaltyPointsRedeemed;
  if (
    rawLoyaltyRedeemed !== undefined &&
    rawLoyaltyRedeemed !== null &&
    rawLoyaltyRedeemed !== '' &&
    !Number.isInteger(Number(rawLoyaltyRedeemed))
  ) {
    throw new HttpError(400, 'Loyalty points redeemed must be a whole number.');
  }
  const requestedPointsRedeemed = parseFiniteNumber(
    rawLoyaltyRedeemed,
    'Loyalty points redeemed',
    { min: 0, max: 1_000_000, integer: true, fallback: 0 },
  );
  parseFiniteNumber(payload.totalAmount, 'Total amount', { min: 0, fallback: 0 });
  const rawAmountPaid = parseFiniteNumber(payload.amountPaid, 'Amount paid', { min: 0, fallback: 0 });
  parseFiniteNumber(payload.changeAmount, 'Change amount', { min: 0, fallback: 0 });
  parseFiniteNumber(payload.balanceDue, 'Balance due', { min: 0, fallback: 0 });

  const sumPayments = Number(
    safePayments
      .reduce((s, p) => s + Math.max(0, safeFinite(p?.amount, 0)), 0)
      .toFixed(2),
  );
  const nonCashPaymentsTotal = Number(
    safePayments
      .filter((p) => p && p.methodType !== 'cash')
      .reduce((s, p) => s + Math.max(0, safeFinite(p.amount, 0)), 0)
      .toFixed(2),
  );
  const hasPayments = safePayments.length > 0;

  const rawTxId = typeof payload.id === 'string' && payload.id.trim() ? payload.id.trim() : '';
  if (rawTxId && !isSafeEntityId(rawTxId)) {
    throw new HttpError(400, 'Invalid transaction ID format.');
  }
  const txId = rawTxId || genId('txn');
  const receiptNumber =
    (typeof payload.receiptNumber === 'string' && payload.receiptNumber.trim()) ||
    `${payload.type === 'quotation' ? 'QT' : payload.type === 'held' ? 'HLD' : 'OR'}-${new Date()
      .toISOString()
      .slice(2, 10)
      .replace(/-/g, '')}-${Math.floor(100000 + Math.random() * 900000)}`;
  let now = new Date().toISOString();
  if (typeof payload.createdAt === 'string' && payload.createdAt.trim()) {
    const parsedCreatedMs = Date.parse(payload.createdAt.trim());
    if (!Number.isFinite(parsedCreatedMs)) {
      throw new HttpError(400, 'Invalid transaction createdAt timestamp.');
    }
    now = new Date(parsedCreatedMs).toISOString();
  }

  const requestedCustomerId =
    optionalString(payload.customerId, 120) ||
    optionalString(payload.customerReference?.customerId, 120) ||
    null;
  const requestedCustomerName =
    optionalString(payload.customerName, 160) ||
    optionalString(payload.customerReference?.name, 160) ||
    'Walk-in Customer';
  const requestedRefCode = optionalString(payload.customerReference?.referenceCode, 80);

  const custRecord = requestedCustomerId
    ? (db
        .prepare('SELECT id, name, phone, email, customer_group, loyalty_points FROM customers WHERE id = ?')
        .get(requestedCustomerId) as
        | {
            id: string;
            name: string;
            phone: string;
            email: string;
            customer_group: CustomerGroup;
            loyalty_points: number;
          }
        | undefined)
    : undefined;

  if (requestedPointsRedeemed > 0) {
    if (payload.type !== 'sale') {
      throw new HttpError(400, 'Loyalty points can only be redeemed on sale transactions.');
    }
    if (!custRecord) {
      throw new HttpError(400, 'A registered customer account is required to redeem loyalty points.');
    }
  }

  const customerReference = buildCustomerReference(
    custRecord
      ? {
          id: custRecord.id,
          name: custRecord.name,
          phone: custRecord.phone,
          email: custRecord.email,
          group: custRecord.customer_group,
        }
      : null,
    requestedCustomerId,
    requestedCustomerName,
    requestedRefCode,
  );
  const resolvedCustomerId = customerReference.customerId;
  const resolvedCustomerName = customerReference.name;

  const settingsRow = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get('app_settings') as
    | { value_json: string }
    | undefined;
  const parsedSettings = parseJsonSafe<{ taxAndCurrency?: TaxAndCurrencyConfig }>(
    settingsRow?.value_json,
    {},
  );
  const taxCurrency: TaxAndCurrencyConfig = {
    ...DEFAULT_SETTINGS.taxAndCurrency,
    ...(parsedSettings?.taxAndCurrency && typeof parsedSettings.taxAndCurrency === 'object'
      ? parsedSettings.taxAndCurrency
      : {}),
  };

  // Validate and normalize every line item server-side so tampered discounts/subtotals cannot bypass totals.
  const normalizedItems: CartItem[] = payload.items.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new HttpError(400, `Line item #${idx + 1} is invalid.`);
    }
    const unitPrice = parseFiniteNumber(item.unitPrice, `Item #${idx + 1} unitPrice`, {
      min: 0,
      max: 1_000_000_000,
    });
    const effectiveQuantity = parseFiniteNumber(
      item.effectiveQuantity,
      `Item #${idx + 1} effectiveQuantity`,
      { min: 0.0001, max: 1_000_000 },
    );
    const minLineSubtotal = roundAmount(unitPrice * effectiveQuantity, taxCurrency);
    const rawLineSubtotal =
      item.lineSubtotal !== undefined && item.lineSubtotal !== null
        ? parseFiniteNumber(item.lineSubtotal, `Item #${idx + 1} lineSubtotal`, {
            min: 0,
            max: 1_000_000_000,
          })
        : minLineSubtotal;
    const lineSubtotal =
      item.pricingMethod === 'formula'
        ? roundAmount(rawLineSubtotal, taxCurrency)
        : Math.max(minLineSubtotal, roundAmount(rawLineSubtotal, taxCurrency));

    const discountType: CartItem['discountType'] =
      item.discountType === 'percent' || item.discountType === 'fixed'
        ? item.discountType
        : 'none';
    const discountValue = parseFiniteNumber(item.discountValue, `Item #${idx + 1} discountValue`, {
      min: 0,
      max: discountType === 'percent' ? 100 : 1_000_000_000,
      fallback: 0,
    });
    const baseItem = {
      ...item,
      unitPrice,
      effectiveQuantity,
      lineSubtotal,
      discountType,
      discountValue,
    };
    const itemTotals = calculateCartItemTotals(baseItem, taxCurrency);
    return {
      ...baseItem,
      lineDiscount: itemTotals.lineDiscount,
      lineTotal: itemTotals.lineTotal,
    };
  });

  const dbServiceRows = db
    .prepare('SELECT id, category_id, consumables_json FROM services')
    .all() as Array<{
    id: string;
    category_id: string;
    consumables_json: string;
  }>;
  const serviceConsumablesById = new Map<string, CartItem['consumables']>();
  const dbServices = dbServiceRows.map((r) => {
    const parsedConsumables = parseJsonSafe<CartItem['consumables']>(r.consumables_json, []);
    serviceConsumablesById.set(
      r.id,
      Array.isArray(parsedConsumables) ? parsedConsumables : [],
    );
    return { id: r.id, categoryId: r.category_id } as PrintService;
  });

  // Restore catalog service consumable bindings server-side so tampered clients cannot skip stock deductions.
  const securedItems: CartItem[] = normalizedItems.map((item) => {
    if (!item.isCustomItem && typeof item.serviceId === 'string') {
      const catalogConsumables = serviceConsumablesById.get(item.serviceId);
      if (catalogConsumables && catalogConsumables.length > 0) {
        return { ...item, consumables: catalogConsumables };
      }
    }
    return item;
  });

  const dbCategories = (
    db.prepare('SELECT id, name, sort_order FROM categories').all() as Array<{
      id: string;
      name: string;
      sort_order: number;
    }>
  ).map((r) => ({ id: r.id, name: r.name, sortOrder: r.sort_order }) as ServiceCategory);

  const serverOrderTotals = calculateOrderTotals(
    securedItems,
    orderDiscountType,
    orderDiscountValue,
    taxCurrency,
    {
      regionId: payload.taxRegionId !== undefined ? payload.taxRegionId : undefined,
      services: dbServices,
      categories: dbCategories,
    },
  );

  const subtotal = serverOrderTotals.subtotal;
  const itemDiscountsTotal = serverOrderTotals.itemDiscountsTotal;
  const orderDiscountAmount = serverOrderTotals.orderDiscountAmount;
  const resolvedTaxAmount = serverOrderTotals.taxAmount;
  const resolvedTaxRegionId = serverOrderTotals.taxRegionId;
  const resolvedTaxRegionName = serverOrderTotals.taxRegionName;
  const resolvedTaxRatePercent = serverOrderTotals.effectiveTaxRatePercent;
  const resolvedTaxBreakdown = serverOrderTotals.taxBreakdown;
  const computedPreLoyalty = serverOrderTotals.totalAmount;
  let totalAmount = serverOrderTotals.totalAmount;

  let loyaltyPointsRedeemed = 0;
  let loyaltyDiscountAmount = 0;
  let amountPaid = 0;
  let changeAmount = 0;
  let balanceDue = 0;
  let paymentStatus: Transaction['paymentStatus'] = 'unpaid';
  let loyaltyPointsEarned = 0;

  const runAtomic = db.transaction(() => {
    if (requestedPointsRedeemed > 0 && resolvedCustomerId) {
      const freshCust = db
        .prepare('SELECT loyalty_points FROM customers WHERE id = ?')
        .get(resolvedCustomerId) as { loyalty_points: number } | undefined;
      const availablePoints = Math.max(0, Math.floor(safeFinite(freshCust?.loyalty_points, 0)));
      if (requestedPointsRedeemed > availablePoints) {
        throw new HttpError(
          400,
          `Insufficient loyalty points. Available: ${availablePoints}, requested: ${requestedPointsRedeemed}.`,
        );
      }
      if (requestedPointsRedeemed * LOYALTY_REDEEM_VALUE_PER_POINT > computedPreLoyalty + 0.01) {
        throw new HttpError(400, 'Redeemed loyalty points cannot exceed the order total.');
      }
      const redemption = calculateLoyaltyRedemption(
        computedPreLoyalty,
        availablePoints,
        requestedPointsRedeemed,
        { transactionType: payload.type, hasCustomer: true },
      );
      loyaltyPointsRedeemed = redemption.pointsRedeemed;
      loyaltyDiscountAmount = redemption.discountAmount;
      totalAmount = redemption.finalTotalAmount;
    }

    if (payload.type === 'sale') {
      if (nonCashPaymentsTotal > totalAmount + 0.01) {
        throw new HttpError(400, 'Non-cash payment tenders cannot exceed the transaction total.');
      }
      const tendered = hasPayments ? sumPayments : rawAmountPaid;
      amountPaid = Number(Math.min(totalAmount, tendered).toFixed(2));
      changeAmount = Math.max(0, Number((tendered - totalAmount).toFixed(2)));
      balanceDue = Math.max(0, Number((totalAmount - amountPaid).toFixed(2)));
      if (balanceDue <= 0.005) {
        paymentStatus = 'paid';
      } else if (amountPaid > 0) {
        paymentStatus = 'partial';
      } else {
        paymentStatus = 'unpaid';
      }
    } else {
      amountPaid = 0;
      changeAmount = 0;
      balanceDue = totalAmount;
      paymentStatus = 'unpaid';
    }

    loyaltyPointsEarned = calculateLoyaltyPoints(totalAmount, {
      transactionType: payload.type,
      hasCustomer: Boolean(resolvedCustomerId),
    });

    if (payload.shiftId) {
      const targetShift = db
        .prepare('SELECT id, cashier_id, status FROM cashier_shifts WHERE id = ?')
        .get(payload.shiftId) as { id: string; cashier_id: string; status: string } | undefined;
      if (targetShift && targetShift.status === 'open' && targetShift.cashier_id !== actorId) {
        const isPrivileged =
          actorUser?.role === 'admin' ||
          actorUser?.role === 'manager' ||
          userHasPermission(actorUser, 'manage_users');
        if (!isPrivileged) {
          throw new HttpError(403, 'Cannot record transactions under another cashier’s open shift.');
        }
      }
    }

    db.prepare(`
      INSERT INTO transactions (
        id, receipt_number, client_mutation_id, type, customer_id, customer_name,
        customer_reference_json, loyalty_points_earned, loyalty_points_redeemed, loyalty_discount_amount, cashier_id,
        cashier_name, shift_id, items_json, subtotal, item_discounts_total, order_discount_type,
        order_discount_value, order_discount_amount, tax_amount, tax_region_id, tax_region_name,
        tax_rate_percent, tax_breakdown_json, total_amount, amount_paid,
        change_amount, balance_due, payment_status, payments_json, notes, sync_status, is_demo, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', 0, ?)
    `).run(
      txId,
      receiptNumber,
      clientMutationId,
      payload.type,
      resolvedCustomerId,
      resolvedCustomerName,
      JSON.stringify(customerReference),
      loyaltyPointsEarned,
      loyaltyPointsRedeemed,
      loyaltyDiscountAmount,
      actorId,
      actorName,
      payload.shiftId || null,
      JSON.stringify(securedItems),
      subtotal,
      itemDiscountsTotal,
      orderDiscountType,
      orderDiscountValue,
      orderDiscountAmount,
      resolvedTaxAmount,
      resolvedTaxRegionId,
      resolvedTaxRegionName,
      resolvedTaxRatePercent,
      JSON.stringify(resolvedTaxBreakdown),
      totalAmount,
      amountPaid,
      changeAmount,
      balanceDue,
      paymentStatus,
      JSON.stringify(safePayments),
      optionalString(payload.notes, 800, ''),
      now,
    );

    if (payload.type === 'sale') {
      const items = securedItems;

      const deductedInventoryIds = new Set<string>();
      for (const item of items) {
        if (!item) continue;
        const effectiveQty = Math.max(0, safeFinite(item.effectiveQuantity, 0));
        const consumables = Array.isArray(item.consumables) ? item.consumables : [];
        for (const binding of consumables) {
          if (!binding || typeof binding.inventoryItemId !== 'string') continue;
          const qtyPerUnit = Math.max(0, safeFinite(binding.quantityPerUnit, 0));
          const deductQty = Number((qtyPerUnit * effectiveQty).toFixed(2));
          if (!Number.isFinite(deductQty) || deductQty <= 0) continue;
          const invRow = db
            .prepare('SELECT id, name, quantity_on_hand, unit_cost FROM inventory_items WHERE id = ?')
            .get(binding.inventoryItemId) as
            | { id: string; name: string; quantity_on_hand: number; unit_cost: number }
            | undefined;
          if (invRow) {
            deductedInventoryIds.add(invRow.id);
            const qtyBefore = safeFinite(invRow.quantity_on_hand, 0);
            const nextQty = Math.max(0, Number((qtyBefore - deductQty).toFixed(2)));
            db.prepare('UPDATE inventory_items SET quantity_on_hand = ?, updated_at = ? WHERE id = ?').run(
              nextQty,
              now,
              invRow.id,
            );
            db.prepare(`
              INSERT INTO stock_movements (
                id, inventory_item_id, item_name, movement_type, quantity_before, quantity_delta,
                balance_after, unit_cost_at_movement, reference_type, reference, performed_by_id,
                performed_by, note, occurred_at, created_at
              ) VALUES (?, ?, ?, 'sale_deduction', ?, ?, ?, ?, 'sale', ?, ?, ?, ?, ?, ?)
            `).run(
              genId('mov'),
              invRow.id,
              invRow.name,
              qtyBefore,
              -deductQty,
              nextQty,
              Number(invRow.unit_cost) || 0,
              receiptNumber,
              actorId,
              actorName,
              `Auto-deducted for ${item.serviceName}`,
              now,
              now,
            );
          }
        }
      }
      if (deductedInventoryIds.size > 0) {
        void evaluateAndDispatchCriticalAlerts({
          targetItemIds: Array.from(deductedInventoryIds),
          actorId,
          actorName,
        }).catch(() => undefined);
      }

      const prodItems = items.filter((i) => i.requiresProductionJob);
      if (prodItems.length > 0) {
        const jobId = genId('job');
        const joNumber = `JO-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(
          100 + Math.random() * 900,
        )}`;
        const specs = prodItems.map((i) => `${i.serviceName} (${i.displaySummary})`).join('; ');
        db.prepare(`
          INSERT INTO print_jobs (
            id, job_order_number, transaction_id, customer_id, customer_name, customer_phone,
            title, specifications, attachment_names_json, instructions, assigned_operator,
            production_status, payment_status, total_amount, deposit_amount, remaining_balance,
            estimated_completion, deadline, history_json, is_demo, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, '', 'pending', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
        `).run(
          jobId,
          joNumber,
          txId,
          resolvedCustomerId,
          resolvedCustomerName,
          customerReference.phone,
          prodItems[0].serviceName + (prodItems.length > 1 ? ` +${prodItems.length - 1}` : ''),
          specs,
          payload.notes || '',
          paymentStatus,
          totalAmount,
          amountPaid,
          balanceDue,
          new Date(Date.now() + 3600000 * 4).toISOString(),
          new Date(Date.now() + 3600000 * 24).toISOString(),
          JSON.stringify([
            {
              status: 'pending',
              changedBy: actorName,
              note: `Created from POS transaction ${receiptNumber}`,
              timestamp: now,
            },
          ]),
          now,
          now,
        );
      }

      if (resolvedCustomerId) {
        db.prepare(`
          UPDATE customers
          SET total_spent = ROUND(total_spent + ?, 2),
              loyalty_points = MAX(0, loyalty_points - ? + ?),
              outstanding_balance = ROUND(outstanding_balance + ?, 2)
          WHERE id = ?
        `).run(amountPaid, loyaltyPointsRedeemed, loyaltyPointsEarned, balanceDue, resolvedCustomerId);
      }

      if (payload.shiftId) {
        const cashPaid = safePayments
          .filter((p) => p && p.methodType === 'cash')
          .reduce((s, p) => s + Math.max(0, safeFinite(p.amount, 0)), 0);
        const netCashAdded = hasPayments
          ? Math.min(amountPaid, Math.max(0, Number((cashPaid - changeAmount).toFixed(2))))
          : amountPaid;
        const rawElectronicPaid = Number(
          safePayments
            .filter((p) => p && p.methodType !== 'cash' && p.methodType !== 'credit_balance')
            .reduce((s, p) => s + Math.max(0, safeFinite(p.amount, 0)), 0)
            .toFixed(2),
        );
        const electronicPaid = Math.min(
          Math.max(0, Number((amountPaid - netCashAdded).toFixed(2))),
          rawElectronicPaid,
        );

        db.prepare(`
          UPDATE cashier_shifts
          SET cash_sales = ROUND(cash_sales + ?, 2),
              electronic_sales = ROUND(electronic_sales + ?, 2),
              expected_cash = ROUND(expected_cash + ?, 2)
          WHERE id = ? AND status = 'open'
        `).run(netCashAdded, electronicPaid, netCashAdded, payload.shiftId);
      }
    }

    writeAuditLog(
      actorId,
      actorName,
      `TXN_${payload.type.toUpperCase()}`,
      'transaction',
      txId,
      `${receiptNumber} · ${resolvedCustomerName} · ${totalAmount}`,
    );
  });

  runAtomic();
  const saved = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as Record<string, unknown>;
  return { transaction: mapTransactionRow(saved), duplicate: false };
}

posRouter.get('/transactions', requireAuth, (req: AuthenticatedRequest, res) => {
  const rawDays = typeof req.query.days === 'string' ? req.query.days.trim() : '';
  const windowDays = rawDays
    ? parseFiniteNumber(rawDays, 'days', { min: 1, max: 365, integer: true })
    : 30;

  const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '';
  const limit = rawLimit
    ? parseFiniteNumber(rawLimit, 'limit', { min: 1, max: 1000, integer: true })
    : 500;

  const rawType = typeof req.query.type === 'string' ? req.query.type.trim() : '';
  if (rawType && !ALLOWED_TRANSACTION_TYPES.has(rawType)) {
    throw new HttpError(400, 'Invalid transaction type filter.');
  }

  const now = new Date();
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
  const sinceIso = new Date(todayUtcMs - (windowDays - 1) * 86400000).toISOString();

  const conditions = ['created_at >= ?'];
  const params: Array<string | number> = [sinceIso];
  if (rawType) {
    conditions.push('type = ?');
    params.push(rawType);
  }
  params.push(limit);

  const sql = `SELECT * FROM transactions WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT ?`;
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const transactions = rows.map(mapTransactionRow);

  return res.json({
    transactions,
    windowDays,
    totalCount: transactions.length,
    serverTime: new Date().toISOString(),
  });
});

posRouter.post(
  '/transactions',
  requireAuth,
  requirePermission('pos_checkout', []),
  (req: AuthenticatedRequest, res) => {
    const payload = requirePlainObject(req.body, 'Transaction') as unknown as Transaction;
    if (!payload.clientMutationId || !Array.isArray(payload.items) || payload.items.length === 0) {
      return res.status(400).json({ error: 'Transaction items and clientMutationId are required.' });
    }
    if (transactionHasDiscounts(payload) && !userHasPermission(req.authUser, 'apply_discounts')) {
      return res.status(403).json({
        error: 'Permission denied (apply_discounts). Ask the store owner to enable discounts for your role.',
        requiredPermission: 'apply_discounts',
      });
    }
    const result = applyTransactionCreation(
      payload,
      req.authUser!.id,
      req.authUser!.fullName,
      req.authUser,
    );
    return res.status(result.duplicate ? 200 : 201).json(result);
  },
);

posRouter.delete(
  '/transactions/:id/held',
  requireAuth,
  requirePermission('pos_checkout', []),
  (req: AuthenticatedRequest, res) => {
    const info = db
      .prepare("DELETE FROM transactions WHERE id = ? AND type = 'held'")
      .run(String(req.params.id));
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Held order not found.' });
    }
    return res.json({ ok: true });
  },
);

posRouter.post(
  '/transactions/:id/void',
  requireAuth,
  requirePermission('allow_voids', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const { reason } = req.body || {};
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ error: 'A void reason is required.' });
    }
    const existing = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Transaction not found.' });
    if (existing.payment_status === 'voided') {
      return res.status(409).json({ error: 'Transaction is already voided.' });
    }
    if (existing.payment_status === 'refunded') {
      return res.status(409).json({ error: 'Refunded transactions cannot be voided.' });
    }

    const cleanReason = String(reason).trim().slice(0, 400);
    const now = new Date().toISOString();
    const payments = parseJsonSafe<Array<{ methodType?: string; amount?: number }>>(
      existing.payments_json as string,
      [],
    );
    const paidAmount = safeFinite(existing.amount_paid, 0);
    const changeAmount = safeFinite(existing.change_amount, 0);
    const balanceDue = safeFinite(existing.balance_due, 0);
    const cashPaid = payments
      .filter((p) => p && p.methodType === 'cash')
      .reduce((s, p) => s + Math.max(0, safeFinite(p.amount, 0)), 0);
    const netCashReversed =
      payments.length > 0
        ? Math.min(paidAmount, Math.max(0, Number((cashPaid - changeAmount).toFixed(2))))
        : paidAmount;
    const electronicReversed = Number(
      payments
        .filter((p) => p && p.methodType !== 'cash' && p.methodType !== 'credit_balance')
        .reduce((s, p) => s + Math.max(0, safeFinite(p.amount, 0)), 0)
        .toFixed(2),
    );

    const runVoid = db.transaction(() => {
      db.prepare("UPDATE transactions SET payment_status = 'voided', void_reason = ? WHERE id = ?").run(
        cleanReason,
        id,
      );

      if (existing.type === 'sale') {
        if (existing.shift_id) {
          db.prepare(`
            UPDATE cashier_shifts
            SET cash_sales = MAX(0, ROUND(cash_sales - ?, 2)),
                electronic_sales = MAX(0, ROUND(electronic_sales - ?, 2)),
                expected_cash = MAX(0, ROUND(expected_cash - ?, 2))
            WHERE id = ? AND status = 'open'
          `).run(netCashReversed, electronicReversed, netCashReversed, existing.shift_id);
        }

        if (existing.customer_id) {
          const pointsEarned =
            existing.loyalty_points_earned !== null && existing.loyalty_points_earned !== undefined
              ? Math.max(0, Math.floor(safeFinite(existing.loyalty_points_earned, 0)))
              : calculateLoyaltyPoints(safeFinite(existing.total_amount, 0), {
                  transactionType: 'sale',
                  hasCustomer: true,
                });
          const pointsRedeemed = Math.max(0, Math.floor(safeFinite(existing.loyalty_points_redeemed, 0)));
          db.prepare(`
            UPDATE customers
            SET total_spent = MAX(0, ROUND(total_spent - ?, 2)),
                loyalty_points = MAX(0, loyalty_points - ? + ?),
                outstanding_balance = MAX(0, ROUND(outstanding_balance - ?, 2))
            WHERE id = ?
          `).run(paidAmount, pointsEarned, pointsRedeemed, balanceDue, existing.customer_id);
        }

        const receiptRef = String(existing.receipt_number || '');
        const txCreatedAt = String(existing.created_at || '');
        let saleDeductions = db
          .prepare(
            "SELECT * FROM stock_movements WHERE reference_type = 'sale' AND reference = ? AND movement_type = 'sale_deduction' AND created_at = ?",
          )
          .all(receiptRef, txCreatedAt) as Array<Record<string, unknown>>;
        if (saleDeductions.length === 0) {
          saleDeductions = db
            .prepare(
              "SELECT * FROM stock_movements WHERE reference_type = 'sale' AND reference = ? AND movement_type = 'sale_deduction'",
            )
            .all(receiptRef) as Array<Record<string, unknown>>;
        }

        for (const mov of saleDeductions) {
          const itemId = String(mov.inventory_item_id || '');
          const actualDeducted = Math.max(
            0,
            Number((safeFinite(mov.quantity_before, 0) - safeFinite(mov.balance_after, 0)).toFixed(2)),
          );
          if (!itemId || actualDeducted <= 0) continue;
          const invRow = db
            .prepare('SELECT id, name, quantity_on_hand, unit_cost FROM inventory_items WHERE id = ?')
            .get(itemId) as
            | { id: string; name: string; quantity_on_hand: number; unit_cost: number }
            | undefined;
          if (!invRow) continue;
          const qtyBefore = safeFinite(invRow.quantity_on_hand, 0);
          const nextQty = Number((qtyBefore + actualDeducted).toFixed(2));
          db.prepare('UPDATE inventory_items SET quantity_on_hand = ?, updated_at = ? WHERE id = ?').run(
            nextQty,
            now,
            invRow.id,
          );
          db.prepare(`
            INSERT INTO stock_movements (
              id, inventory_item_id, item_name, movement_type, quantity_before, quantity_delta,
              balance_after, unit_cost_at_movement, reference_type, reference, performed_by_id,
              performed_by, note, occurred_at, created_at
            ) VALUES (?, ?, ?, 'return', ?, ?, ?, ?, 'return', ?, ?, ?, ?, ?, ?)
          `).run(
            genId('mov'),
            invRow.id,
            invRow.name,
            qtyBefore,
            actualDeducted,
            nextQty,
            Number(invRow.unit_cost) || 0,
            String(existing.receipt_number || ''),
            req.authUser!.id,
            req.authUser!.fullName,
            `Stock restored on void (${cleanReason})`,
            now,
            now,
          );
        }

        db.prepare(
          "UPDATE print_jobs SET payment_status = 'voided', remaining_balance = 0, updated_at = ? WHERE transaction_id = ?",
        ).run(now, id);
      }

      writeAuditLog(
        req.authUser!.id,
        req.authUser!.fullName,
        'TXN_VOIDED',
        'transaction',
        id,
        `Voided ${existing.receipt_number}: ${cleanReason}`,
      );
    });
    runVoid();

    const updated = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as Record<string, unknown>;
    return res.json(mapTransactionRow(updated));
  },
);

posRouter.post(
  '/transactions/:id/refund',
  requireAuth,
  requirePermission('allow_refunds', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const { reason } = req.body || {};
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ error: 'A refund reason is required.' });
    }
    const existing = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Transaction not found.' });
    if (existing.type !== 'sale') {
      return res.status(400).json({ error: 'Only completed sale transactions can be refunded.' });
    }
    if (existing.payment_status === 'refunded') {
      return res.status(409).json({ error: 'Transaction is already refunded.' });
    }
    if (existing.payment_status === 'voided') {
      return res.status(409).json({ error: 'Voided transactions cannot be refunded.' });
    }

    const cleanReason = String(reason).trim().slice(0, 400);
    const now = new Date().toISOString();
    const payments = parseJsonSafe<Array<{ methodType?: string; amount?: number }>>(
      existing.payments_json as string,
      [],
    );
    const paidAmount = safeFinite(existing.amount_paid, 0);
    const changeAmount = safeFinite(existing.change_amount, 0);
    const balanceDue = safeFinite(existing.balance_due, 0);
    const cashPaid = payments
      .filter((p) => p && p.methodType === 'cash')
      .reduce((s, p) => s + Math.max(0, safeFinite(p.amount, 0)), 0);
    const cashRefund =
      payments.length > 0
        ? Math.min(paidAmount, Math.max(0, Number((cashPaid - changeAmount).toFixed(2))))
        : paidAmount;

    const runRefund = db.transaction(() => {
      db.prepare("UPDATE transactions SET payment_status = 'refunded', refund_reason = ? WHERE id = ?").run(
        cleanReason,
        id,
      );

      if (existing.shift_id) {
        db.prepare(`
          UPDATE cashier_shifts
          SET refunds_total = ROUND(refunds_total + ?, 2),
              expected_cash = MAX(0, ROUND(expected_cash - ?, 2))
          WHERE id = ? AND status = 'open'
        `).run(paidAmount, cashRefund, existing.shift_id);
      }

      if (existing.customer_id) {
        const pointsEarned =
          existing.loyalty_points_earned !== null && existing.loyalty_points_earned !== undefined
            ? Math.max(0, Math.floor(safeFinite(existing.loyalty_points_earned, 0)))
            : calculateLoyaltyPoints(safeFinite(existing.total_amount, 0), {
                transactionType: 'sale',
                hasCustomer: true,
              });
        const pointsRedeemed = Math.max(0, Math.floor(safeFinite(existing.loyalty_points_redeemed, 0)));
        db.prepare(`
          UPDATE customers
          SET total_spent = MAX(0, ROUND(total_spent - ?, 2)),
              loyalty_points = MAX(0, loyalty_points - ? + ?),
              outstanding_balance = MAX(0, ROUND(outstanding_balance - ?, 2))
          WHERE id = ?
        `).run(paidAmount, pointsEarned, pointsRedeemed, balanceDue, existing.customer_id);
      }

      db.prepare(
        "UPDATE print_jobs SET payment_status = 'refunded', remaining_balance = 0, updated_at = ? WHERE transaction_id = ?",
      ).run(now, id);

      writeAuditLog(
        req.authUser!.id,
        req.authUser!.fullName,
        'TXN_REFUNDED',
        'transaction',
        id,
        `Refunded ${existing.receipt_number}: ${cleanReason}`,
      );
    });
    runRefund();

    const updated = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as Record<string, unknown>;
    return res.json(mapTransactionRow(updated));
  },
);

posRouter.post(
  '/print-jobs',
  requireAuth,
  requirePermission('manage_jobs', []),
  (req: AuthenticatedRequest, res) => {
  const j = requirePlainObject(req.body, 'Print job') as Partial<PrintJob>;
  const title = requireNonEmptyString(j.title, 'Job title', 160);
  const customerName = requireNonEmptyString(j.customerName, 'Customer name', 160);
  const id = genId('job');
  const joNumber =
    (typeof j.jobOrderNumber === 'string' && j.jobOrderNumber.trim()) ||
    `JO-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(
      100 + Math.random() * 900,
    )}`;
  const now = new Date().toISOString();
  const total = parseFiniteNumber(j.totalAmount, 'Total amount', { min: 0, fallback: 0 });
  const deposit = parseFiniteNumber(j.depositAmount, 'Deposit amount', { min: 0, fallback: 0 });
  const clampedDeposit = total > 0 ? Math.min(total, deposit) : deposit;
  const remaining = Math.max(0, Number((total - clampedDeposit).toFixed(2)));
  const computedPaymentStatus =
    clampedDeposit >= total && total > 0 ? 'paid' : clampedDeposit > 0 ? 'partial' : 'unpaid';
  const productionStatus =
    typeof j.productionStatus === 'string' && j.productionStatus.trim()
      ? j.productionStatus.trim()
      : 'pending';
  if (!ALLOWED_PRODUCTION_STATUSES.has(productionStatus)) {
    return res.status(400).json({ error: 'Invalid print job productionStatus.' });
  }
  const paymentStatus =
    typeof j.paymentStatus === 'string' && j.paymentStatus.trim()
      ? j.paymentStatus.trim()
      : computedPaymentStatus;
  if (!ALLOWED_PAYMENT_STATUSES.has(paymentStatus)) {
    return res.status(400).json({ error: 'Invalid print job paymentStatus.' });
  }

  db.prepare(`
    INSERT INTO print_jobs (
      id, job_order_number, transaction_id, customer_id, customer_name, customer_phone,
      title, specifications, attachment_names_json, instructions, assigned_operator,
      production_status, payment_status, total_amount, deposit_amount, remaining_balance,
      estimated_completion, deadline, history_json, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(
    id,
    joNumber,
    j.transactionId || null,
    j.customerId || null,
    customerName,
    optionalString(j.customerPhone, 60),
    title,
    optionalString(j.specifications, 800),
    JSON.stringify(Array.isArray(j.attachmentNames) ? j.attachmentNames : []),
    optionalString(j.instructions, 800),
    optionalString(j.assignedOperator, 120, req.authUser!.fullName) || req.authUser!.fullName,
    productionStatus,
    paymentStatus,
    total,
    clampedDeposit,
    remaining,
    j.estimatedCompletion || new Date(Date.now() + 3600000 * 4).toISOString(),
    j.deadline || new Date(Date.now() + 3600000 * 24).toISOString(),
    JSON.stringify([
      {
        status: productionStatus,
        changedBy: req.authUser!.fullName,
        note: 'Job order logged',
        timestamp: now,
      },
    ]),
    now,
    now,
  );
  const saved = db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(id) as Record<string, unknown>;
  return res.status(201).json(mapPrintJobRow(saved));
});

posRouter.patch(
  '/print-jobs/:id',
  requireAuth,
  requirePermission('manage_jobs', []),
  (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) return res.status(404).json({ error: 'Print job not found.' });

  const body = requirePlainObject(req.body, 'Print job update');
  const {
    productionStatus,
    paymentStatus,
    assignedOperator,
    instructions,
    depositAmount,
    note,
  } = body;

  if (productionStatus !== undefined) {
    if (typeof productionStatus !== 'string' || !ALLOWED_PRODUCTION_STATUSES.has(productionStatus)) {
      return res.status(400).json({ error: 'Invalid print job productionStatus.' });
    }
  }
  if (paymentStatus !== undefined) {
    if (typeof paymentStatus !== 'string' || !ALLOWED_PAYMENT_STATUSES.has(paymentStatus)) {
      return res.status(400).json({ error: 'Invalid print job paymentStatus.' });
    }
  }

  const now = new Date().toISOString();
  const history = parseJsonSafe<Array<Record<string, unknown>>>(existing.history_json as string, []);
  if (typeof productionStatus === 'string' && productionStatus && productionStatus !== existing.production_status) {
    history.push({
      status: productionStatus,
      changedBy: req.authUser!.fullName,
      note: optionalString(note, 300) || `Moved to ${productionStatus.replace(/_/g, ' ')}`,
      timestamp: now,
    });
  }

  const total = safeFinite(existing.total_amount, 0);
  const rawNextDeposit =
    depositAmount !== undefined
      ? parseFiniteNumber(depositAmount, 'Deposit amount', { min: 0, max: 1_000_000_000 })
      : safeFinite(existing.deposit_amount, 0);
  const nextDeposit = total > 0 ? Math.min(total, rawNextDeposit) : rawNextDeposit;
  const nextRemaining = Math.max(0, Number((total - nextDeposit).toFixed(2)));
  const inferredPaymentStatus =
    depositAmount !== undefined && paymentStatus === undefined
      ? nextDeposit >= total && total > 0
        ? 'paid'
        : nextDeposit > 0
          ? 'partial'
          : 'unpaid'
      : undefined;

  db.prepare(`
    UPDATE print_jobs
    SET production_status = ?, payment_status = ?, assigned_operator = ?, instructions = ?,
        deposit_amount = ?, remaining_balance = ?, history_json = ?, updated_at = ?
    WHERE id = ?
  `).run(
    productionStatus ?? existing.production_status,
    paymentStatus ?? inferredPaymentStatus ?? existing.payment_status,
    assignedOperator !== undefined ? optionalString(assignedOperator, 120) : existing.assigned_operator,
    instructions !== undefined ? optionalString(instructions, 800) : existing.instructions,
    nextDeposit,
    nextRemaining,
    JSON.stringify(history),
    now,
    id,
  );

  const updated = db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(id) as Record<string, unknown>;
  return res.json(mapPrintJobRow(updated));
});

posRouter.post(
  '/customers',
  requireAuth,
  requirePermission('manage_customers', []),
  (req: AuthenticatedRequest, res) => {
  const c = requirePlainObject(req.body, 'Customer') as Partial<Customer>;
  const name = requireNonEmptyString(c.name, 'Customer name', 140);
  const discountPercent = parseFiniteNumber(c.discountPercent, 'Discount percent', {
    min: 0,
    max: 100,
    fallback: 0,
  });
  const loyaltyPoints = parseFiniteNumber(c.loyaltyPoints, 'Loyalty points', {
    min: 0,
    max: 1_000_000,
    integer: true,
    fallback: 0,
  });
  const id = genId('cust');
  const now = new Date().toISOString();
  const phone = optionalString(c.phone, 60);
  const email = optionalString(c.email, 140);
  const address = optionalString(c.address, 240);
  const rawGroup = c.group ? String(c.group).trim() : 'regular';
  if (!ALLOWED_CUSTOMER_GROUPS.has(rawGroup as CustomerGroup)) {
    return res.status(400).json({ error: 'Invalid customer group.' });
  }
  const group = rawGroup as CustomerGroup;
  const notes = optionalString(c.notes, 600);

  db.prepare(`
    INSERT INTO customers (
      id, name, phone, email, address, customer_group, discount_percent, loyalty_points,
      outstanding_balance, total_spent, notes, is_demo, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0, ?)
  `).run(
    id,
    name,
    phone,
    email,
    address,
    group,
    discountPercent,
    loyaltyPoints,
    notes,
    now,
  );
  return res.status(201).json({
    id,
    name,
    phone,
    email,
    address,
    group,
    discountPercent,
    loyaltyPoints,
    outstandingBalance: 0,
    totalSpent: 0,
    notes,
    isDemo: false,
    createdAt: now,
  });
});

posRouter.post(
  '/customers/:id/pay-balance',
  requireAuth,
  requirePermission('manage_customers', []),
  (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const amount = parseFiniteNumber(req.body?.amount, 'Payment amount', {
    min: 0.01,
    max: 1_000_000_000,
  });
  const shiftId = typeof req.body?.shiftId === 'string' ? req.body.shiftId.trim() : '';

  const result = db.transaction(() => {
    const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!cust) {
      throw new HttpError(404, 'Customer not found.');
    }

    const currentBal = safeFinite(cust.outstanding_balance, 0);
    if (currentBal <= 0) {
      throw new HttpError(400, 'Customer has no outstanding balance.');
    }
    const applied = Math.min(currentBal, amount);
    const nextBal = Math.max(0, Number((currentBal - applied).toFixed(2)));
    const nextTotalSpent = Number((safeFinite(cust.total_spent, 0) + applied).toFixed(2));
    db.prepare('UPDATE customers SET outstanding_balance = ?, total_spent = ? WHERE id = ?').run(
      nextBal,
      nextTotalSpent,
      id,
    );
    if (shiftId) {
      db.prepare(`
        UPDATE cashier_shifts
        SET cash_sales = ROUND(cash_sales + ?, 2),
            expected_cash = ROUND(expected_cash + ?, 2)
        WHERE id = ? AND status = 'open'
      `).run(applied, applied, shiftId);
    }
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'CUSTOMER_BALANCE_PAYMENT',
      'customer',
      id,
      `Collected ${applied} toward balance of ${cust.name}`,
    );
    return { id, outstandingBalance: nextBal, totalSpent: nextTotalSpent };
  })();

  return res.json(result);
});

posRouter.post(
  '/expenses',
  requireAuth,
  requirePermission('manage_expenses', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
  const e = requirePlainObject(req.body, 'Expense') as Partial<ExpenseRecord>;
  const description = requireNonEmptyString(e.description, 'Expense description', 300);
  const amount = parseFiniteNumber(e.amount, 'Expense amount', { min: 0.01, max: 1_000_000_000 });
  const id = genId('exp');
  const now = new Date().toISOString();
  const expenseDate = optionalString(e.expenseDate, 32, now.slice(0, 10)) || now.slice(0, 10);
  const rawCategory = e.category ? String(e.category).trim() : 'other';
  if (!ALLOWED_EXPENSE_CATEGORIES.has(rawCategory as ExpenseRecord['category'])) {
    return res.status(400).json({ error: 'Invalid expense category.' });
  }
  const category = rawCategory as ExpenseRecord['category'];
  const vendor = optionalString(e.vendor, 140);

  db.prepare(`
    INSERT INTO expenses (id, category, description, amount, vendor, recorded_by, expense_date, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    id,
    category,
    description,
    amount,
    vendor,
    req.authUser!.fullName,
    expenseDate,
    now,
  );
  writeAuditLog(
    req.authUser!.id,
    req.authUser!.fullName,
    'EXPENSE_RECORDED',
    'expense',
    id,
    `${category} · ${description} · ${amount}`,
  );
  return res.status(201).json({
    id,
    category,
    description,
    amount,
    vendor,
    recordedBy: req.authUser!.fullName,
    expenseDate,
    isDemo: false,
    createdAt: now,
  });
});

posRouter.delete(
  '/expenses/:id',
  requireAuth,
  requirePermission('manage_expenses', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const info = db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Expense record not found.' });
    }
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'EXPENSE_DELETED',
      'expense',
      id,
      `Deleted expense ${id}`,
    );
    return res.json({ ok: true });
  },
);

posRouter.post(
  '/shifts/start',
  requireAuth,
  requirePermission('manage_shifts', []),
  (req: AuthenticatedRequest, res) => {
  const openingCash = parseFiniteNumber(req.body?.openingCash, 'Opening cash', {
    min: 0,
    max: 1_000_000_000,
    fallback: 0,
  });
  const openShift = db
    .prepare("SELECT id FROM cashier_shifts WHERE cashier_id = ? AND status = 'open'")
    .get(req.authUser!.id);
  if (openShift) {
    return res.status(409).json({ error: 'You already have an open cashier shift.' });
  }
  const id = genId('shf');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO cashier_shifts (
      id, cashier_id, cashier_name, status, opening_cash, cash_sales, electronic_sales,
      refunds_total, cash_movements_json, expected_cash, started_at
    ) VALUES (?, ?, ?, 'open', ?, 0, 0, 0, '[]', ?, ?)
  `).run(id, req.authUser!.id, req.authUser!.fullName, openingCash, openingCash, now);

  writeAuditLog(
    req.authUser!.id,
    req.authUser!.fullName,
    'SHIFT_STARTED',
    'shift',
    id,
    `Started shift with opening cash ${openingCash}`,
  );
  return res.status(201).json({
    id,
    cashierId: req.authUser!.id,
    cashierName: req.authUser!.fullName,
    status: 'open',
    openingCash,
    cashSales: 0,
    electronicSales: 0,
    refundsTotal: 0,
    cashMovements: [],
    expectedCash: openingCash,
    actualCash: null,
    discrepancy: null,
    reconciliationNote: '',
    startedAt: now,
    endedAt: null,
  });
});

posRouter.post(
  '/shifts/:id/movement',
  requireAuth,
  requirePermission('manage_shifts', []),
  (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const body = requirePlainObject(req.body, 'Cash movement');
  const type = body.type;
  if (type !== 'cash_in' && type !== 'cash_out') {
    return res.status(400).json({ error: 'Movement type must be cash_in or cash_out.' });
  }
  const val = parseFiniteNumber(body.amount, 'Amount', { min: 0.01, max: 1_000_000_000 });
  const reason = requireNonEmptyString(body.reason, 'Movement reason', 300);

  const shift = db.prepare("SELECT * FROM cashier_shifts WHERE id = ? AND status = 'open'").get(id) as
    | Record<string, unknown>
    | undefined;
  if (!shift) return res.status(404).json({ error: 'Open shift not found.' });

  const canManageOtherShifts =
    req.authUser!.role === 'admin' ||
    req.authUser!.role === 'manager' ||
    userHasPermission(req.authUser, 'manage_users');
  if (String(shift.cashier_id) !== req.authUser!.id && !canManageOtherShifts) {
    return res.status(403).json({ error: 'You can only record cash movements on your own open shift.' });
  }

  const movements = parseJsonSafe<Array<Record<string, unknown>>>(shift.cash_movements_json as string, []);
  movements.push({
    id: genId('cm'),
    type,
    amount: val,
    reason,
    timestamp: new Date().toISOString(),
  });
  const delta = type === 'cash_in' ? val : -val;
  const expected = Math.max(0, Number((safeFinite(shift.expected_cash, 0) + delta).toFixed(2)));

  db.prepare('UPDATE cashier_shifts SET cash_movements_json = ?, expected_cash = ? WHERE id = ?').run(
    JSON.stringify(movements),
    expected,
    id,
  );
  return res.json({ id, cashMovements: movements, expectedCash: expected });
});

posRouter.post(
  '/shifts/:id/close',
  requireAuth,
  requirePermission('manage_shifts', []),
  (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id);
  const actualCash = parseFiniteNumber(req.body?.actualCash, 'Actual cash count', {
    min: 0,
    max: 1_000_000_000,
  });
  const reconciliationNote = optionalString(req.body?.reconciliationNote, 500);
  const shift = db.prepare("SELECT * FROM cashier_shifts WHERE id = ? AND status = 'open'").get(id) as
    | Record<string, unknown>
    | undefined;
  if (!shift) return res.status(404).json({ error: 'Open shift not found.' });

  const canManageOtherShifts =
    req.authUser!.role === 'admin' ||
    req.authUser!.role === 'manager' ||
    userHasPermission(req.authUser, 'manage_users');
  if (String(shift.cashier_id) !== req.authUser!.id && !canManageOtherShifts) {
    return res.status(403).json({ error: 'You can only close your own open shift.' });
  }

  const expected = Number(shift.expected_cash) || 0;
  const discrepancy = Number((actualCash - expected).toFixed(2));
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE cashier_shifts
    SET status = 'closed', actual_cash = ?, discrepancy = ?, reconciliation_note = ?, ended_at = ?
    WHERE id = ?
  `).run(actualCash, discrepancy, reconciliationNote, now, id);

  writeAuditLog(
    req.authUser!.id,
    req.authUser!.fullName,
    'SHIFT_CLOSED',
    'shift',
    id,
    `Closed shift. Expected ${expected}, Actual ${actualCash}, Discrepancy ${discrepancy}`,
  );
  return res.json({ id, status: 'closed', actualCash, discrepancy, endedAt: now });
});
