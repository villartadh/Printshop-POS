import {
  LOYALTY_AMOUNT_PER_POINT,
  LOYALTY_REDEEM_VALUE_PER_POINT,
  calculateLoyaltyPoints,
  calculateLoyaltyRedemption,
} from './pricingEngine.ts';
import type { Customer, Transaction } from './types.ts';

export interface CustomerPurchaseRecord {
  id: string;
  receiptNumber: string;
  createdAt: string;
  totalAmount: number;
  loyaltyPointsEarned: number;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountAmount: number;
  paymentStatus: Transaction['paymentStatus'];
  itemCount: number;
}

export interface CustomerRewardsSummary {
  customerId: string;
  currentPointsBalance: number;
  redeemableCurrencyValue: number;
  amountPerPoint: number;
  valuePerPoint: number;
  totalPurchasesCount: number;
  totalLifetimeSpend: number;
  totalPointsEarnedFromHistory: number;
  totalPointsRedeemedFromHistory: number;
  lastPurchaseAt: string | null;
  recentPurchases: CustomerPurchaseRecord[];
}

export interface CheckoutRewardsProjection {
  currentBalance: number;
  redeemableValue: number;
  pointsRedeemed: number;
  maxRedeemablePoints: number;
  discountAmount: number;
  payableTotal: number;
  pointsEarnedThisOrder: number;
  projectedBalanceAfterOrder: number;
  rewardsSummary: CustomerRewardsSummary | null;
}

export function calculateOrderLoyaltyPoints(
  orderTotal: number,
  options?: {
    transactionType?: Transaction['type'];
    hasCustomer?: boolean;
    amountPerPoint?: number;
  },
): number {
  return calculateLoyaltyPoints(orderTotal, options);
}

/**
 * Aggregates purchase history and loyalty ledger balances for a linked customer.
 */
export function summarizeCustomerRewards(
  customer: Pick<Customer, 'id' | 'loyaltyPoints' | 'totalSpent'> | null | undefined,
  transactions: Transaction[],
  options?: {
    recentLimit?: number;
    amountPerPoint?: number;
    valuePerPoint?: number;
  },
): CustomerRewardsSummary | null {
  if (!customer || !customer.id) return null;

  const amountPerPoint =
    options?.amountPerPoint && options.amountPerPoint > 0
      ? options.amountPerPoint
      : LOYALTY_AMOUNT_PER_POINT;
  const valuePerPoint =
    options?.valuePerPoint && options.valuePerPoint > 0
      ? options.valuePerPoint
      : LOYALTY_REDEEM_VALUE_PER_POINT;
  const recentLimit = Math.max(1, options?.recentLimit ?? 10);

  const safeTxns = Array.isArray(transactions) ? transactions : [];
  const customerSales = safeTxns
    .filter((t) => {
      if (!t || t.type !== 'sale') return false;
      const matchesCustomer =
        t.customerId === customer.id || t.customerReference?.customerId === customer.id;
      return matchesCustomer;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const activeSales = customerSales.filter(
    (t) => t.paymentStatus !== 'voided' && t.paymentStatus !== 'refunded',
  );

  const historySpend = Number(
    activeSales.reduce((sum, t) => sum + Math.max(0, Number(t.totalAmount) || 0), 0).toFixed(2),
  );
  const totalLifetimeSpend = Math.max(historySpend, Math.max(0, Number(customer.totalSpent) || 0));

  const totalPointsEarnedFromHistory = activeSales.reduce(
    (sum, t) => sum + Math.max(0, Math.floor(t.loyaltyPointsEarned ?? 0)),
    0,
  );
  const totalPointsRedeemedFromHistory = activeSales.reduce(
    (sum, t) => sum + Math.max(0, Math.floor(t.loyaltyPointsRedeemed ?? 0)),
    0,
  );

  const recentPurchases: CustomerPurchaseRecord[] = customerSales.slice(0, recentLimit).map((t) => ({
    id: t.id,
    receiptNumber: t.receiptNumber,
    createdAt: t.createdAt,
    totalAmount: Math.max(0, Number(t.totalAmount) || 0),
    loyaltyPointsEarned: Math.max(0, Math.floor(t.loyaltyPointsEarned ?? 0)),
    loyaltyPointsRedeemed: Math.max(0, Math.floor(t.loyaltyPointsRedeemed ?? 0)),
    loyaltyDiscountAmount: Math.max(0, Number(t.loyaltyDiscountAmount ?? 0)),
    paymentStatus: t.paymentStatus,
    itemCount: Array.isArray(t.items) ? t.items.length : 0,
  }));

  const currentPointsBalance = Math.max(0, Math.floor(Number(customer.loyaltyPoints) || 0));

  return {
    customerId: customer.id,
    currentPointsBalance,
    redeemableCurrencyValue: Number((currentPointsBalance * valuePerPoint).toFixed(2)),
    amountPerPoint,
    valuePerPoint,
    totalPurchasesCount: activeSales.length,
    totalLifetimeSpend,
    totalPointsEarnedFromHistory,
    totalPointsRedeemedFromHistory,
    lastPurchaseAt: activeSales[0]?.createdAt ?? null,
    recentPurchases,
  };
}

/**
 * Calculates loyalty redemption, points earned on the current order, and projected balance
 * for display inside the POS checkout view.
 */
export function calculateCheckoutRewardsProjection(params: {
  customer?: Pick<Customer, 'id' | 'loyaltyPoints' | 'totalSpent'> | null;
  hasLinkedCustomer?: boolean;
  availablePoints?: number;
  transactions?: Transaction[];
  orderTotalBeforeLoyalty: number;
  pointsToRedeem?: number;
}): CheckoutRewardsProjection {
  const hasCustomer = Boolean(params.hasLinkedCustomer ?? params.customer?.id);
  const currentBalance = Math.max(
    0,
    Math.floor(params.availablePoints ?? params.customer?.loyaltyPoints ?? 0),
  );
  const requestedPoints = Math.max(0, Math.floor(params.pointsToRedeem ?? 0));

  const redemption = calculateLoyaltyRedemption(
    params.orderTotalBeforeLoyalty,
    currentBalance,
    requestedPoints,
    {
      transactionType: 'sale',
      hasCustomer,
    },
  );

  const pointsEarnedThisOrder = calculateOrderLoyaltyPoints(redemption.finalTotalAmount, {
    transactionType: 'sale',
    hasCustomer,
  });

  const projectedBalanceAfterOrder = hasCustomer
    ? Math.max(0, currentBalance - redemption.pointsRedeemed + pointsEarnedThisOrder)
    : 0;

  const syntheticCustomer = params.customer
    ? params.customer
    : hasCustomer
      ? {
          id: 'linked-customer',
          loyaltyPoints: currentBalance,
          totalSpent: 0,
        }
      : null;

  const rewardsSummary = summarizeCustomerRewards(
    syntheticCustomer,
    params.transactions ?? [],
  );

  return {
    currentBalance,
    redeemableValue: Number((currentBalance * LOYALTY_REDEEM_VALUE_PER_POINT).toFixed(2)),
    pointsRedeemed: redemption.pointsRedeemed,
    maxRedeemablePoints: redemption.maxRedeemablePoints,
    discountAmount: redemption.discountAmount,
    payableTotal: redemption.finalTotalAmount,
    pointsEarnedThisOrder,
    projectedBalanceAfterOrder,
    rewardsSummary,
  };
}
