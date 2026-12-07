import express from 'express';
import { db, writeAuditLog } from '../db.ts';
import {
  createSessionForUser,
  hashSecret,
  requireAuth,
  requirePermission,
  sanitizeUser,
  userHasPermission,
  verifySecret,
  type AuthenticatedRequest,
  type UserRow,
} from '../auth.ts';
import { sanitizeCustomPermissions } from '../../shared/permissions.ts';
import {
  optionalString,
  requireNonEmptyString,
  requirePlainObject,
} from '../httpUtils.ts';
import { genId } from '../mappers.ts';

export const authRouter = express.Router();

const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILURES = 10;
const authFailureBuckets = new Map<string, { count: number; resetAt: number }>();

function getAuthRateLimitKeys(req: express.Request, identifier?: string): string[] {
  const ip = (req.ip || req.socket?.remoteAddress || 'unknown').trim();
  const keys = [`ip:${ip}`];
  if (identifier && identifier.trim()) {
    keys.push(`id:${ip}:${identifier.trim().toLowerCase()}`);
  }
  return keys;
}

function isAuthRateLimited(keys: string[]): { limited: boolean; retryAfterSec: number } {
  const now = Date.now();
  let maxRetrySec = 0;
  for (const key of keys) {
    const entry = authFailureBuckets.get(key);
    if (!entry) continue;
    if (entry.resetAt <= now) {
      authFailureBuckets.delete(key);
      continue;
    }
    if (entry.count >= AUTH_MAX_FAILURES) {
      maxRetrySec = Math.max(maxRetrySec, Math.ceil((entry.resetAt - now) / 1000));
    }
  }
  return { limited: maxRetrySec > 0, retryAfterSec: maxRetrySec };
}

function recordAuthFailure(keys: string[]): void {
  const now = Date.now();
  for (const key of keys) {
    const entry = authFailureBuckets.get(key);
    if (!entry || entry.resetAt <= now) {
      authFailureBuckets.set(key, { count: 1, resetAt: now + AUTH_RATE_WINDOW_MS });
    } else {
      entry.count += 1;
    }
  }
  if (authFailureBuckets.size > 2000) {
    for (const [k, v] of authFailureBuckets.entries()) {
      if (v.resetAt <= now) authFailureBuckets.delete(k);
    }
  }
}

function clearAuthFailures(keys: string[]): void {
  for (const key of keys) {
    authFailureBuckets.delete(key);
  }
}

authRouter.get('/auth/status', (_req, res) => {
  const adminCount = (
    db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND is_active = 1").get() as {
      c: number;
    }
  ).c;

  res.json({
    needsSetup: adminCount === 0,
  });
});

authRouter.post('/auth/setup-admin', (req, res) => {
  const body = requirePlainObject(req.body, 'Setup request');
  const username = requireNonEmptyString(body.username, 'Username', 60).toLowerCase();
  const fullName = requireNonEmptyString(body.fullName, 'Full name', 120);
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 6 || password.length > 200) {
    return res
      .status(400)
      .json({ error: 'Username, full name, and a password of at least 6 characters are required.' });
  }
  const pin = body.pin !== undefined && body.pin !== null && body.pin !== '' ? String(body.pin).trim() : '';
  if (pin && !/^\d{4,6}$/.test(pin)) {
    return res.status(400).json({ error: 'PIN must be 4 to 6 digits.' });
  }

  const userId = genId('usr');
  const now = new Date().toISOString();
  const pwHash = hashSecret(password);
  const pinHash = pin ? hashSecret(pin) : '';

  const createAdminImmediate = db.transaction(() => {
    const existingAdmin = db
      .prepare("SELECT id FROM users WHERE role = 'admin' AND is_active = 1 LIMIT 1")
      .get();
    if (existingAdmin) {
      return false;
    }

    db.prepare(`
      INSERT INTO users (id, username, full_name, email, role, password_hash, pin_hash, is_active, preferred_landing_module, created_at)
      VALUES (?, ?, ?, ?, 'admin', ?, ?, 1, 'pos', ?)
    `).run(
      userId,
      username,
      fullName,
      optionalString(body.email, 140),
      pwHash,
      pinHash,
      now,
    );
    return true;
  });

  const created = createAdminImmediate.immediate();
  if (!created) {
    return res.status(409).json({ error: 'An administrator account already exists. Please sign in.' });
  }

  const createdUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  const session = createSessionForUser(
    createdUser,
    optionalString(body.deviceId, 120, 'web-browser') || 'web-browser',
    optionalString(body.deviceName, 120, 'Web Terminal') || 'Web Terminal',
  );
  return res.status(201).json(session);
});

authRouter.post('/auth/login', (req, res) => {
  const body = requirePlainObject(req.body, 'Login request');
  if (typeof body.username !== 'string' || typeof body.password !== 'string' || !body.username.trim() || !body.password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }
  const normalized = body.username.trim().slice(0, 140).toLowerCase();
  const rateKeys = getAuthRateLimitKeys(req, normalized);
  const rateState = isAuthRateLimited(rateKeys);
  if (rateState.limited) {
    res.setHeader('Retry-After', String(rateState.retryAfterSec));
    return res.status(429).json({
      error: 'Too many failed sign-in attempts. Please wait a few minutes and try again.',
    });
  }

  const userRow = db
    .prepare('SELECT * FROM users WHERE (LOWER(username) = ? OR LOWER(email) = ?) AND is_active = 1')
    .get(normalized, normalized) as UserRow | undefined;

  if (!userRow || !verifySecret(body.password, userRow.password_hash)) {
    recordAuthFailure(rateKeys);
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  clearAuthFailures(rateKeys);
  const session = createSessionForUser(
    userRow,
    optionalString(body.deviceId, 120, 'web-browser') || 'web-browser',
    optionalString(body.deviceName, 120, 'Web Terminal') || 'Web Terminal',
  );
  return res.json(session);
});

authRouter.post('/auth/pin-login', (req, res) => {
  const body = requirePlainObject(req.body, 'PIN login request');
  if (typeof body.pin !== 'string' && typeof body.pin !== 'number') {
    return res.status(400).json({ error: 'PIN is required.' });
  }
  const requestedUserId = typeof body.userId === 'string' ? body.userId.trim().slice(0, 120) : '';
  const requestedUsername =
    typeof body.username === 'string' ? body.username.trim().slice(0, 140).toLowerCase() : '';
  if (!requestedUserId && !requestedUsername) {
    return res.status(400).json({
      error: 'Username or operator selection is required for PIN sign-in.',
    });
  }

  const identifier = requestedUserId || requestedUsername;
  const rateKeys = getAuthRateLimitKeys(req, `pin:${identifier}`);
  const rateState = isAuthRateLimited(rateKeys);
  if (rateState.limited) {
    res.setHeader('Retry-After', String(rateState.retryAfterSec));
    return res.status(429).json({
      error: 'Too many failed PIN attempts. Please wait a few minutes or sign in with password.',
    });
  }

  const pinStr = String(body.pin).trim();
  if (!/^\d{4,6}$/.test(pinStr)) {
    recordAuthFailure(rateKeys);
    return res.status(401).json({ error: 'Invalid cashier PIN.' });
  }

  const candidate = requestedUserId
    ? (db
        .prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
        .get(requestedUserId) as UserRow | undefined)
    : (db
        .prepare('SELECT * FROM users WHERE (LOWER(username) = ? OR LOWER(email) = ?) AND is_active = 1')
        .get(requestedUsername, requestedUsername) as UserRow | undefined);

  if (!candidate || !candidate.pin_hash || !verifySecret(pinStr, candidate.pin_hash)) {
    recordAuthFailure(rateKeys);
    return res.status(401).json({ error: 'Invalid cashier PIN.' });
  }

  clearAuthFailures(rateKeys);
  const session = createSessionForUser(
    candidate,
    optionalString(body.deviceId, 120, 'web-browser') || 'web-browser',
    optionalString(body.deviceName, 120, 'Web Terminal') || 'Web Terminal',
  );
  return res.json(session);
});

authRouter.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  if (req.sessionId) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionId);
  }
  res.json({ ok: true });
});

authRouter.get('/auth/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
  const canViewAllSessions = userHasPermission(req.authUser, 'manage_users');
  const nowIso = new Date().toISOString();
  const rows = canViewAllSessions
    ? (db
        .prepare(`
          SELECT s.id, s.user_id, u.full_name as user_name, u.role, s.device_id, s.device_name, s.created_at, s.last_seen_at
          FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.expires_at > ?
          ORDER BY s.last_seen_at DESC
        `)
        .all(nowIso) as Array<Record<string, unknown>>)
    : (db
        .prepare(`
          SELECT s.id, s.user_id, u.full_name as user_name, u.role, s.device_id, s.device_name, s.created_at, s.last_seen_at
          FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.expires_at > ? AND s.user_id = ?
          ORDER BY s.last_seen_at DESC
        `)
        .all(nowIso, req.authUser!.id) as Array<Record<string, unknown>>);

  res.json(
    rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      userName: String(r.user_name),
      role: r.role,
      deviceId: String(r.device_id),
      deviceName: String(r.device_name),
      createdAt: String(r.created_at),
      lastSeenAt: String(r.last_seen_at),
      isCurrent: r.id === req.sessionId,
    })),
  );
});

authRouter.delete('/auth/sessions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const targetId = String(req.params.id);
  const existing = db.prepare('SELECT user_id FROM sessions WHERE id = ?').get(targetId) as
    | { user_id: string }
    | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Session not found.' });
  }
  if (existing.user_id !== req.authUser?.id && !userHasPermission(req.authUser, 'manage_users')) {
    return res.status(403).json({ error: 'Permission denied to revoke another user session.' });
  }
  db.prepare('DELETE FROM sessions WHERE id = ?').run(targetId);
  return res.json({ ok: true });
});

authRouter.post(
  '/auth/users',
  requireAuth,
  requirePermission('manage_users', ['admin']),
  (req: AuthenticatedRequest, res) => {
    const body = requirePlainObject(req.body, 'User payload');
    const normalized = requireNonEmptyString(body.username, 'Username', 60).toLowerCase();
    const fullName = requireNonEmptyString(body.fullName, 'Full name', 120);
    const password = typeof body.password === 'string' ? body.password : '';
    const role = typeof body.role === 'string' ? body.role : '';
    if (password.length < 6 || password.length > 200) {
      return res.status(400).json({ error: 'Username, full name, and 6+ char password required.' });
    }
    if (!['admin', 'manager', 'cashier', 'operator'].includes(role)) {
      return res.status(400).json({ error: 'Invalid user role.' });
    }
    const pin = body.pin !== undefined && body.pin !== null && body.pin !== '' ? String(body.pin).trim() : '';
    if (pin && !/^\d{4,6}$/.test(pin)) {
      return res.status(400).json({ error: 'PIN must be 4 to 6 digits.' });
    }
    const exists = db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(normalized);
    if (exists) {
      return res.status(409).json({ error: 'Username already exists.' });
    }

    const customPermissions = sanitizeCustomPermissions(body.customPermissions);
    const id = genId('usr');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO users (id, username, full_name, email, role, password_hash, pin_hash, is_active, custom_permissions_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      id,
      normalized,
      fullName,
      optionalString(body.email, 140),
      role,
      hashSecret(password),
      pin ? hashSecret(pin) : '',
      JSON.stringify(customPermissions),
      now,
    );
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'USER_CREATED',
      'user',
      id,
      `Created ${role} account ${normalized}`,
    );
    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
    return res.status(201).json(sanitizeUser(created));
  },
);

authRouter.patch(
  '/auth/users/:id',
  requireAuth,
  requirePermission('manage_users', ['admin']),
  (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const body = requirePlainObject(req.body, 'User update payload');
    const { fullName, email, role, isActive, newPassword, newPin, customPermissions } = body;
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    if (!existing) return res.status(404).json({ error: 'User not found.' });

    if (role !== undefined && (typeof role !== 'string' || !['admin', 'manager', 'cashier', 'operator'].includes(role))) {
      return res.status(400).json({ error: 'Invalid user role.' });
    }
    if (newPassword !== undefined && newPassword !== null && newPassword !== '') {
      if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 200) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
    }
    if (newPin !== undefined && newPin !== null && newPin !== '') {
      if (!/^\d{4,6}$/.test(String(newPin).trim())) {
        return res.status(400).json({ error: 'PIN must be 4 to 6 digits.' });
      }
    }
    if (fullName !== undefined && (typeof fullName !== 'string' || !fullName.trim())) {
      return res.status(400).json({ error: 'Full name cannot be empty.' });
    }

    const nextRole = (role as UserRow['role'] | undefined) ?? existing.role;
    const nextIsActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : existing.is_active;

    if (existing.role === 'admin' && (nextRole !== 'admin' || nextIsActive === 0)) {
      const activeAdminsCount = (
        db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND is_active = 1").get() as {
          c: number;
        }
      ).c;
      if (activeAdminsCount <= 1) {
        return res.status(400).json({
          error: 'Cannot disable or demote the last active owner/admin account.',
        });
      }
    }

    const nextPasswordHash =
      typeof newPassword === 'string' && newPassword.length >= 6
        ? hashSecret(newPassword)
        : String(existing.password_hash);
    const nextPinHash =
      newPin !== undefined
        ? newPin
          ? hashSecret(String(newPin).trim())
          : ''
        : String(existing.pin_hash);
    const nextCustomPermissionsJson =
      customPermissions !== undefined
        ? JSON.stringify(sanitizeCustomPermissions(customPermissions))
        : existing.custom_permissions_json || '{}';

    db.prepare(`
      UPDATE users
      SET full_name = ?, email = ?, role = ?, is_active = ?, password_hash = ?, pin_hash = ?, custom_permissions_json = ?
      WHERE id = ?
    `).run(
      fullName !== undefined ? String(fullName).trim().slice(0, 120) : existing.full_name,
      email !== undefined ? optionalString(email, 140) : existing.email,
      nextRole,
      nextIsActive,
      nextPasswordHash,
      nextPinHash,
      nextCustomPermissionsJson,
      id,
    );
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'USER_UPDATED',
      'user',
      id,
      `Updated account settings for ${existing.username}`,
    );
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
    return res.json(sanitizeUser(updated));
  },
);
