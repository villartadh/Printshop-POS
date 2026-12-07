// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import type { Express } from 'express';

describe('RBAC permissions, PIN-only login, and regional/category tax API', () => {
  let tmpDataDir: string;
  let app: Express;
  let closeDatabaseFn: () => void;

  let adminToken = '';
  let managerToken = '';
  let cashierId = '';
  let cashierToken = '';

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printshop-rbac-tax-'));
    process.env.PRINTSHOP_DATA_DIR = tmpDataDir;

    const dbModule = await import('../../server/db.ts');
    dbModule.initDatabase();
    closeDatabaseFn = dbModule.closeDatabase;

    const appModule = await import('../../server/app.ts');
    app = appModule.createApiApp();

    const setupRes = await request(app).post('/api/auth/setup-admin').send({
      username: 'owner',
      fullName: 'Shop Owner',
      email: 'owner@shop.local',
      password: 'Password123!',
      pin: '1111',
    });
    if (setupRes.status !== 201) {
      throw new Error(`Setup admin failed with status ${setupRes.status}`);
    }
    adminToken = setupRes.body.token as string;

    const mgrRes = await request(app)
      .post('/api/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'manager1',
        fullName: 'Lead Manager',
        role: 'manager',
        password: 'Password123!',
        pin: '2222',
      });
    if (mgrRes.status !== 201) {
      throw new Error(`Manager user create failed with status ${mgrRes.status}`);
    }

    const cashRes = await request(app)
      .post('/api/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'cashier1',
        fullName: 'Front Cashier',
        role: 'cashier',
        password: 'Password123!',
        pin: '4321',
      });
    if (cashRes.status !== 201) {
      throw new Error(`Cashier user create failed with status ${cashRes.status}`);
    }
    cashierId = cashRes.body.id as string;
  });

  afterAll(() => {
    closeDatabaseFn?.();
    if (tmpDataDir && fs.existsSync(tmpDataDir)) {
      fs.rmSync(tmpDataDir, { recursive: true, force: true });
    }
    delete process.env.PRINTSHOP_DATA_DIR;
  });

  it('requires username or userId for PIN login and rejects invalid PINs', async () => {
    const missingUserRes = await request(app).post('/api/auth/pin-login').send({
      pin: '4321',
    });
    expect(missingUserRes.status).toBe(400);

    const pinLoginRes = await request(app).post('/api/auth/pin-login').send({
      username: 'cashier1',
      pin: '4321',
    });
    expect(pinLoginRes.status).toBe(200);
    expect(pinLoginRes.body.user.username).toBe('cashier1');
    expect(pinLoginRes.body.user.role).toBe('cashier');
    cashierToken = pinLoginRes.body.token as string;

    const mgrLoginRes = await request(app).post('/api/auth/pin-login').send({
      username: 'manager1',
      pin: '2222',
    });
    expect(mgrLoginRes.status).toBe(200);
    expect(mgrLoginRes.body.user.username).toBe('manager1');
    managerToken = mgrLoginRes.body.token as string;

    const badPinRes = await request(app).post('/api/auth/pin-login').send({
      username: 'cashier1',
      pin: '9999',
    });
    expect(badPinRes.status).toBe(401);
  });

  it('enforces configurable role permissions & user overrides server-side across POS/inventory/settings', async () => {
    // 1. Cashier creates a sale
    const saleRes = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-rbac-sale-1',
        items: [
          {
            id: 'ci-rbac-1',
            serviceId: 'srv-bw-print',
            sku: 'PRT-BW-01',
            serviceName: 'B&W Print',
            pricingMethod: 'per_page',
            unitLabel: 'page',
            unitPrice: 10,
            effectiveQuantity: 10,
            displaySummary: '10 pages',
            config: {
              quantity: 10,
              pages: 10,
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
        itemDiscountsTotal: 0,
        orderDiscountType: 'none',
        orderDiscountValue: 0,
        orderDiscountAmount: 0,
        taxAmount: 0,
        totalAmount: 100,
        paymentStatus: 'paid',
        payments: [
          {
            id: 'pay-rbac-1',
            methodId: 'cash',
            methodName: 'Cash',
            methodType: 'cash',
            amount: 100,
            referenceNumber: '',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
        ],
      });
    expect(saleRes.status).toBe(201);
    const txnId = saleRes.body.transaction.id as string;

    // 2. Cashier defaults: cannot refund (403) or adjust inventory (403)
    const deniedRefund = await request(app)
      .post(`/api/transactions/${txnId}/refund`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ reason: 'Unauthorized attempt' });
    expect(deniedRefund.status).toBe(403);

    const invBoot = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    const firstInvId = (invBoot.body.inventory as Array<{ id: string }>)[0].id;
    const currentSettings = invBoot.body.settings as Record<string, unknown>;

    const deniedAdjust = await request(app)
      .post(`/api/inventory/${firstInvId}/adjust`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ movementType: 'purchase', quantityDelta: 5, note: 'Cashier test' });
    expect(deniedAdjust.status).toBe(403);

    // 3. Manager cannot modify rolePermissions (only manage_users / owner can)
    const mgrEscalate = await request(app)
      .put('/api/settings')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        ...currentSettings,
        rolePermissions: {
          ...(currentSettings.rolePermissions as Record<string, unknown>),
          manager: {
            manage_users: true,
          },
        },
      });
    expect(mgrEscalate.status).toBe(403);

    // 4. Owner grants allow_refunds to cashier role & modify_inventory override to cashier1 user
    const grantRoleRes = await request(app)
      .put('/api/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ...currentSettings,
        rolePermissions: {
          ...(currentSettings.rolePermissions as Record<string, Record<string, boolean>>),
          cashier: {
            ...(currentSettings.rolePermissions as Record<string, Record<string, boolean>>).cashier,
            allow_refunds: true,
          },
        },
      });
    expect(grantRoleRes.status).toBe(200);

    const grantUserRes = await request(app)
      .patch(`/api/auth/users/${cashierId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customPermissions: {
          modify_inventory: true,
        },
      });
    expect(grantUserRes.status).toBe(200);
    expect(grantUserRes.body.customPermissions.modify_inventory).toBe(true);

    // 5. Cashier can now refund & adjust stock!
    const allowedRefund = await request(app)
      .post(`/api/transactions/${txnId}/refund`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ reason: 'Owner enabled cashier refunds' });
    expect(allowedRefund.status).toBe(200);
    expect(allowedRefund.body.paymentStatus).toBe('refunded');

    const allowedAdjust = await request(app)
      .post(`/api/inventory/${firstInvId}/adjust`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ movementType: 'purchase', quantityDelta: 5, note: 'Override enabled' });
    expect(allowedAdjust.status).toBe(200);
  });

  it('computes and persists regional & product category tax breakdown on transactions', async () => {
    const bootRes = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    const settings = bootRes.body.settings;
    const services = bootRes.body.services as Array<{ id: string; categoryId: string; name: string; sku: string }>;
    const categories = bootRes.body.categories as Array<{ id: string; name: string }>;

    const printCatId = categories[0]?.id || 'cat-doc';
    const secondCatId = categories[1]?.id || 'cat-large';

    const updateTaxRes = await request(app)
      .put('/api/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ...settings,
        taxAndCurrency: {
          ...settings.taxAndCurrency,
          taxEnabled: true,
          taxName: 'VAT',
          taxRatePercent: 12,
          taxInclusive: false,
          activeRegionId: 'reg-north',
          regionalTaxRates: [
            {
              id: 'reg-north',
              name: 'Northern Metro',
              taxName: 'Metro Sales Tax',
              ratePercent: 8,
              taxInclusive: false,
              isDefault: true,
            },
          ],
          categoryTaxRates: {
            [secondCatId]: {
              categoryId: secondCatId,
              taxName: 'Signage Levy',
              ratePercent: 15,
              taxExempt: false,
            },
          },
        },
      });
    expect(updateTaxRes.status).toBe(200);

    const srvPrint = services.find((s) => s.categoryId === printCatId) || services[0];
    const srvSign = services.find((s) => s.categoryId === secondCatId) || services[1] || services[0];

    const txnRes = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-tax-breakdown-1',
        taxRegionId: 'reg-north',
        items: [
          {
            id: 'ci-tax-1',
            serviceId: srvPrint.id,
            categoryId: printCatId,
            sku: srvPrint.sku,
            serviceName: srvPrint.name,
            pricingMethod: 'fixed',
            unitLabel: 'pc',
            unitPrice: 100,
            effectiveQuantity: 1,
            displaySummary: '1 pc',
            config: {
              quantity: 1,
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
            costTotal: 40,
            requiresProductionJob: false,
            consumables: [],
          },
          {
            id: 'ci-tax-2',
            serviceId: srvSign.id,
            categoryId: secondCatId,
            sku: srvSign.sku,
            serviceName: srvSign.name,
            pricingMethod: 'fixed',
            unitLabel: 'pc',
            unitPrice: 200,
            effectiveQuantity: 1,
            displaySummary: '1 pc',
            config: {
              quantity: 1,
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
            lineSubtotal: 200,
            lineDiscount: 0,
            lineTotal: 200,
            costTotal: 80,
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
        paymentStatus: 'paid',
        payments: [
          {
            id: 'pay-tax-1',
            methodId: 'cash',
            methodName: 'Cash',
            methodType: 'cash',
            amount: 338,
            referenceNumber: '',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
        ],
      });

    // Server calculates: 100 * 8% (8) + 200 * 15% (30) = 38 tax -> 338 totalAmount
    expect(txnRes.status).toBe(201);
    const saved = txnRes.body.transaction;
    expect(saved.taxRegionId).toBe('reg-north');
    expect(saved.taxRegionName).toBe('Northern Metro');
    expect(saved.taxAmount).toBe(38);
    expect(saved.totalAmount).toBe(338);
    expect(saved.taxBreakdown).toHaveLength(2);
    expect(saved.taxBreakdown.map((b: { taxAmount: number }) => b.taxAmount)).toEqual([8, 30]);

    const listRes = await request(app)
      .get('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    const fetched = (listRes.body.transactions as Array<{ id: string; taxBreakdown?: unknown[] }>).find(
      (t) => t.id === saved.id,
    );
    expect(fetched).toBeDefined();
    expect(fetched?.taxBreakdown).toHaveLength(2);
  });
});
