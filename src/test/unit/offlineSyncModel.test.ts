import { describe, expect, it } from 'vitest';
import {
  buildConflictDiagnosisHint,
  buildEditedMutationPayload,
  computeOfflineSyncCounts,
  filterOfflineMutations,
  generateFreshMutationId,
  summarizeOfflineMutation,
} from '../../shared/offlineSyncModel.ts';
import { DEMO_INVENTORY } from '../../shared/defaults.ts';
import type { OfflineMutation, Transaction } from '../../shared/types.ts';

function makeSampleTransaction(overrides: Partial<Transaction> = {}): Transaction {
  const now = '2026-12-01T10:00:00.000Z';
  return {
    id: 'txn-off-1',
    receiptNumber: 'OR-OFF-101',
    clientMutationId: 'mut-off-101',
    type: 'sale',
    customerId: 'cust-1',
    customerName: 'Acme Print Client',
    cashierId: 'usr-1',
    cashierName: 'Maria Santos',
    shiftId: null,
    items: [
      {
        id: 'item-1',
        serviceId: 'svc-1',
        categoryId: 'cat-1',
        sku: 'SVC-A4-CLR',
        serviceName: 'A4 Color Print',
        pricingMethod: 'per_page',
        unitLabel: 'page',
        unitPrice: 15,
        effectiveQuantity: 20,
        displaySummary: '20 pages',
        config: {
          quantity: 20,
          pages: 1,
          copies: 1,
          width: 0,
          height: 0,
          dimensionUnit: 'ft',
          selectedAttributes: {},
          isRush: false,
          designFee: 0,
          laborFee: 0,
          notes: '',
        },
        discountType: 'none',
        discountValue: 0,
        lineSubtotal: 300,
        lineDiscount: 0,
        lineTotal: 300,
        costTotal: 100,
        requiresProductionJob: false,
        consumables: [],
      },
    ],
    subtotal: 300,
    itemDiscountsTotal: 0,
    orderDiscountType: 'none',
    orderDiscountValue: 0,
    orderDiscountAmount: 0,
    taxAmount: 0,
    totalAmount: 300,
    amountPaid: 300,
    changeAmount: 0,
    balanceDue: 0,
    paymentStatus: 'paid',
    payments: [],
    notes: 'Rush pickup',
    syncStatus: 'pending_sync',
    createdAt: now,
    ...overrides,
  };
}

describe('offlineSyncModel', () => {
  it('computes pending and conflict counts across mixed outbox mutations', () => {
    const outbox: OfflineMutation[] = [
      {
        id: 'm1',
        clientMutationId: 'cm1',
        type: 'CREATE_TRANSACTION',
        endpoint: '/api/transactions',
        method: 'POST',
        payload: makeSampleTransaction(),
        status: 'pending',
        retryCount: 0,
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'm2',
        clientMutationId: 'cm2',
        type: 'ADJUST_INVENTORY',
        endpoint: '/api/inventory/inv-1/adjust',
        method: 'POST',
        payload: { inventoryItemId: 'inv-1', movementType: 'usage', quantityDelta: 5 },
        status: 'conflict',
        retryCount: 1,
        errorMessage: 'Insufficient stock for item',
        createdAt: '2026-12-01T10:05:00.000Z',
      },
      {
        id: 'm3',
        clientMutationId: 'cm3',
        type: 'CREATE_EXPENSE',
        endpoint: '/api/expenses',
        method: 'POST',
        payload: {},
        status: 'failed',
        retryCount: 2,
        errorMessage: 'Network timeout',
        createdAt: '2026-12-01T10:10:00.000Z',
      },
    ];

    expect(computeOfflineSyncCounts(outbox)).toEqual({
      total: 3,
      pending: 1,
      conflicts: 2,
    });
  });

  it('summarizes CREATE_TRANSACTION and ADJUST_INVENTORY mutations with diagnosis hints', () => {
    const txnMut: OfflineMutation = {
      id: 'm1',
      clientMutationId: 'mut-off-101',
      type: 'CREATE_TRANSACTION',
      endpoint: '/api/transactions',
      method: 'POST',
      payload: makeSampleTransaction(),
      status: 'conflict',
      retryCount: 1,
      errorMessage: 'Customer loyalty points balance changed',
      createdAt: '2026-12-01T10:00:00.000Z',
    };
    const summary = summarizeOfflineMutation(txnMut, DEMO_INVENTORY);
    expect(summary.title).toBe('OR-OFF-101 · Acme Print Client');
    expect(summary.subtitle).toBe('1 item · paid');
    expect(summary.amount).toBe(300);
    expect(summary.isConflict).toBe(true);
    expect(summary.diagnosisHint).toMatch(/loyalty/i);

    const invTarget = DEMO_INVENTORY[0];
    const invMut: OfflineMutation = {
      id: 'm2',
      clientMutationId: 'inv_adj_1',
      type: 'ADJUST_INVENTORY',
      endpoint: `/api/inventory/${invTarget.id}/adjust`,
      method: 'POST',
      payload: {
        inventoryItemId: invTarget.id,
        movementType: 'purchase',
        quantityDelta: 25,
        reference: 'PO-901',
      },
      status: 'pending',
      retryCount: 0,
      createdAt: '2026-12-01T10:05:00.000Z',
    };
    const invSummary = summarizeOfflineMutation(invMut, DEMO_INVENTORY);
    expect(invSummary.title).toContain(invTarget.name);
    expect(invSummary.title).toContain(invTarget.sku);
    expect(invSummary.subtitle).toContain('Delta +25');
    expect(invSummary.subtitle).toContain('PO-901');

    expect(
      buildConflictDiagnosisHint({
        type: 'CREATE_TRANSACTION',
        status: 'conflict',
        errorMessage: 'Insufficient stock for item',
      }),
    ).toMatch(/inventory dropped/i);
  });

  it('edits CREATE_TRANSACTION and ADJUST_INVENTORY payloads safely and validates JSON overrides', () => {
    const txnMut: OfflineMutation = {
      id: 'm1',
      clientMutationId: 'mut-off-101',
      type: 'CREATE_TRANSACTION',
      endpoint: '/api/transactions',
      method: 'POST',
      payload: makeSampleTransaction({
        loyaltyPointsRedeemed: 50,
        loyaltyDiscountAmount: 5,
      }),
      status: 'conflict',
      retryCount: 1,
      createdAt: '2026-12-01T10:00:00.000Z',
    };

    const updated = buildEditedMutationPayload(txnMut, {
      receiptNumber: 'OR-OFF-101-FIX',
      useWalkInCustomer: true,
      resetLoyaltyRedemption: true,
      totalAmount: 250,
      amountPaid: 200,
      paymentStatus: 'partial',
      notes: 'Resolved conflict',
    });
    expect(updated.error).toBeUndefined();
    const nextTxn = updated.payload as Transaction;
    expect(nextTxn.receiptNumber).toBe('OR-OFF-101-FIX');
    expect(nextTxn.customerId).toBeNull();
    expect(nextTxn.customerName).toBe('Walk-in Customer');
    expect(nextTxn.loyaltyPointsRedeemed).toBe(0);
    expect(nextTxn.balanceDue).toBe(50);

    const invalidJson = buildEditedMutationPayload(txnMut, {
      rawPayloadJson: '{invalid',
    });
    expect(invalidJson.error).toMatch(/Invalid JSON/i);
  });

  it('filters summaries by conflict/pending tab and search query and generates fresh mutation IDs', () => {
    const items = [
      summarizeOfflineMutation({
        id: '1',
        clientMutationId: 'mut-1',
        type: 'CREATE_TRANSACTION',
        endpoint: '/api/transactions',
        method: 'POST',
        payload: makeSampleTransaction({ receiptNumber: 'OR-101' }),
        status: 'pending',
        retryCount: 0,
        createdAt: '2026-12-01T10:00:00.000Z',
      }),
      summarizeOfflineMutation({
        id: '2',
        clientMutationId: 'mut-2',
        type: 'CREATE_TRANSACTION',
        endpoint: '/api/transactions',
        method: 'POST',
        payload: makeSampleTransaction({ receiptNumber: 'OR-202', customerName: 'Beta Studio' }),
        status: 'conflict',
        retryCount: 1,
        errorMessage: 'Insufficient stock',
        createdAt: '2026-12-01T10:01:00.000Z',
      }),
    ];

    expect(filterOfflineMutations(items, { filter: 'conflicts', query: '' })).toHaveLength(1);
    expect(filterOfflineMutations(items, { filter: 'pending', query: '' })).toHaveLength(1);
    expect(filterOfflineMutations(items, { filter: 'all', query: 'beta' })).toHaveLength(1);
    expect(filterOfflineMutations(items, { filter: 'all', query: 'insufficient' })).toHaveLength(1);

    const idA = generateFreshMutationId('txn');
    const idB = generateFreshMutationId('txn');
    expect(idA).toMatch(/^txn_/);
    expect(idA).not.toBe(idB);
  });
});
