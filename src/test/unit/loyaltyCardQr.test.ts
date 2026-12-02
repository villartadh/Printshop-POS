import { describe, expect, it } from 'vitest';
import { DEMO_CUSTOMERS, DEMO_INVENTORY, DEMO_SERVICES } from '../../shared/defaults.ts';
import {
  buildLoyaltyMemberCode,
  encodeLoyaltyCardQrPayload,
  matchCustomerFromQrScan,
  matchServiceFromScan,
  parseLoyaltyCardQrPayload,
} from '../../shared/loyaltyCardQr.ts';

describe('loyaltyCardQr codec and matching', () => {
  it('encodes and parses structured loyalty card QR JSON payloads', () => {
    const customer = DEMO_CUSTOMERS[0];
    const memberCode = buildLoyaltyMemberCode(customer);
    expect(memberCode).toMatch(/^MEM-[A-Z0-9]+$/);

    const payload = encodeLoyaltyCardQrPayload(customer, 'MAIN-01');
    const parsed = parseLoyaltyCardQrPayload(payload);

    expect(parsed.isExplicitLoyaltyPayload).toBe(true);
    expect(parsed.customerId).toBe(customer.id);
    expect(parsed.memberCode).toBe(memberCode);
    expect(parsed.storeId).toBe('MAIN-01');

    const match = matchCustomerFromQrScan(payload, DEMO_CUSTOMERS);
    expect(match.customer?.id).toBe(customer.id);
    expect(match.matchedBy).toBe('customer_id');
  });

  it('supports prefixed loyalty QR strings, URL params, member codes, and phone lookup', () => {
    const target = DEMO_CUSTOMERS[1];
    const memberCode = buildLoyaltyMemberCode(target);

    expect(matchCustomerFromQrScan(`PRINTSHOP-LOYALTY:${target.id}`, DEMO_CUSTOMERS)).toMatchObject({
      customer: target,
      matchedBy: 'customer_id',
    });

    expect(
      matchCustomerFromQrScan(`https://shop.local/loyalty?customerId=${target.id}`, DEMO_CUSTOMERS),
    ).toMatchObject({
      customer: target,
      matchedBy: 'customer_id',
    });

    expect(matchCustomerFromQrScan(memberCode, DEMO_CUSTOMERS)).toMatchObject({
      customer: target,
      matchedBy: 'member_code',
    });

    expect(target.phone).toBeTruthy();
    expect(matchCustomerFromQrScan(target.phone, DEMO_CUSTOMERS)).toMatchObject({
      customer: target,
      matchedBy: 'phone',
    });
  });

  it('returns null when QR payload does not match any customer and resolves service SKU & product barcode scans', () => {
    const miss = matchCustomerFromQrScan('PRINTSHOP-LOYALTY:unknown-member', DEMO_CUSTOMERS);
    expect(miss.customer).toBeNull();
    expect(miss.matchedBy).toBeNull();

    const firstService = DEMO_SERVICES[0];
    expect(matchServiceFromScan(firstService.sku, DEMO_SERVICES)?.id).toBe(firstService.id);
    expect(matchServiceFromScan(firstService.barcode || '', DEMO_SERVICES)?.id).toBe(firstService.id);
    expect(
      matchServiceFromScan(`barcode:${firstService.barcode}`, DEMO_SERVICES)?.id,
    ).toBe(firstService.id);
    expect(
      matchServiceFromScan(JSON.stringify({ barcode: firstService.barcode }), DEMO_SERVICES)?.id,
    ).toBe(firstService.id);
    expect(
      matchServiceFromScan(JSON.stringify({ sku: firstService.sku }), DEMO_SERVICES)?.id,
    ).toBe(firstService.id);

    // Linked finished-product inventory barcode fallback
    expect(matchServiceFromScan('480001001005', DEMO_SERVICES, DEMO_INVENTORY)?.id).toBe(
      'srv-id-lace',
    );
    expect(matchServiceFromScan('NON-EXISTENT-SKU', DEMO_SERVICES, DEMO_INVENTORY)).toBeNull();
  });
});
