// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';

describe('Native Wrapper CORS & Desktop Route Discovery', () => {
  let tmpDataDir: string;
  let app: Express;
  let closeDatabaseFn: () => void;
  const previousAllowedOrigins = process.env.ALLOWED_ORIGINS;

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printshop-cors-'));
    process.env.PRINTSHOP_DATA_DIR = tmpDataDir;
    process.env.ALLOWED_ORIGINS = 'https://app.printshop.example';

    const dbModule = await import('../../server/db.ts');
    dbModule.initDatabase();
    closeDatabaseFn = dbModule.closeDatabase;

    const appModule = await import('../../server/app.ts');
    app = appModule.createApiApp();
  });

  afterAll(() => {
    closeDatabaseFn();
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
    delete process.env.PRINTSHOP_DATA_DIR;
    if (previousAllowedOrigins === undefined) {
      delete process.env.ALLOWED_ORIGINS;
    } else {
      process.env.ALLOWED_ORIGINS = previousAllowedOrigins;
    }
  });

  it('grants CORS headers to Capacitor, Electron localhost, and configured origins', async () => {
    const allowedOrigins = [
      'capacitor://localhost',
      'https://localhost',
      'http://127.0.0.1:41234',
      'https://app.printshop.example',
    ];

    for (const origin of allowedOrigins) {
      const res = await request(app).get('/api/health').set('Origin', origin);
      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
    }
  });

  it('responds 204 to OPTIONS preflight requests with allowed methods and headers', async () => {
    const res = await request(app)
      .options('/api/transactions')
      .set('Origin', 'capacitor://localhost')
      .set('Access-Control-Request-Method', 'POST');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('capacitor://localhost');
    expect(res.headers['access-control-allow-headers']).toContain('Authorization');
  });

  it('does not reflect untrusted origins in Access-Control-Allow-Origin', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://untrusted.example.com');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
