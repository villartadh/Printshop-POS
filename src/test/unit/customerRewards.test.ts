import { describe, expect, it } from 'vitest';
import {
  calculateCheckoutRewardsProjection,
  calculateOrderLoyaltyPoints,
  summarizeCustomerRewards,
} from '../../shared/customerRewards.ts';
import { DEMO_CUSTOMERS, DEMO_TRANSACTIONS } from '../../shared/defaults.ts';
import type { Customer, Transaction } from '../../shared/types.ts';

function buildCustomerSale(overrides: Partial<Transaction> = {}): Transaction {
  return {
    ...DEMO_TRANSACTIONS[0],
    id: overrides.id ?? 'txn-1',
    receiptNumber: overrides.receiptNumber ?? 'OR-2026-0001',
    type: overrides.type ?? 'sale',
    customerId: overrides.customerId ?? 'cust-1',
    customerName: overrides.customerName ?? 'Ava Reyes',
    totalAmount: overrides.totalAmount ?? 500,
    loyaltyPointsEarned: overrides.loyaltyPointsEarned ?? 50,
    loyaltyPointsRedeemed: overrides.loyaltyPointsRedeemed ?? 0,
    loyaltyDiscountAmount: overrides.loyaltyDiscountAmount ?? 0,
    paymentStatus: overrides.paymentStatus ?? 'paid',
    createdAt: overrides.createdAt ?? '2026-11-25T10:00:00.000Z',
    ...overrides,
  };
}

describe('customerRewards', () => {
  it('calculates loyalty points per order when customer is linked', () => {
    expect(calculateOrderLoyaltyPoints(450, { transactionType: 'sale', hasCustomer: true })).toBe(45);
    expect(calculateOrderLoyaltyPoints(450, { transactionType: 'sale', hasCustomer: false })).toBe(0);
    expect(calculateOrderLoyaltyPoints(450, { transactionType: 'held', hasCustomer: true })).toBe(0);
  });

  it('aggregates purchase history, excludes voided/refunded sales from net spend, and sorts recent orders newest first', () => {
    const customer: Customer = {
      ...DEMO_CUSTOMERS[0],
      id: 'cust-ava',
      name: 'Ava Reyes',
      loyaltyPoints: 320,
      totalSpent: 1500,
    };

    const transactions: Transaction[] = [
      buildCustomerSale({
        id: 't-older',
        receiptNumber: 'OR-1001',
        customerId: 'cust-ava',
        totalAmount: 400,
        loyaltyPointsEarned: 40,
        createdAt: '2026-11-10T09:00:00.000Z',
      }),
      buildCustomerSale({
        id: 't-voided',
        receiptNumber: 'OR-1002',
        customerId: 'cust-ava',
        totalAmount: 999,
        loyaltyPointsEarned: 99,
        paymentStatus: 'voided',
        createdAt: '2026-11-15T12:00:00.000Z',
      }),
      buildCustomerSale({
        id: 't-newer',
        receiptNumber: 'OR-1003',
        customerId: null,
        customerReference: {
          customerId: 'cust-ava',
          name: 'Ava Reyes',
          phone: '',
          email: '',
          group: 'regular',
          referenceCode: 'cust-ava',
        },
        totalAmount: 1100,
        loyaltyPointsEarned: 110,
        loyaltyPointsRedeemed: 25,
        createdAt: '2026-11-28T16:30:00.000Z',
      }),
      buildCustomerSale({
        id: 't-other',
        receiptNumber: 'OR-9999',
        customerId: 'cust-other',
        totalAmount: 2000,
        createdAt: '2026-11-29T10:00:00.000Z',
      }),
    ];

    const summary = summarizeCustomerRewards(customer, transactions);
    expect(summary).not.toBeNull();
    expect(summary?.currentPointsBalance).toBe(320);
    expect(summary?.redeemableCurrencyValue).toBe(320);
    expect(summary?.totalPurchasesCount).toBe(2);
    expect(summary?.totalLifetimeSpend).toBe(1500);
    expect(summary?.totalPointsEarnedFromHistory).toBe(150);
    expect(summary?.totalPointsRedeemedFromHistory).toBe(25);
    expect(summary?.lastPurchaseAt).toBe('2026-11-28T16:30:00.000Z');
    expect(summary?.recentPurchases.map((p) => p.receiptNumber)).toEqual([
      'OR-1003',
      'OR-1002',
      'OR-1001',
    ]);
  });

  it('computes checkout rewards balance, points earned on order, and projected post-checkout balance', () => {
    const customer: Customer = {
      ...DEMO_CUSTOMERS[0],
      id: 'cust-ava',
      loyaltyPoints: 250,
      totalSpent: 1200,
    };

    const transactions: Transaction[] = [
      buildCustomerSale({
        id: 't-1',
        receiptNumber: 'OR-201',
        customerId: 'cust-ava',
        totalAmount: 1200,
        loyaltyPointsEarned: 120,
      }),
    ];

    const noRedeem = calculateCheckoutRewardsProjection({
      customer,
      hasLinkedCustomer: true,
      transactions,
      orderTotalBeforeLoyalty: 500,
      pointsToRedeem: 0,
    });

    expect(noRedeem.currentBalance).toBe(250);
    expect(noRedeem.pointsRedeemed).toBe(0);
    expect(noRedeem.payableTotal).toBe(500);
    expect(noRedeem.pointsEarnedThisOrder).toBe(50);
    expect(noRedeem.projectedBalanceAfterOrder).toBe(300);
    expect(noRedeem.rewardsSummary?.totalPurchasesCount).toBe(1);

    const withRedeem = calculateCheckoutRewardsProjection({
      customer,
      hasLinkedCustomer: true,
      transactions,
      orderTotalBeforeLoyalty: 500,
      pointsToRedeem: 100,
    });

    expect(withRedeem.pointsRedeemed).toBe(100);
    expect(withRedeem.discountAmount).toBe(100);
    expect(withRedeem.payableTotal).toBe(400);
    expect(withRedeem.pointsEarnedThisOrder).toBe(40);
    expect(withRedeem.projectedBalanceAfterOrder).toBe(190);
  });
});
