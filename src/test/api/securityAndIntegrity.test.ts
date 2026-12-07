// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import type { Express } from 'express';

describe('Security Hardening, Server Pricing Integrity & Accounting Regression Tests', () => {
  let tmpDataDir: string;
  let app: Express;
  let closeDatabaseFn: () => void;

  let adminToken = '';
  let cashierId = '';
  let cashierToken = '';
  let operatorToken = '';
  let preSetupStatusBody: unknown = null;
  let preSetupStatusCode = 0;

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printshop-sec-audit-'));
    process.env.PRINTSHOP_DATA_DIR = tmpDataDir;

    const dbModule = await import('../../server/db.ts');
    dbModule.initDatabase();
    closeDatabaseFn = dbModule.closeDatabase;

    const appModule = await import('../../server/app.ts');
    app = appModule.createApiApp();

    const preSetupStatus = await request(app).get('/api/auth/status');
    preSetupStatusCode = preSetupStatus.status;
    preSetupStatusBody = preSetupStatus.body;

    const setupRes = await request(app).post('/api/auth/setup-admin').send({
      username: 'sec_owner',
      fullName: 'Security Owner',
      email: 'owner@sec.local',
      password: 'OwnerPassword123!',
      pin: '1357',
    });
    if (setupRes.status !== 201) {
      throw new Error(`Admin setup failed (${setupRes.status})`);
    }
    adminToken = setupRes.body.token as string;

    const cashCreate = await request(app)
      .post('/api/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'sec_cashier',
        fullName: 'Front Cashier',
        role: 'cashier',
        password: 'CashierPassword123!',
        pin: '2468',
      });
    if (cashCreate.status !== 201) {
      throw new Error(`Cashier creation failed (${cashCreate.status})`);
    }
    cashierId = cashCreate.body.id as string;

    const cashLogin = await request(app).post('/api/auth/login').send({
      username: 'sec_cashier',
      password: 'CashierPassword123!',
    });
    if (cashLogin.status !== 200) {
      throw new Error(`Cashier login failed (${cashLogin.status})`);
    }
    cashierToken = cashLogin.body.token as string;

    const opCreate = await request(app)
      .post('/api/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'sec_operator',
        fullName: 'Print Operator',
        role: 'operator',
        password: 'OperatorPassword123!',
      });
    if (opCreate.status !== 201) {
      throw new Error(`Operator creation failed (${opCreate.status})`);
    }

    const opLogin = await request(app).post('/api/auth/login').send({
      username: 'sec_operator',
      password: 'OperatorPassword123!',
    });
    if (opLogin.status !== 200) {
      throw new Error(`Operator login failed (${opLogin.status})`);
    }
    operatorToken = opLogin.body.token as string;
  });

  afterAll(() => {
    closeDatabaseFn?.();
    if (tmpDataDir && fs.existsSync(tmpDataDir)) {
      fs.rmSync(tmpDataDir, { recursive: true, force: true });
    }
    delete process.env.PRINTSHOP_DATA_DIR;
  });

  it('prevents staff enumeration on /api/auth/status, blocks duplicate setup-admin (409), and gates /api/docs', async () => {
    expect(preSetupStatusCode).toBe(200);
    expect(preSetupStatusBody).toEqual({ needsSetup: true });

    const statusRes = await request(app).get('/api/auth/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body).toEqual({ needsSetup: false });
    expect(statusRes.body.quickUsers).toBeUndefined();

    const dupSetup = await request(app).post('/api/auth/setup-admin').send({
      username: 'attacker',
      fullName: 'Attacker',
      password: 'Password123!',
    });
    expect(dupSetup.status).toBe(409);

    const unauthDocs = await request(app).get('/api/docs');
    expect(unauthDocs.status).toBe(401);

    const authDocs = await request(app)
      .get('/api/docs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(authDocs.status).toBe(200);
  });

  it('scopes sessions, redacts bootstrap & alert recipient emails for non-managers, and sandboxes supplier files', async () => {
    // Non-manager session list contains only caller's sessions
    const cashSessions = await request(app)
      .get('/api/auth/sessions')
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(cashSessions.status).toBe(200);
    expect(Array.isArray(cashSessions.body)).toBe(true);
    expect(
      (cashSessions.body as Array<{ userId: string }>).every((s) => s.userId === cashierId),
    ).toBe(true);

    // Save critical alert recipient emails as admin
    const alertSave = await request(app)
      .put('/api/alerts/critical-config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        enabled: true,
        recipientEmails: ['ops-secret@printshop.local'],
        channel: 'email',
        offHoursStartHour: 18,
        offHoursEndHour: 8,
        weekendAllDay: true,
        cooldownMinutes: 60,
        timezoneOffsetMinutes: 0,
      });
    expect(alertSave.status).toBe(200);

    // Cashier cannot read recipientEmails or privileged collections in bootstrap / critical-config
    const cashBootstrap = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(cashBootstrap.status).toBe(200);
    expect(cashBootstrap.body.expenses).toEqual([]);
    expect(cashBootstrap.body.auditLogs).toEqual([]);
    expect(cashBootstrap.body.suppliers).toEqual([]);
    expect(cashBootstrap.body.supplierDocuments).toEqual([]);
    expect(cashBootstrap.body.criticalAlertConfig.recipientEmails).toEqual([]);
    expect((cashBootstrap.body.users as Array<{ id: string }>).map((u) => u.id)).toEqual([
      cashierId,
    ]);

    const cashAlertConfig = await request(app)
      .get('/api/alerts/critical-config')
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(cashAlertConfig.status).toBe(200);
    expect(cashAlertConfig.body.config.recipientEmails).toEqual([]);

    // Supplier document file download sets sandbox CSP header
    const supRes = await request(app)
      .post('/api/suppliers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Sandbox Supplier', contactPerson: 'Alex', defaultLeadTimeDays: 3 });
    expect(supRes.status).toBe(201);

    const docRes = await request(app)
      .post('/api/suppliers/documents')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        supplierId: supRes.body.supplier.id,
        supplierName: 'Sandbox Supplier',
        docType: 'other',
        title: 'Rate Terms',
        fileName: 'terms.txt',
        mimeType: 'text/plain',
        dataBase64: Buffer.from('Net 30 agreement').toString('base64'),
      });
    expect(docRes.status).toBe(201);

    const fileRes = await request(app)
      .get(`/api/supplier-documents/${docRes.body.document.id}/file`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers['content-security-policy']).toContain("sandbox");
    expect(fileRes.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it('rejects tampered prices/discounts, non-cash overpayments, invalid enums, missing deletes, and enforces shift caps & sync RBAC', async () => {
    // Enable tax on store settings first
    const bootRes = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    const settings = bootRes.body.settings;
    const putTax = await request(app)
      .put('/api/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ...settings,
        taxAndCurrency: {
          ...settings.taxAndCurrency,
          taxEnabled: true,
          taxName: 'VAT',
          taxRatePercent: 10,
          taxInclusive: false,
        },
      });
    expect(putTax.status).toBe(200);

    // 1. Offline sync batch rejects operator discount mutation and unknown mutation types
    const syncRes = await request(app)
      .post('/api/sync/batch')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        mutations: [
          {
            clientMutationId: 'mut-sync-disc-deny',
            type: 'CREATE_TRANSACTION',
            payload: {
              clientMutationId: 'mut-sync-disc-deny',
              type: 'sale',
              paymentStatus: 'paid',
              orderDiscountType: 'fixed',
              orderDiscountValue: 50,
              orderDiscountAmount: 50,
              items: [
                {
                  id: 'ci-1',
                  serviceId: 'srv-1',
                  sku: 'SKU-1',
                  serviceName: 'Print',
                  pricingMethod: 'fixed',
                  unitLabel: 'pc',
                  unitPrice: 200,
                  effectiveQuantity: 1,
                  displaySummary: '1 pc',
                  config: {},
                  discountType: 'none',
                  discountValue: 0,
                  lineSubtotal: 200,
                  lineDiscount: 0,
                  lineTotal: 200,
                  costTotal: 50,
                  requiresProductionJob: false,
                  consumables: [],
                },
              ],
            },
          },
          {
            clientMutationId: 'mut-sync-unknown',
            type: 'BOGUS_MUTATION',
            payload: {},
          },
        ],
      });
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.results[0].status).toBe('error');
    expect(syncRes.body.results[0].error).toContain('apply_discounts');
    expect(syncRes.body.results[1].status).toBe('error');

    // 2. Non-cash payment exceeding total is rejected (400)
    const overNonCash = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-over-card-1',
        paymentStatus: 'paid',
        items: [
          {
            id: 'ci-oc-1',
            serviceId: 'srv-oc',
            sku: 'OC-1',
            serviceName: 'Card Print',
            pricingMethod: 'fixed',
            unitLabel: 'pc',
            unitPrice: 100,
            effectiveQuantity: 1,
            displaySummary: '1 pc',
            config: {},
            discountType: 'none',
            discountValue: 0,
            lineSubtotal: 100,
            lineDiscount: 0,
            lineTotal: 100,
            costTotal: 20,
            requiresProductionJob: false,
            consumables: [],
          },
        ],
        payments: [
          {
            id: 'pay-card-1',
            methodId: 'card',
            methodName: 'Card',
            methodType: 'card',
            amount: 150,
            referenceNumber: 'REF-1',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
        ],
      });
    expect(overNonCash.status).toBe(400);

    // 3. Tampered item total + tampered order total corrected server-side, and shift totals capped to amountPaid
    const shiftRes = await request(app)
      .post('/api/shifts/start')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ openingCash: 100 });
    expect(shiftRes.status).toBe(201);
    const shiftId = shiftRes.body.id as string;

    const saleRes = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'sale',
        clientMutationId: 'mut-tamper-check-1',
        shiftId,
        paymentStatus: 'paid',
        // Client tries claiming subtotal 10, total 10, taxAmount 0
        subtotal: 10,
        totalAmount: 10,
        taxAmount: 0,
        items: [
          {
            id: 'ci-tamp-1',
            serviceId: 'srv-tamp',
            sku: 'TAMP-1',
            serviceName: 'Poster Print',
            pricingMethod: 'per_piece',
            unitLabel: 'pc',
            unitPrice: 100,
            effectiveQuantity: 2,
            displaySummary: '2 pcs',
            config: {},
            discountType: 'none',
            discountValue: 0,
            lineSubtotal: 10,
            lineDiscount: 0,
            lineTotal: 10,
            costTotal: 40,
            requiresProductionJob: false,
            consumables: [],
          },
        ],
        // Cash 150 + GCash 100 on 220 total (200 + 10% VAT = 220): cash net = 120, e-pay = 100, total shift added = 220
        payments: [
          {
            id: 'p1',
            methodId: 'cash',
            methodName: 'Cash',
            methodType: 'cash',
            amount: 150,
            referenceNumber: '',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
          {
            id: 'p2',
            methodId: 'gcash',
            methodName: 'GCash',
            methodType: 'ewallet',
            amount: 100,
            referenceNumber: 'GC123',
            verificationStatus: 'verified',
            paidAt: new Date().toISOString(),
          },
        ],
      });
    expect(saleRes.status).toBe(201);
    expect(saleRes.body.transaction.subtotal).toBe(200);
    expect(saleRes.body.transaction.taxAmount).toBe(20);
    expect(saleRes.body.transaction.totalAmount).toBe(220);
    expect(saleRes.body.transaction.amountPaid).toBe(220);
    expect(saleRes.body.transaction.changeAmount).toBe(30);

    const bootAfterSale = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    const updatedShift = (bootAfterSale.body.shifts as Array<{
      id: string;
      cashSales: number;
      electronicSales: number;
      expectedCash: number;
    }>).find((s) => s.id === shiftId);
    expect(updatedShift?.cashSales).toBe(120);
    expect(updatedShift?.electronicSales).toBe(100);
    expect(updatedShift?.expectedCash).toBe(220);

    // 4. Held delete & expense delete return 404 on missing IDs
    const missingHeld = await request(app)
      .delete('/api/transactions/nonexistent-held/held')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missingHeld.status).toBe(404);

    const missingExpense = await request(app)
      .delete('/api/expenses/nonexistent-expense')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missingExpense.status).toBe(404);

    // 5. Print job validates status enums
    const badJob = await request(app)
      .post('/api/print-jobs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Banner',
        productionStatus: 'invented_status',
        totalAmount: 100,
      });
    expect(badJob.status).toBe(400);

    // 6. Customer pay-balance rejects when customer owes 0
    const custRes = await request(app)
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Paid Customer' });
    expect(custRes.status).toBe(201);

    const payZeroBal = await request(app)
      .post(`/api/customers/${custRes.body.id}/pay-balance`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 50 });
    expect(payZeroBal.status).toBe(400);
  });

  it('enforces per-identifier auth rate limiting (429 + Retry-After) after repeated failures', async () => {
    for (let i = 0; i < 10; i++) {
      const failRes = await request(app).post('/api/auth/pin-login').send({
        username: 'sec_cashier',
        pin: '9999',
      });
      expect(failRes.status).toBe(401);
    }

    const throttled = await request(app).post('/api/auth/pin-login').send({
      username: 'sec_cashier',
      pin: '2468',
    });
    expect(throttled.status).toBe(429);
    expect(throttled.headers['retry-after']).toBeDefined();
  });
});
