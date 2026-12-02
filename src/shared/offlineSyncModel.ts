import type {
  InventoryItem,
  StockMovementType,
} from '../types/inventory.ts';
import type {
  OfflineMutation,
  Transaction,
  TransactionPaymentStatus,
} from './types.ts';

export type OfflineSyncFilter = 'all' | 'pending' | 'conflicts';

export interface OfflineMutationSummary {
  id: string;
  clientMutationId: string;
  type: OfflineMutation['type'];
  typeLabel: string;
  status: OfflineMutation['status'];
  isConflict: boolean;
  title: string;
  subtitle: string;
  receiptNumber: string | null;
  customerName: string | null;
  paymentStatus: TransactionPaymentStatus | null;
  itemCount: number | null;
  amount: number | null;
  createdAt: string;
  retryCount: number;
  errorMessage: string | null;
  diagnosisHint: string;
}

export interface OfflineSyncCounts {
  total: number;
  pending: number;
  conflicts: number;
}

export interface MutationEditDraft {
  // CREATE_TRANSACTION fields
  receiptNumber?: string;
  useWalkInCustomer?: boolean;
  resetLoyaltyRedemption?: boolean;
  paymentStatus?: TransactionPaymentStatus;
  totalAmount?: number;
  amountPaid?: number;
  notes?: string;
  // ADJUST_INVENTORY fields
  movementType?: StockMovementType;
  quantityDelta?: number;
  reference?: string;
  note?: string;
  // Optional advanced JSON payload override
  rawPayloadJson?: string;
}

export const OFFLINE_MUTATION_TYPE_LABELS: Record<OfflineMutation['type'], string> = {
  CREATE_TRANSACTION: 'POS Sale Checkout',
  ADJUST_INVENTORY: 'Inventory Stock Adjustment',
  UPDATE_JOB_STATUS: 'Print Job Update',
  CREATE_EXPENSE: 'Expense Entry',
};

export function isOfflineMutationConflict(mut: Pick<OfflineMutation, 'status'>): boolean {
  return mut.status === 'conflict' || mut.status === 'failed';
}

export function computeOfflineSyncCounts(outbox: OfflineMutation[]): OfflineSyncCounts {
  let pending = 0;
  let conflicts = 0;
  for (const item of outbox) {
    if (isOfflineMutationConflict(item)) {
      conflicts += 1;
    } else {
      pending += 1;
    }
  }
  return {
    total: outbox.length,
    pending,
    conflicts,
  };
}

export function generateFreshMutationId(prefix = 'mut'): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'mut';
  return `${cleanPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function buildConflictDiagnosisHint(
  mut: Pick<OfflineMutation, 'type' | 'errorMessage' | 'status'>,
): string {
  const err = (mut.errorMessage || '').toLowerCase();
  if (!err) {
    return mut.status === 'conflict' || mut.status === 'failed'
      ? 'Review the queued payload, update any conflicting fields, or discard this local mutation to retain server state.'
      : 'Waiting for connection or next batch upload to apply on the server.';
  }

  if (err.includes('insufficient stock') || err.includes('stock')) {
    return 'Server inventory dropped while offline. Restock the item on the server, adjust the line-item/stock quantity, or discard this local change.';
  }
  if (err.includes('permission denied')) {
    return 'Signed-in staff role lacks permission for this action. Sign in as a manager/admin and click Retry Sync.';
  }
  if (err.includes('customer') || err.includes('loyalty') || err.includes('points')) {
    return 'Customer balance or loyalty points changed on the server. Switch to Walk-in Customer or reset loyalty redemption and retry.';
  }
  if (err.includes('payment') || err.includes('amount') || err.includes('total')) {
    return 'Totals or payment amounts did not pass server validation. Review payment amounts in Edit & Retry.';
  }
  if (err.includes('network') || err.includes('fetch') || err.includes('timeout')) {
    return 'Server was unreachable during the last sync attempt. Retry sync once connectivity stabilizes.';
  }
  return 'Server rejected this offline payload. Edit the conflicting details or discard the local change to keep the server record.';
}

export function summarizeOfflineMutation(
  mut: OfflineMutation,
  inventory: InventoryItem[] = [],
): OfflineMutationSummary {
  const typeLabel = OFFLINE_MUTATION_TYPE_LABELS[mut.type] || mut.type;
  const isConflict = isOfflineMutationConflict(mut);
  const diagnosisHint = buildConflictDiagnosisHint(mut);

  if (mut.type === 'CREATE_TRANSACTION' && mut.payload && typeof mut.payload === 'object') {
    const txn = mut.payload as Partial<Transaction>;
    const receiptNumber =
      typeof txn.receiptNumber === 'string' && txn.receiptNumber.trim()
        ? txn.receiptNumber.trim()
        : mut.clientMutationId;
    const customerName =
      typeof txn.customerName === 'string' && txn.customerName.trim()
        ? txn.customerName.trim()
        : 'Walk-in Customer';
    const itemCount = Array.isArray(txn.items) ? txn.items.length : 0;
    const amount = Number.isFinite(Number(txn.totalAmount)) ? Number(txn.totalAmount) : 0;
    const paymentStatus = txn.paymentStatus ?? null;

    return {
      id: mut.id,
      clientMutationId: mut.clientMutationId,
      type: mut.type,
      typeLabel,
      status: mut.status,
      isConflict,
      title: `${receiptNumber} · ${customerName}`,
      subtitle: `${itemCount} ${itemCount === 1 ? 'item' : 'items'}${
        paymentStatus ? ` · ${paymentStatus}` : ''
      }`,
      receiptNumber,
      customerName,
      paymentStatus,
      itemCount,
      amount,
      createdAt: mut.createdAt,
      retryCount: mut.retryCount,
      errorMessage: mut.errorMessage ?? null,
      diagnosisHint,
    };
  }

  if (mut.type === 'ADJUST_INVENTORY' && mut.payload && typeof mut.payload === 'object') {
    const adj = mut.payload as {
      inventoryItemId?: string;
      movementType?: StockMovementType;
      quantityDelta?: number;
      reference?: string;
    };
    const matchedItem = inventory.find((i) => i.id === adj.inventoryItemId);
    const delta = Number(adj.quantityDelta ?? 0);
    const signedDelta = Number.isFinite(delta)
      ? `${delta >= 0 ? '+' : ''}${delta}`
      : '0';

    return {
      id: mut.id,
      clientMutationId: mut.clientMutationId,
      type: mut.type,
      typeLabel,
      status: mut.status,
      isConflict,
      title: matchedItem ? `${matchedItem.name} (${matchedItem.sku})` : `Item ${adj.inventoryItemId || 'Unknown'}`,
      subtitle: `${adj.movementType || 'adjustment'} · Delta ${signedDelta}${
        adj.reference ? ` · Ref ${adj.reference}` : ''
      }`,
      receiptNumber: adj.reference || null,
      customerName: null,
      paymentStatus: null,
      itemCount: 1,
      amount: null,
      createdAt: mut.createdAt,
      retryCount: mut.retryCount,
      errorMessage: mut.errorMessage ?? null,
      diagnosisHint,
    };
  }

  return {
    id: mut.id,
    clientMutationId: mut.clientMutationId,
    type: mut.type,
    typeLabel,
    status: mut.status,
    isConflict,
    title: typeLabel,
    subtitle: mut.endpoint,
    receiptNumber: null,
    customerName: null,
    paymentStatus: null,
    itemCount: null,
    amount: null,
    createdAt: mut.createdAt,
    retryCount: mut.retryCount,
    errorMessage: mut.errorMessage ?? null,
    diagnosisHint,
  };
}

export function filterOfflineMutations(
  summaries: OfflineMutationSummary[],
  options: { filter: OfflineSyncFilter; query: string },
): OfflineMutationSummary[] {
  const q = options.query.trim().toLowerCase();
  return summaries.filter((item) => {
    if (options.filter === 'pending' && item.isConflict) return false;
    if (options.filter === 'conflicts' && !item.isConflict) return false;
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.subtitle.toLowerCase().includes(q) ||
      item.typeLabel.toLowerCase().includes(q) ||
      item.clientMutationId.toLowerCase().includes(q) ||
      (item.errorMessage || '').toLowerCase().includes(q)
    );
  });
}

export function buildEditedMutationPayload(
  mut: OfflineMutation,
  draft: MutationEditDraft,
): { payload: unknown; error?: string } {
  if (draft.rawPayloadJson !== undefined && draft.rawPayloadJson.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(draft.rawPayloadJson);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { payload: mut.payload, error: 'Payload JSON must be an object.' };
      }
      return { payload: parsed };
    } catch {
      return { payload: mut.payload, error: 'Invalid JSON syntax in payload editor.' };
    }
  }

  if (mut.type === 'CREATE_TRANSACTION' && mut.payload && typeof mut.payload === 'object') {
    const prev = mut.payload as Transaction;
    const nextTotal =
      draft.totalAmount !== undefined && Number.isFinite(draft.totalAmount) && draft.totalAmount >= 0
        ? Number(draft.totalAmount.toFixed(2))
        : prev.totalAmount;
    const nextPaid =
      draft.amountPaid !== undefined && Number.isFinite(draft.amountPaid) && draft.amountPaid >= 0
        ? Number(draft.amountPaid.toFixed(2))
        : prev.amountPaid;
    const nextBalanceDue = Math.max(0, Number((nextTotal - nextPaid).toFixed(2)));
    const nextChange = Math.max(0, Number((nextPaid - nextTotal).toFixed(2)));

    const nextTxn: Transaction = {
      ...prev,
      receiptNumber:
        draft.receiptNumber !== undefined && draft.receiptNumber.trim()
          ? draft.receiptNumber.trim()
          : prev.receiptNumber,
      notes: draft.notes !== undefined ? draft.notes : prev.notes,
      paymentStatus: draft.paymentStatus ?? prev.paymentStatus,
      totalAmount: nextTotal,
      amountPaid: nextPaid,
      balanceDue: nextBalanceDue,
      changeAmount: nextChange,
      ...(draft.useWalkInCustomer
        ? {
            customerId: null,
            customerName: 'Walk-in Customer',
          }
        : {}),
      ...(draft.resetLoyaltyRedemption
        ? {
            loyaltyPointsRedeemed: 0,
            loyaltyDiscountAmount: 0,
          }
        : {}),
    };
    return { payload: nextTxn };
  }

  if (mut.type === 'ADJUST_INVENTORY' && mut.payload && typeof mut.payload === 'object') {
    const prev = mut.payload as Record<string, unknown>;
    const nextDelta =
      draft.quantityDelta !== undefined && Number.isFinite(draft.quantityDelta)
        ? Number(draft.quantityDelta)
        : Number(prev.quantityDelta ?? 0);

    if (!Number.isFinite(nextDelta) || nextDelta <= 0) {
      return { payload: mut.payload, error: 'Adjustment quantity must be greater than zero.' };
    }

    return {
      payload: {
        ...prev,
        ...(draft.movementType ? { movementType: draft.movementType } : {}),
        quantityDelta: nextDelta,
        ...(draft.reference !== undefined ? { reference: draft.reference } : {}),
        ...(draft.note !== undefined ? { note: draft.note } : {}),
      },
    };
  }

  return { payload: mut.payload };
}
