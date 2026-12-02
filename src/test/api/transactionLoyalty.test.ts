// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import type { Express } from 'express';

describe('Transaction schema, customer reference & loyalty points API', () => {
  let tmpDataDir: string;
  let app: Express;
  let dbInstance: typeof import('../../server/db.ts')['db'];
  let mapTransactionRowFn: typeof import('../../server/mappers.ts')['mapTransactionRow'];
  let closeDatabaseFn: () => void;
  let adminToken = '';
  let customerId = '';

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printshop-txn-loyalty-'));
    process.env.PRINTSHOP_DATA_DIR = tmpDataDir;

    const dbModule = await import('../../server/db.ts');
    dbModule.initDatabase();
    dbInstance = dbModule.db;
    closeDatabaseFn = dbModule.closeDatabase;

    const mappersModule = await import('../../server/mappers.ts');
    mapTransactionRowFn = mappersModule.mapTransactionRow;

    const appModule = await import('../../server/app.ts');
    app = appModule.createApiApp();

    const setupRes = await request(app).post('/api/auth/setup-admin').send({
      username: 'admin',
      fullName: 'Store Admin',
      email: 'admin@loyalty.local',
      password: 'Password123!',
      pin: '1234',
    });
    if (setupRes.status !== 201) {
      throw new Error(`Setup admin failed with status ${setupRes.status}`);
    }
    adminToken = setupRes.body.token as string;

    const custRes = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Marco Polo',
        phone: '+63 917 888 0011',
        email: 'marco@design.local',
        group: 'corporate',
      });
    if (custRes.status !== 201) {
      throw new Error(`Customer create failed with status ${custRes.status}`);
    }
    customerId = custRes.body.id as string;
  });

  afterAll(() => {
    closeDatabaseFn?.();
    if (tmpDataDir && fs.existsSync(tmpDataDir)) {
      fs.rmSync(tmpDataDir, { recursive: true, force: true });
    }
    delete process.env.PRINTSHOP_DATA_DIR;
  });

  it('includes customer_reference_json and loyalty_points_earned in the SQLite transactions schema', () => {
    const columns = dbInstance.prepare('PRAGMA table_info(transactions)').all() as Array<{
      name: string;
    }>;
    const columnNames = columns.map((c) => c.name);
    expect(columnNames).toContain('customer_reference_json');
    expect(columnNames).toContain('loyalty_points_earned');
    expect(columnNames).toContain('loyalty_points_redeemed');
    expect(columnNames).toContain('loyalty_discount_amount');

    // Legacy row without customer_reference_json still maps safely via fallback
    const legacyMapped = mapTransactionRowFn({
      id: 'txn_legacy_1',
      receipt_number: 'OR-LEGACY-1',
      client_mutation_id: 'mut_legacy_1',
      type: 'sale',
      customer_id: 'cust_legacy',
      customer_name: 'Legacy Client',
      customer_reference_json: '{}',
      loyalty_points_earned: 15,
      cashier_id: 'usr-1',
      cashier_name: 'Cashier',
      shift_id: null,
      items_json: '[]',
      subtotal: 150,
      item_discounts_total: 0,
      order_discount_type: 'none',
      order_discount_value: 0,
      order_discount_amount: 0,
      tax_amount: 0,
      total_amount: 150,
      amount_paid: 150,
      change_amount: 0,
      balance_due: 0,
      payment_status: 'paid',
      payments_json: '[]',
      notes: '',
      sync_status: 'synced',
      is_demo: 0,
      created_at: '2026-11-01T00:00:00.000Z',
    });

    expect(legacyMapped.customerReference).toEqual({
      customerId: 'cust_legacy',
      name: 'Legacy Client',
      phone: '',
      email: '',
      group: 'regular',
      referenceCode: 'cust_legacy',
    });
    expect(legacyMapped.loyaltyPointsEarned).toBe(15);
  });

  it('persists structured customerReference and total-based loyaltyPointsEarned on sales, awards 0 on quotations/walk-ins, and reverses on refund', async () => {
    // 1. Sale linked only via customerReference.customerId with total 455 -> 45 points
    const saleRes = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-loyalty-sale-1',
        customerReference: {
          customerId,
          referenceCode: 'CORP-MARCO-01',
        },
        items: [
          {
            id: 'ci-1',
            serviceId: 'srv-1',
            sku: 'PRT-1',
            serviceName: 'Corporate Brochure',
            pricingMethod: 'per_piece',
            unitLabel: 'pc',
            unitPrice: 45.5,
            effectiveQuantity: 10,
            displaySummary: '10 pcs',
            config: {
              quantity: 10,
              pages: 1,
              copies: 1,
              width: 1,
              height: 1,
              dimensionUnit: 'ft',
              selectedAttributes: {},
              isRush: false,
              designFee: 0,
              laborFee: 0,
              notes: '',
            },
            discountType: 'none',
            discountValue: 0,
            lineSubtotal: 455,
            lineDiscount: 0,
            lineTotal: 455,
            costTotal: 150,
            requiresProductionJob: false,
            consumables: [],
          },
        ],
        subtotal: 455,
        itemDiscountsTotal: 0,
        orderDiscountType: 'none',
        orderDiscountValue: 0,
        orderDiscountAmount: 0,
        taxAmount: 0,
        totalAmount: 455,
        amountPaid: 200,
        changeAmount: 0,
        balanceDue: 255,
        paymentStatus: 'partial',
        payments: [
          {
            id: 'pay-1',
            methodId: 'cash',
            methodName: 'Cash',
            methodType: 'cash',
            amount: 200,
            referenceNumber: '',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
        ],
      });

    expect(saleRes.status).toBe(201);
    const createdTxn = saleRes.body.transaction;
    expect(createdTxn.customerId).toBe(customerId);
    expect(createdTxn.customerName).toBe('Marco Polo');
    expect(createdTxn.customerReference).toEqual({
      customerId,
      name: 'Marco Polo',
      phone: '+63 917 888 0011',
      email: 'marco@design.local',
      group: 'corporate',
      referenceCode: 'CORP-MARCO-01',
    });
    expect(createdTxn.loyaltyPointsEarned).toBe(45);

    // 2. Quotation for same customer earns 0 points
    const quoteRes = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'quotation',
        clientMutationId: 'mut-loyalty-quote-1',
        customerId,
        items: createdTxn.items,
        subtotal: 455,
        totalAmount: 455,
        paymentStatus: 'unpaid',
      });
    expect(quoteRes.status).toBe(201);
    expect(quoteRes.body.transaction.loyaltyPointsEarned).toBe(0);

    // 3. Walk-in sale earns 0 points and stores walk_in customerReference
    const walkInRes = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-loyalty-walkin-1',
        items: createdTxn.items,
        subtotal: 455,
        totalAmount: 455,
        paymentStatus: 'paid',
        payments: [
          {
            id: 'pay-w',
            methodId: 'cash',
            methodName: 'Cash',
            methodType: 'cash',
            amount: 455,
            referenceNumber: '',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
        ],
      });
    expect(walkInRes.status).toBe(201);
    expect(walkInRes.body.transaction.loyaltyPointsEarned).toBe(0);
    expect(walkInRes.body.transaction.customerReference).toEqual({
      customerId: null,
      name: 'Walk-in Customer',
      phone: '',
      email: '',
      group: 'walk_in',
      referenceCode: 'WALK-IN',
    });

    // Customer now has 45 points from the sale
    const bootstrapMid = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    const custMid = (
      bootstrapMid.body.customers as Array<{ id: string; loyaltyPoints: number }>
    ).find((c) => c.id === customerId)!;
    expect(custMid.loyaltyPoints).toBe(45);

    // 4. Refund reverses exact 45 points stored on the transaction
    const refundRes = await request(app)
      .post(`/api/transactions/${createdTxn.id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Client cancelled corporate run' });
    expect(refundRes.status).toBe(200);

    const bootstrapAfter = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    const custAfter = (
      bootstrapAfter.body.customers as Array<{ id: string; loyaltyPoints: number }>
    ).find((c) => c.id === customerId)!;
    expect(custAfter.loyaltyPoints).toBe(0);
  });

  it('redeems loyalty points to discount sale total, prevents over-redemption/tampering, and restores points on void', async () => {
    const custRes = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Redemption Client',
        phone: '+63 917 222 3344',
        loyaltyPoints: 150,
      });
    expect(custRes.status).toBe(201);
    const redeemCustId = custRes.body.id as string;

    // 1. Rejects over-redemption exceeding available points
    const overBalanceRes = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-redeem-over-balance',
        customerId: redeemCustId,
        loyaltyPointsRedeemed: 200,
        items: [
          {
            id: 'ci-r1',
            serviceId: 'srv-r1',
            sku: 'PRT-R1',
            serviceName: 'Flyers',
            pricingMethod: 'per_piece',
            unitLabel: 'pc',
            unitPrice: 5,
            effectiveQuantity: 100,
            displaySummary: '100 pcs',
            config: {
              quantity: 100,
              pages: 1,
              copies: 1,
              width: 1,
              height: 1,
              dimensionUnit: 'ft',
              selectedAttributes: {},
              isRush: false,
              designFee: 0,
              laborFee: 0,
              notes: '',
            },
            discountType: 'none',
            discountValue: 0,
            lineSubtotal: 500,
            lineDiscount: 0,
            lineTotal: 500,
            costTotal: 150,
            requiresProductionJob: false,
            consumables: [],
          },
        ],
        subtotal: 500,
        itemDiscountsTotal: 0,
        orderDiscountType: 'none',
        orderDiscountValue: 0,
        orderDiscountAmount: 0,
        taxAmount: 0,
        totalAmount: 300,
        paymentStatus: 'paid',
        payments: [
          {
            id: 'pay-over',
            methodId: 'cash',
            methodName: 'Cash',
            methodType: 'cash',
            amount: 300,
            referenceNumber: '',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
        ],
      });
    expect(overBalanceRes.status).toBe(400);
    expect(overBalanceRes.body.error).toMatch(/insufficient loyalty points/i);

    // 2. Rejects redemption for walk-in customers
    const walkInRedeemRes = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-redeem-walkin',
        loyaltyPointsRedeemed: 10,
        items: [
          {
            id: 'ci-r2',
            serviceId: 'srv-r1',
            sku: 'PRT-R1',
            serviceName: 'Flyers',
            pricingMethod: 'per_piece',
            unitLabel: 'pc',
            unitPrice: 5,
            effectiveQuantity: 20,
            displaySummary: '20 pcs',
            config: {
              quantity: 20,
              pages: 1,
              copies: 1,
              width: 1,
              height: 1,
              dimensionUnit: 'ft',
              selectedAttributes: {},
              isRush: false,
              designFee: 0,
              laborFee: 0,
              notes: '',
            },
            discountType: 'none',
            discountValue: 0,
            lineSubtotal: 100,
            lineDiscount: 0,
            lineTotal: 100,
            costTotal: 30,
            requiresProductionJob: false,
            consumables: [],
          },
        ],
        subtotal: 100,
        totalAmount: 90,
        paymentStatus: 'paid',
        payments: [],
      });
    expect(walkInRedeemRes.status).toBe(400);

    // 3. Valid redemption: 500 subtotal - 100 redeemed pts -> server enforces totalAmount=400 (even if client sends tampered loyaltyDiscountAmount/totalAmount)
    const redeemRes = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-redeem-valid-1',
        customerId: redeemCustId,
        loyaltyPointsRedeemed: 100,
        loyaltyDiscountAmount: 999,
        items: [
          {
            id: 'ci-r3',
            serviceId: 'srv-r1',
            sku: 'PRT-R1',
            serviceName: 'Flyers',
            pricingMethod: 'per_piece',
            unitLabel: 'pc',
            unitPrice: 5,
            effectiveQuantity: 100,
            displaySummary: '100 pcs',
            config: {
              quantity: 100,
              pages: 1,
              copies: 1,
              width: 1,
              height: 1,
              dimensionUnit: 'ft',
              selectedAttributes: {},
              isRush: false,
              designFee: 0,
              laborFee: 0,
              notes: '',
            },
            discountType: 'none',
            discountValue: 0,
            lineSubtotal: 500,
            lineDiscount: 0,
            lineTotal: 500,
            costTotal: 150,
            requiresProductionJob: false,
            consumables: [],
          },
        ],
        subtotal: 500,
        itemDiscountsTotal: 0,
        orderDiscountType: 'none',
        orderDiscountValue: 0,
        orderDiscountAmount: 0,
        taxAmount: 0,
        totalAmount: 1,
        paymentStatus: 'paid',
        payments: [
          {
            id: 'pay-r3',
            methodId: 'cash',
            methodName: 'Cash',
            methodType: 'cash',
            amount: 400,
            referenceNumber: '',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
        ],
      });
    expect(redeemRes.status).toBe(201);
    const redeemedTxn = redeemRes.body.transaction;
    expect(redeemedTxn.loyaltyPointsRedeemed).toBe(100);
    expect(redeemedTxn.loyaltyDiscountAmount).toBe(100);
    expect(redeemedTxn.totalAmount).toBe(400);
    expect(redeemedTxn.loyaltyPointsEarned).toBe(40);
    expect(redeemedTxn.paymentStatus).toBe('paid');

    // Customer balance: started at 150, redeemed 100, earned 40 => 90
    const bootAfterRedeem = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    const custAfterRedeem = (
      bootAfterRedeem.body.customers as Array<{ id: string; loyaltyPoints: number }>
    ).find((c) => c.id === redeemCustId)!;
    expect(custAfterRedeem.loyaltyPoints).toBe(90);

    // 4. Voiding the transaction reverses earned (40) and restores redeemed (100) => 150
    const voidRes = await request(app)
      .post(`/api/transactions/${redeemedTxn.id}/void`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Order cancelled after checkout' });
    expect(voidRes.status).toBe(200);

    const bootAfterVoid = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    const custAfterVoid = (
      bootAfterVoid.body.customers as Array<{ id: string; loyaltyPoints: number }>
    ).find((c) => c.id === redeemCustId)!;
    expect(custAfterVoid.loyaltyPoints).toBe(150);
  });
});
