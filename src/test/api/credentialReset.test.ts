// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import type { Express } from 'express';

describe('Credential Update, Admin Recovery & Login Reset API', () => {
  let tmpDataDir: string;
  let app: Express;
  let closeDatabaseFn: () => void;

  let adminToken = '';
  let secondAdminSessionToken = '';
  let cashierToken = '';

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printshop-cred-reset-'));
    process.env.PRINTSHOP_DATA_DIR = tmpDataDir;
    delete process.env.ADMIN_RECOVERY_KEY;

    const dbModule = await import('../../server/db.ts');
    dbModule.initDatabase();
    closeDatabaseFn = dbModule.closeDatabase;

    const appModule = await import('../../server/app.ts');
    app = appModule.createApiApp();

    const setupRes = await request(app).post('/api/auth/setup-admin').send({
      username: 'owner_initial',
      fullName: 'Store Owner',
      password: 'InitialPassword123!',
      pin: '1122',
    });
    if (setupRes.status !== 201) {
      throw new Error(`Admin setup failed (${setupRes.status})`);
    }
    adminToken = setupRes.body.token as string;

    const login2 = await request(app).post('/api/auth/login').send({
      username: 'owner_initial',
      password: 'InitialPassword123!',
    });
    if (login2.status !== 200) {
      throw new Error(`Second admin login failed (${login2.status})`);
    }
    secondAdminSessionToken = login2.body.token as string;

    const cashierCreate = await request(app)
      .post('/api/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'front_cashier',
        fullName: 'Front Cashier',
        role: 'cashier',
        password: 'CashierPassword123!',
        pin: '4455',
      });
    if (cashierCreate.status !== 201) {
      throw new Error(`Cashier creation failed (${cashierCreate.status})`);
    }

    const cashierLogin = await request(app).post('/api/auth/login').send({
      username: 'front_cashier',
      password: 'CashierPassword123!',
    });
    if (cashierLogin.status !== 200) {
      throw new Error(`Cashier login failed (${cashierLogin.status})`);
    }
    cashierToken = cashierLogin.body.token as string;
  });

  afterAll(() => {
    delete process.env.ADMIN_RECOVERY_KEY;
    closeDatabaseFn?.();
    if (tmpDataDir && fs.existsSync(tmpDataDir)) {
      fs.rmSync(tmpDataDir, { recursive: true, force: true });
    }
    delete process.env.PRINTSHOP_DATA_DIR;
  });

  it('requires current password on /api/auth/change-credentials and revokes other sessions cleanly', async () => {
    const badAttempt = await request(app)
      .post('/api/auth/change-credentials')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        currentPassword: 'WrongPassword!',
        newPassword: 'UpdatedPassword123!',
      });
    expect(badAttempt.status).toBe(401);

    const updateRes = await request(app)
      .post('/api/auth/change-credentials')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        currentPassword: 'InitialPassword123!',
        newUsername: 'owner_rotated',
        newPassword: 'UpdatedPassword123!',
        newPin: '9988',
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.username).toBe('owner_rotated');

    // Old secondary session should now be revoked
    const staleSessionRes = await request(app)
      .get('/api/auth/sessions')
      .set('Authorization', `Bearer ${secondAdminSessionToken}`);
    expect(staleSessionRes.status).toBe(401);

    // Current session stays active while new password & PIN work
    const activeSessionRes = await request(app)
      .get('/api/auth/sessions')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(activeSessionRes.status).toBe(200);

    const oldPwLogin = await request(app).post('/api/auth/login').send({
      username: 'owner_rotated',
      password: 'InitialPassword123!',
    });
    expect(oldPwLogin.status).toBe(401);

    const newPinLogin = await request(app).post('/api/auth/pin-login').send({
      username: 'owner_rotated',
      pin: '9988',
    });
    expect(newPinLogin.status).toBe(200);
    adminToken = newPinLogin.body.token as string;
  });

  it('guards /api/auth/recover-admin with ADMIN_RECOVERY_KEY using timing-safe comparison', async () => {
    const unconfiguredRes = await request(app).post('/api/auth/recover-admin').send({
      recoveryKey: 'some-key-123456',
      username: 'owner_recovered',
      fullName: 'Recovered Owner',
      password: 'RecoveredPass123!',
    });
    expect(unconfiguredRes.status).toBe(503);

    process.env.ADMIN_RECOVERY_KEY = 'printshop-owner-recovery-key-2026';

    const invalidKeyRes = await request(app).post('/api/auth/recover-admin').send({
      recoveryKey: 'wrong-key-123456',
      username: 'owner_recovered',
      fullName: 'Recovered Owner',
      password: 'RecoveredPass123!',
    });
    expect(invalidKeyRes.status).toBe(401);

    const recoverRes = await request(app).post('/api/auth/recover-admin').send({
      recoveryKey: 'printshop-owner-recovery-key-2026',
      username: 'owner_rotated',
      fullName: 'Recovered Store Owner',
      password: 'RecoveredPass123!',
      pin: '7766',
    });
    expect(recoverRes.status).toBe(201);
    expect(recoverRes.body.token).toBeTruthy();

    // Prior admin session token was invalidated during recovery
    const revokedOld = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(revokedOld.status).toBe(401);

    adminToken = recoverRes.body.token as string;
  });

  it('requires admin re-auth + RESET confirmation on /api/auth/reset-credentials and preserves shop data', async () => {
    // Non-admin is denied
    const cashierLogin = await request(app).post('/api/auth/login').send({
      username: 'front_cashier',
      password: 'CashierPassword123!',
    });
    cashierToken = cashierLogin.body.token as string;

    const cashierAttempt = await request(app)
      .post('/api/auth/reset-credentials')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({
        currentPassword: 'CashierPassword123!',
        confirmPhrase: 'RESET',
      });
    expect(cashierAttempt.status).toBe(403);

    // Wrong confirmation phrase fails
    const badConfirm = await request(app)
      .post('/api/auth/reset-credentials')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        currentPassword: 'RecoveredPass123!',
        confirmPhrase: 'wrong',
      });
    expect(badConfirm.status).toBe(400);

    // Confirm valid admin reset
    const resetRes = await request(app)
      .post('/api/auth/reset-credentials')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        currentPassword: 'RecoveredPass123!',
        confirmPhrase: 'RESET',
      });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body).toEqual({ ok: true, needsSetup: true });

    const statusAfter = await request(app).get('/api/auth/status');
    expect(statusAfter.status).toBe(200);
    expect(statusAfter.body).toEqual({ needsSetup: true });

    // Old admin session is dead
    const oldTokenCheck = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(oldTokenCheck.status).toBe(401);

    // User can claim brand new admin credentials and still see store services intact
    const newSetup = await request(app).post('/api/auth/setup-admin').send({
      username: 'fresh_owner',
      fullName: 'Fresh Owner',
      password: 'BrandNewPassword123!',
      pin: '5544',
    });
    expect(newSetup.status).toBe(201);

    const bootstrapAfter = await request(app)
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${newSetup.body.token}`);
    expect(bootstrapAfter.status).toBe(200);
    expect(Array.isArray(bootstrapAfter.body.services)).toBe(true);
    expect(bootstrapAfter.body.services.length).toBeGreaterThan(0);
  });
});
