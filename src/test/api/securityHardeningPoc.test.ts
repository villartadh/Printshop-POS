// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import type { Express } from 'express';

describe('Security Hardening & Exploit Prevention PoC Verification', () => {
  let tmpDataDir: string;
  let app: Express;
  let closeDatabaseFn: () => void;

  let adminToken = '';
  let cashier1Id = '';
  let cashier1Token = '';
  let cashier2Token = '';

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printshop-sec-poc-'));
    process.env.PRINTSHOP_DATA_DIR = tmpDataDir;

    const dbModule = await import('../../server/db.ts');
    dbModule.initDatabase();
    closeDatabaseFn = dbModule.closeDatabase;

    const appModule = await import('../../server/app.ts');
    app = appModule.createApiApp();

    const setupRes = await request(app).post('/api/auth/setup-admin').send({
      username: 'poc_owner',
      fullName: 'PoC Owner',
      password: 'OwnerStrongPassword123!',
      pin: '1357',
    });
    if (setupRes.status !== 201) {
      throw new Error(`Admin setup failed (${setupRes.status})`);
    }
    adminToken = setupRes.body.token as string;

    const cash1Res = await request(app)
      .post('/api/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'poc_cashier_one',
        fullName: 'Cashier One',
        role: 'cashier',
        password: 'Cashier1Password!',
        pin: '2468',
      });
    cashier1Id = cash1Res.body.id as string;

    const cash1Login = await request(app).post('/api/auth/login').send({
      username: 'poc_cashier_one',
      password: 'Cashier1Password!',
    });
    cashier1Token = cash1Login.body.token as string;

    await request(app)
      .post('/api/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'poc_cashier_two',
        fullName: 'Cashier Two',
        role: 'cashier',
        password: 'Cashier2Password!',
        pin: '8642',
      });

    const cash2Login = await request(app).post('/api/auth/login').send({
      username: 'poc_cashier_two',
      password: 'Cashier2Password!',
    });
    cashier2Token = cash2Login.body.token as string;
  });

  afterAll(() => {
    closeDatabaseFn?.();
    if (tmpDataDir && fs.existsSync(tmpDataDir)) {
      fs.rmSync(tmpDataDir, { recursive: true, force: true });
    }
    delete process.env.PRINTSHOP_DATA_DIR;
  });

  it('sets hardened security response headers without breaking iframe previews and restricts /api/docs by role', async () => {
    const healthRes = await request(app)
      .get('/api/health')
      .set('X-Forwarded-Proto', 'https');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['x-powered-by']).toBeUndefined();
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(healthRes.headers['permissions-policy']).toContain('geolocation=()');
    expect(healthRes.headers['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
    expect(healthRes.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(healthRes.headers['x-frame-options']).toBeUndefined();

    const cashierDocs = await request(app)
      .get('/api/docs')
      .set('Authorization', `Bearer ${cashier1Token}`);
    expect(cashierDocs.status).toBe(403);

    const adminDocs = await request(app)
      .get('/api/docs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDocs.status).toBe(200);
  });

  it('blocks SVG branding logo XSS, rejects disguised MIME upload payloads, and enforces upload magic bytes', async () => {
    const bootRes = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    const settings = bootRes.body.settings;

    const svgPayload =
      'data:image/svg+xml;base64,' +
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>').toString('base64');

    const badLogoRes = await request(app)
      .put('/api/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ...settings,
        branding: {
          ...settings.branding,
          logoDataUrl: svgPayload,
        },
      });
    expect(badLogoRes.status).toBe(400);

    const validPngLogo =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const goodLogoRes = await request(app)
      .put('/api/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ...settings,
        branding: {
          ...settings.branding,
          logoDataUrl: validPngLogo,
        },
      });
    expect(goodLogoRes.status).toBe(200);
    expect(goodLogoRes.body.branding.logoDataUrl).toBe(validPngLogo);

    const supRes = await request(app)
      .post('/api/suppliers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Upload Security Co', defaultLeadTimeDays: 2 });
    expect(supRes.status).toBe(201);

    // PoC: upload script disguised as image/png
    const spoofedPngRes = await request(app)
      .post('/api/suppliers/documents')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        supplierId: supRes.body.supplier.id,
        supplierName: 'Upload Security Co',
        docType: 'other',
        title: 'Disguised Payload',
        fileName: 'evil.png',
        mimeType: 'image/png',
        dataBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
      });
    expect(spoofedPngRes.status).toBe(400);

    const realPngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const validPngUpload = await request(app)
      .post('/api/suppliers/documents')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        supplierId: supRes.body.supplier.id,
        supplierName: 'Upload Security Co',
        docType: 'other',
        title: 'Valid PNG Scan',
        fileName: 'scan.png',
        mimeType: 'image/png',
        dataBase64: realPngBytes.toString('base64'),
      });
    expect(validPngUpload.status).toBe(201);
  });

  it('prevents cashier attribution spoofing, cross-cashier shift hijacking, and stripped service consumables', async () => {
    // Open a shift owned by Cashier One
    const c1Shift = await request(app)
      .post('/api/shifts/start')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .send({ openingCash: 100 });
    expect(c1Shift.status).toBe(201);
    const c1ShiftId = c1Shift.body.id as string;

    // Cashier Two cannot move cash or close Cashier One's shift (403)
    const hijackMove = await request(app)
      .post(`/api/shifts/${c1ShiftId}/movement`)
      .set('Authorization', `Bearer ${cashier2Token}`)
      .send({ type: 'cash_out', amount: 50, reason: 'Unauthorized draw' });
    expect(hijackMove.status).toBe(403);

    const hijackClose = await request(app)
      .post(`/api/shifts/${c1ShiftId}/close`)
      .set('Authorization', `Bearer ${cashier2Token}`)
      .send({ actualCash: 100 });
    expect(hijackClose.status).toBe(403);

    // Cashier Two cannot book a sale against Cashier One's open shift (403)
    const hijackTxn = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${cashier2Token}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-shift-hijack-1',
        shiftId: c1ShiftId,
        paymentStatus: 'paid',
        items: [
          {
            id: 'ci-hijack',
            serviceId: 'srv-adhoc',
            sku: 'ADHOC',
            serviceName: 'Flyer',
            pricingMethod: 'per_piece',
            unitLabel: 'pc',
            unitPrice: 10,
            effectiveQuantity: 1,
            displaySummary: '1 pc',
            config: {},
            discountType: 'none',
            discountValue: 0,
            lineSubtotal: 10,
            lineDiscount: 0,
            lineTotal: 10,
            costTotal: 2,
            requiresProductionJob: false,
            consumables: [],
          },
        ],
        payments: [
          {
            id: 'pay-h1',
            methodId: 'cash',
            methodName: 'Cash',
            methodType: 'cash',
            amount: 10,
            referenceNumber: '',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
        ],
      });
    expect(hijackTxn.status).toBe(403);

    // Cashier One attempts to spoof cashierId/cashierName and strip catalog consumables
    const catRes = await request(app)
      .post('/api/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Digital Print', sortOrder: 1 });
    expect(catRes.status).toBe(201);

    const invRes = await request(app)
      .post('/api/inventory')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Glossy Cardstock Pack',
        sku: 'STK-CARD-01',
        category: 'Paper',
        unit: 'sheet',
        quantityOnHand: 50,
        reorderLevel: 10,
        unitCost: 2,
      });
    expect(invRes.status).toBe(201);
    const invItemId = invRes.body.id as string;

    const srvRes = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sku: 'SRV-CARD-POC',
        name: 'Business Card Set',
        categoryId: catRes.body.id,
        pricingMethod: 'per_piece',
        basePrice: 25,
        unitLabel: 'set',
        consumables: [{ inventoryItemId: invItemId, quantityPerUnit: 5 }],
      });
    expect(srvRes.status).toBe(201);

    const spoofSale = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-spoof-attrib-1',
        cashierId: 'spoofed-other-user',
        cashierName: 'Spoofed Employee',
        shiftId: c1ShiftId,
        paymentStatus: 'paid',
        items: [
          {
            id: 'ci-spoof',
            serviceId: srvRes.body.id,
            sku: 'SRV-CARD-POC',
            serviceName: 'Business Card Set',
            pricingMethod: 'per_piece',
            unitLabel: 'set',
            unitPrice: 25,
            effectiveQuantity: 2,
            displaySummary: '2 sets',
            config: {},
            discountType: 'none',
            discountValue: 0,
            lineSubtotal: 50,
            lineDiscount: 0,
            lineTotal: 50,
            costTotal: 20,
            requiresProductionJob: false,
            consumables: [], // Tampered client strips consumables!
          },
        ],
        payments: [
          {
            id: 'pay-sp1',
            methodId: 'cash',
            methodName: 'Cash',
            methodType: 'cash',
            amount: 50,
            referenceNumber: '',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
        ],
      });
    expect(spoofSale.status).toBe(201);
    expect(spoofSale.body.transaction.cashierId).toBe(cashier1Id);
    expect(spoofSale.body.transaction.cashierName).toBe('Cashier One');

    // Inventory still deducted 2 * 5 = 10 sheets -> 40 remaining
    const invCheck = await request(app)
      .get('/api/inventory')
      .set('Authorization', `Bearer ${adminToken}`);
    const cardStock = (invCheck.body.items as Array<{ id: string; quantityOnHand: number }>).find(
      (i) => i.id === invItemId,
    );
    expect(cardStock?.quantityOnHand).toBe(40);
  });

  it('revokes stale sessions on password/PIN reset and rejects oversized sync batches and invalid enums', async () => {
    // Reject >200 sync mutations
    const oversizedMutations = Array.from({ length: 201 }, (_, idx) => ({
      clientMutationId: `mut-over-${idx}`,
      type: 'CREATE_TRANSACTION',
      payload: {},
    }));
    const batchRes = await request(app)
      .post('/api/sync/batch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mutations: oversizedMutations });
    expect(batchRes.status).toBe(400);

    // Reject invalid customer group / expense category / username
    const badUsername = await request(app)
      .post('/api/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'bad user!@#',
        fullName: 'Invalid User',
        role: 'cashier',
        password: 'Password123!',
      });
    expect(badUsername.status).toBe(400);

    const badCustGroup = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Test Cust', group: 'superadmin' });
    expect(badCustGroup.status).toBe(400);

    const badExpCat = await request(app)
      .post('/api/expenses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ description: 'Coffee', amount: 15, category: 'hacked_cat' });
    expect(badExpCat.status).toBe(400);

    // Reset Cashier One's password; existing cashier1Token must immediately return 401
    const resetRes = await request(app)
      .patch(`/api/auth/users/${cashier1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newPassword: 'Cashier1NewPassword!' });
    expect(resetRes.status).toBe(200);

    const staleReq = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${cashier1Token}`);
    expect(staleReq.status).toBe(401);
  });
});
