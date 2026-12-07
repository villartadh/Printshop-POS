// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express, { type Express } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import type { ApiDocsResponse } from '../../shared/apiDocsTypes.ts';

describe('Automated API Documentation Endpoint (/api/docs)', () => {
  let tmpDataDir: string;
  let app: Express;
  let closeDatabaseFn: () => void;
  let authToken = '';

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printshop-apidocs-'));
    process.env.PRINTSHOP_DATA_DIR = tmpDataDir;

    const dbModule = await import('../../server/db.ts');
    dbModule.initDatabase();
    closeDatabaseFn = dbModule.closeDatabase;

    const appModule = await import('../../server/app.ts');
    app = appModule.createApiApp();

    const setupRes = await request(app).post('/api/auth/setup-admin').send({
      username: 'docs_admin',
      fullName: 'Docs Admin',
      password: 'Password123!',
    });
    if (setupRes.status !== 201) {
      throw new Error(`Setup admin failed with status ${setupRes.status}`);
    }
    authToken = setupRes.body.token as string;
  });

  afterAll(() => {
    closeDatabaseFn();
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
    delete process.env.PRINTSHOP_DATA_DIR;
  });

  it('requires authentication for /api/docs and automatically discovers routes with auth/RBAC metadata', async () => {
    const unauthRes = await request(app).get('/api/docs');
    expect(unauthRes.status).toBe(401);

    const res = await request(app)
      .get('/api/docs')
      .set('Authorization', `Bearer ${authToken}`);
    expect(res.status).toBe(200);

    const body = res.body as ApiDocsResponse;
    expect(body.sourceEntry).toBe('src/server/routes.ts');
    expect(body.basePath).toBe('/api');
    expect(body.totalEndpoints).toBeGreaterThanOrEqual(55);
    expect(body.documentedCount).toBe(body.totalEndpoints);
    expect(body.parsedFiles).toContain('src/server/routes.ts');
    expect(body.parsedFiles).toContain('src/server/routes/posRoutes.ts');
    expect(body.parsedRouteCount).toBeGreaterThanOrEqual(50);

    const byKey = new Map(body.endpoints.map((ep) => [`${ep.method} ${ep.fullPath}`, ep]));

    const statusEp = byKey.get('GET /api/auth/status');
    expect(statusEp).toBeDefined();
    expect(statusEp?.authRequired).toBe(false);
    expect(statusEp?.roles).toEqual([]);
    expect(statusEp?.parsedFromRoutesTs).toBe(true);
    expect(statusEp?.sourceLine).toBeGreaterThan(0);

    const createServiceEp = byKey.get('POST /api/services');
    expect(createServiceEp).toBeDefined();
    expect(createServiceEp?.authRequired).toBe(true);
    expect(createServiceEp?.roles).toEqual(['admin', 'manager']);
    expect(createServiceEp?.requestBody?.fields.some((f) => f.name === 'pricingMethod')).toBe(true);
    expect(createServiceEp?.requestBody?.fields.some((f) => f.name === 'barcode')).toBe(true);
    expect(createServiceEp?.requestBody?.jsonSchema?.type).toBe('object');
    expect(createServiceEp?.requestBody?.jsonSchema?.required).toContain('sku');
    expect(createServiceEp?.requestBody?.jsonSchema?.properties.sku?.type).toBe('string');
    expect(createServiceEp?.responses.some((r) => r.status === 201)).toBe(true);

    const txnEp = byKey.get('POST /api/transactions');
    expect(txnEp).toBeDefined();
    expect(txnEp?.authRequired).toBe(true);
    expect(txnEp?.roles).toEqual([]);
    expect(txnEp?.requestBody?.fields.some((f) => f.name === 'clientMutationId')).toBe(true);
    expect(txnEp?.requestBody?.jsonSchema?.required).toContain('clientMutationId');

    const exportEp = byKey.get('GET /api/backup/export');
    expect(exportEp).toBeDefined();
    expect(exportEp?.roles).toEqual(['admin']);
  });

  it('generates valid OpenAPI 3.0.3 JSON when ?format=openapi is passed', async () => {
    const res = await request(app)
      .get('/api/docs?format=openapi')
      .set('Authorization', `Bearer ${authToken}`);
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.info.title).toBe('Printshop POS API');
    expect(res.body.components.securitySchemes.bearerAuth.type).toBe('http');
    expect(res.body.paths['/api/services/{id}/duplicate'].post).toBeDefined();
    expect(res.body.paths['/api/services'].post.requestBody.content['application/json'].schema.type).toBe('object');
    expect(res.body.paths['/api/inventory/{id}/adjust'].post).toBeDefined();
  });

  it('parses src/server/routes.ts and imported sub-router modules statically', async () => {
    const { parseRoutesFromFile } = await import('../../server/routesParser.ts');
    const parsed = parseRoutesFromFile('src/server/routes.ts');

    expect(parsed.sourceEntry).toBe('src/server/routes.ts');
    expect(parsed.parsedFiles).toEqual(
      expect.arrayContaining([
        'src/server/routes.ts',
        'src/server/routes/authRoutes.ts',
        'src/server/routes/catalogRoutes.ts',
        'src/server/routes/posRoutes.ts',
        'src/server/routes/inventoryRoutes.ts',
        'src/server/routes/supplierRoutes.ts',
        'src/server/routes/adminRoutes.ts',
      ]),
    );

    const docsRoute = parsed.routes.find((r) => r.method === 'GET' && r.path === '/docs');
    expect(docsRoute).toBeDefined();
    expect(docsRoute?.sourceFile).toBe('src/server/routes.ts');

    const setupAdminRoute = parsed.routes.find(
      (r) => r.method === 'POST' && r.path === '/auth/setup-admin',
    );
    expect(setupAdminRoute).toBeDefined();
    expect(setupAdminRoute?.inferredBodyFields.some((f) => f.name === 'username' && f.required)).toBe(true);
    expect(setupAdminRoute?.inferredBodyFields.some((f) => f.name === 'password')).toBe(true);

    const txnRoute = parsed.routes.find(
      (r) => r.method === 'POST' && r.path === '/transactions',
    );
    expect(txnRoute).toBeDefined();
    expect(txnRoute?.authRequired).toBe(true);
    expect(txnRoute?.permission).toBe('pos_checkout');
  });

  it('auto-discovers newly added Express routes even before schema entries exist', async () => {
    const { buildApiDocumentation } = await import('../../server/apiDocsService.ts');
    const { requireAuth, requireRole } = await import('../../server/auth.ts');

    const customRouter = express.Router();
    customRouter.post('/custom-reports/:reportId', requireAuth, requireRole(['admin']), (_req, res) => {
      res.json({ ok: true });
    });

    const docs = buildApiDocumentation(customRouter);
    const customEp = docs.endpoints.find((e) => e.fullPath === '/api/custom-reports/:reportId');
    expect(customEp).toBeDefined();
    expect(customEp?.method).toBe('POST');
    expect(customEp?.authRequired).toBe(true);
    expect(customEp?.roles).toEqual(['admin']);
    expect(customEp?.pathParams?.[0]?.name).toBe('reportId');
    expect(customEp?.documented).toBe(false);
  });
});
