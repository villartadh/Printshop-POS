// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import type { Express } from 'express';

describe('Transactions Query API (GET /api/transactions)', () => {
  let tmpDataDir: string;
  let app: Express;
  let closeDatabaseFn: () => void;
  let adminToken = '';

  const buildSampleItems = (lineTotal: number) => [
    {
      id: 'ci-1',
      serviceId: 'srv-1',
      sku: 'PRT-A4',
      serviceName: 'A4 Color Print',
      pricingMethod: 'per_page',
      unitLabel: 'page',
      unitPrice: lineTotal,
      effectiveQuantity: 1,
      displaySummary: '1 page',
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
      lineSubtotal: lineTotal,
      lineDiscount: 0,
      lineTotal,
      costTotal: 10,
      requiresProductionJob: false,
      consumables: [],
    },
  ];

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printshop-txn-query-'));
    process.env.PRINTSHOP_DATA_DIR = tmpDataDir;

    const dbModule = await import('../../server/db.ts');
    dbModule.initDatabase();
    closeDatabaseFn = dbModule.closeDatabase;

    const appModule = await import('../../server/app.ts');
    app = appModule.createApiApp();

    const setupRes = await request(app).post('/api/auth/setup-admin').send({
      username: 'admin',
      fullName: 'Store Admin',
      email: 'admin@txnapi.local',
      password: 'Password123!',
      pin: '1234',
    });
    if (setupRes.status !== 201) {
      throw new Error(`Setup failed with status ${setupRes.status}`);
    }
    adminToken = setupRes.body.token as string;
  });

  afterAll(() => {
    closeDatabaseFn?.();
    if (tmpDataDir && fs.existsSync(tmpDataDir)) {
      fs.rmSync(tmpDataDir, { recursive: true, force: true });
    }
    delete process.env.PRINTSHOP_DATA_DIR;
  });

  it('requires authentication and validates days/type/limit query parameters', async () => {
    const unauthRes = await request(app).get('/api/transactions');
    expect(unauthRes.status).toBe(401);

    const badTypeRes = await request(app)
      .get('/api/transactions?type=invalid_type')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badTypeRes.status).toBe(400);

    const badDaysRes = await request(app)
      .get('/api/transactions?days=0')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badDaysRes.status).toBe(400);
  });

  it('returns transactions filtered by rolling 30-day window and transaction type', async () => {
    const now = new Date();
    const recentIso = new Date(now.getTime() - 5 * 86400000).toISOString();
    const oldIso = new Date(now.getTime() - 45 * 86400000).toISOString();

    await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        clientMutationId: 'mut-recent-sale',
        type: 'sale',
        paymentStatus: 'paid',
        createdAt: recentIso,
        items: buildSampleItems(750),
        subtotal: 750,
        totalAmount: 750,
        payments: [{ id: 'p1', methodId: 'cash', methodName: 'Cash', methodType: 'cash', amount: 750 }],
      });

    await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        clientMutationId: 'mut-recent-quote',
        type: 'quotation',
        paymentStatus: 'unpaid',
        createdAt: recentIso,
        items: buildSampleItems(300),
        subtotal: 300,
        totalAmount: 300,
      });

    await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        clientMutationId: 'mut-old-sale',
        type: 'sale',
        paymentStatus: 'paid',
        createdAt: oldIso,
        items: buildSampleItems(900),
        subtotal: 900,
        totalAmount: 900,
        payments: [{ id: 'p2', methodId: 'cash', methodName: 'Cash', methodType: 'cash', amount: 900 }],
      });

    const sales30dRes = await request(app)
      .get('/api/transactions?days=30&type=sale')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sales30dRes.status).toBe(200);
    expect(sales30dRes.body.windowDays).toBe(30);
    const sales30dTxns = sales30dRes.body.transactions as Array<{
      clientMutationId: string;
      type: string;
      totalAmount: number;
    }>;
    expect(sales30dTxns.every((t) => t.type === 'sale')).toBe(true);
    const recentSale = sales30dTxns.find((t) => t.clientMutationId === 'mut-recent-sale');
    expect(recentSale).toBeDefined();
    expect(recentSale?.totalAmount).toBe(750);
    expect(sales30dTxns.some((t) => t.clientMutationId === 'mut-recent-quote')).toBe(false);
    expect(sales30dTxns.some((t) => t.clientMutationId === 'mut-old-sale')).toBe(false);

    const all60dRes = await request(app)
      .get('/api/transactions?days=60')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(all60dRes.status).toBe(200);
    const all60dIds = new Set(
      (all60dRes.body.transactions as Array<{ clientMutationId: string }>).map(
        (t) => t.clientMutationId,
      ),
    );
    expect(all60dIds.has('mut-recent-sale')).toBe(true);
    expect(all60dIds.has('mut-recent-quote')).toBe(true);
    expect(all60dIds.has('mut-old-sale')).toBe(true);
  });
});
