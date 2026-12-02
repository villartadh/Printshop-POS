import { describe, expect, it } from 'vitest';
import {
  LOYALTY_AMOUNT_PER_POINT,
  LOYALTY_REDEEM_VALUE_PER_POINT,
  buildCustomerReference,
  calculateLoyaltyPoints,
  calculateLoyaltyRedemption,
} from '../../shared/pricingEngine.ts';
import type { Customer } from '../../shared/types.ts';

describe('Transaction customer reference & loyalty point helpers', () => {
  it('builds a structured customerReference from an existing customer profile', () => {
    const customer: Customer = {
      id: 'cust-101',
      name: 'Elena Vance',
      phone: '+63 917 555 0199',
      email: 'elena@print.local',
      address: 'Makati',
      group: 'vip',
      discountPercent: 10,
      loyaltyPoints: 240,
      outstandingBalance: 0,
      totalSpent: 2400,
      notes: '',
      createdAt: '2026-11-01T00:00:00.000Z',
    };

    expect(buildCustomerReference(customer)).toEqual({
      customerId: 'cust-101',
      name: 'Elena Vance',
      phone: '+63 917 555 0199',
      email: 'elena@print.local',
      group: 'vip',
      referenceCode: 'cust-101',
    });

    expect(buildCustomerReference(customer, null, null, 'VIP-2026-01').referenceCode).toBe(
      'VIP-2026-01',
    );
  });

  it('builds a walk-in customerReference fallback when no customer is attached', () => {
    expect(buildCustomerReference(null)).toEqual({
      customerId: null,
      name: 'Walk-in Customer',
      phone: '',
      email: '',
      group: 'walk_in',
      referenceCode: 'WALK-IN',
    });
  });

  it('calculates loyalty points based on transaction total only for completed customer sales', () => {
    expect(LOYALTY_AMOUNT_PER_POINT).toBe(10);
    expect(
      calculateLoyaltyPoints(249.99, { transactionType: 'sale', hasCustomer: true }),
    ).toBe(24);
    expect(
      calculateLoyaltyPoints(250, { transactionType: 'sale', hasCustomer: true }),
    ).toBe(25);
    expect(
      calculateLoyaltyPoints(500, { transactionType: 'quotation', hasCustomer: true }),
    ).toBe(0);
    expect(
      calculateLoyaltyPoints(500, { transactionType: 'held', hasCustomer: true }),
    ).toBe(0);
    expect(
      calculateLoyaltyPoints(500, { transactionType: 'sale', hasCustomer: false }),
    ).toBe(0);
    expect(
      calculateLoyaltyPoints(-100, { transactionType: 'sale', hasCustomer: true }),
    ).toBe(0);
  });

  it('calculates loyalty point redemption discounts capped by available points and order total', () => {
    expect(LOYALTY_REDEEM_VALUE_PER_POINT).toBe(1);

    // Partial redemption within available balance and order total
    expect(
      calculateLoyaltyRedemption(500, 300, 120, { transactionType: 'sale', hasCustomer: true }),
    ).toEqual({
      pointsRedeemed: 120,
      maxRedeemablePoints: 300,
      discountAmount: 120,
      finalTotalAmount: 380,
    });

    // Clamps requested points to available balance
    expect(
      calculateLoyaltyRedemption(500, 80, 200, { transactionType: 'sale', hasCustomer: true }),
    ).toEqual({
      pointsRedeemed: 80,
      maxRedeemablePoints: 80,
      discountAmount: 80,
      finalTotalAmount: 420,
    });

    // Clamps maxRedeemablePoints and pointsRedeemed to whole-point order total floor
    expect(
      calculateLoyaltyRedemption(250.5, 1000, 500, { transactionType: 'sale', hasCustomer: true }),
    ).toEqual({
      pointsRedeemed: 250,
      maxRedeemablePoints: 250,
      discountAmount: 250,
      finalTotalAmount: 0.5,
    });

    // Disallows redemption on quotations or walk-ins
    expect(
      calculateLoyaltyRedemption(500, 200, 50, { transactionType: 'quotation', hasCustomer: true }),
    ).toEqual({
      pointsRedeemed: 0,
      maxRedeemablePoints: 0,
      discountAmount: 0,
      finalTotalAmount: 500,
    });
    expect(
      calculateLoyaltyRedemption(500, 200, 50, { transactionType: 'sale', hasCustomer: false }),
    ).toEqual({
      pointsRedeemed: 0,
      maxRedeemablePoints: 0,
      discountAmount: 0,
      finalTotalAmount: 500,
    });
  });
});
