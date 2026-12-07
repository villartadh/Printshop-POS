import express from 'express';
import { clearDemoDataset, db, seedDemoDataset, writeAuditLog } from '../db.ts';
import {
  requireAuth,
  requirePermission,
  userHasPermission,
  type AuthenticatedRequest,
} from '../auth.ts';
import { requirePlainObject } from '../httpUtils.ts';
import { applyInventoryAdjustment } from './inventoryRoutes.ts';
import { applyTransactionCreation, transactionHasDiscounts } from './posRoutes.ts';
import {
  acknowledgeAllCriticalAlertEvents,
  acknowledgeCriticalAlertEvent,
  evaluateAndDispatchCriticalAlerts,
  evaluateBackgroundReorderThresholdMonitor,
  getCriticalAlertConfig,
  isSmtpConfigured,
  listCriticalAlertEvents,
  saveCriticalAlertConfig,
} from '../criticalAlertService.ts';
import { parseJsonSafe } from '../mappers.ts';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import {
  evaluateOffHoursScheduleWindow,
  validateCriticalAlertConfig,
} from '../../shared/criticalAlertSchedule.ts';
import type { StockMovement, StockMovementType, Transaction } from '../../shared/types.ts';

export const adminRouter = express.Router();
const MAX_SYNC_BATCH_MUTATIONS = 200;

adminRouter.post('/sync/batch', requireAuth, (req: AuthenticatedRequest, res) => {
  const body = requirePlainObject(req.body, 'Sync batch payload');
  if (!Array.isArray(body.mutations)) {
    return res.status(400).json({ error: 'mutations array is required.' });
  }
  if (body.mutations.length > MAX_SYNC_BATCH_MUTATIONS) {
    return res.status(400).json({
      error: `Sync batch cannot exceed ${MAX_SYNC_BATCH_MUTATIONS} mutations per request.`,
    });
  }
  const mutations = body.mutations;
  const results: Array<{ clientMutationId: string; status: string; error?: string }> = [];

  for (const mut of mutations) {
    if (!mut || typeof mut !== 'object' || Array.isArray(mut)) {
      results.push({
        clientMutationId: 'invalid',
        status: 'error',
        error: 'Invalid mutation payload entry.',
      });
      continue;
    }
    const rawMut = mut as Record<string, unknown>;
    const clientMutationId =
      typeof rawMut.clientMutationId === 'string' ? rawMut.clientMutationId.trim().slice(0, 120) : '';
    if (!clientMutationId) {
      results.push({
        clientMutationId: 'missing',
        status: 'error',
        error: 'clientMutationId is required.',
      });
      continue;
    }
    try {
      if (rawMut.type === 'CREATE_TRANSACTION') {
        if (!userHasPermission(req.authUser, 'pos_checkout')) {
          throw new Error('Permission denied (pos_checkout).');
        }
        const txnPayload = requirePlainObject(rawMut.payload, 'Transaction') as unknown as Transaction;
        if (transactionHasDiscounts(txnPayload) && !userHasPermission(req.authUser, 'apply_discounts')) {
          throw new Error('Permission denied (apply_discounts).');
        }
        const out = applyTransactionCreation(
          txnPayload,
          req.authUser!.id,
          req.authUser!.fullName,
          req.authUser,
        );
        results.push({
          clientMutationId,
          status: out.duplicate ? 'duplicate' : 'applied',
        });
      } else if (rawMut.type === 'ADJUST_INVENTORY') {
        if (!userHasPermission(req.authUser, 'modify_inventory')) {
          throw new Error('Permission denied (modify_inventory).');
        }
        const adj = requirePlainObject(rawMut.payload, 'Inventory adjustment') as unknown as {
          inventoryItemId: string;
          movementType?: StockMovementType;
          quantityDelta?: number;
          note?: string;
          reference?: string;
          referenceType?: StockMovement['referenceType'];
          occurredAt?: string;
        };
        applyInventoryAdjustment(
          adj.inventoryItemId,
          adj,
          req.authUser!.id,
          req.authUser!.fullName,
        );
        results.push({
          clientMutationId,
          status: 'applied',
        });
      } else {
        results.push({
          clientMutationId,
          status: 'error',
          error: `Unsupported offline mutation type: ${String(rawMut.type || 'unknown')}`,
        });
      }
    } catch (err) {
      results.push({
        clientMutationId,
        status: 'error',
        error: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  }

  return res.json({ results, syncedAt: new Date().toISOString() });
});

adminRouter.post(
  '/demo/seed',
  requireAuth,
  requirePermission('manage_settings', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    seedDemoDataset();
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'DEMO_SEEDED',
      'system',
      'demo',
      'Loaded demonstration catalog and sample records',
    );
    res.json({ ok: true });
  },
);

adminRouter.post(
  '/demo/clear',
  requireAuth,
  requirePermission('manage_settings', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    clearDemoDataset();
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'DEMO_CLEARED',
      'system',
      'demo',
      'Cleared isolated demonstration records',
    );
    res.json({ ok: true });
  },
);

adminRouter.get(
  '/backup/export',
  requireAuth,
  requirePermission('manage_users', ['admin']),
  (req: AuthenticatedRequest, res) => {
    const settingsRow = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get('app_settings') as
      | { value_json: string }
      | undefined;
    const backup = {
      exportedAt: new Date().toISOString(),
      schemaVersion: '1.0.0',
      exportedBy: req.authUser!.username,
      settings: settingsRow ? parseJsonSafe(settingsRow.value_json, DEFAULT_SETTINGS) : DEFAULT_SETTINGS,
      categories: db.prepare('SELECT * FROM categories').all(),
      services: db.prepare('SELECT * FROM services').all(),
      suppliers: db.prepare('SELECT * FROM suppliers').all(),
      inventory_items: db.prepare('SELECT * FROM inventory_items').all(),
      customers: db.prepare('SELECT * FROM customers').all(),
      transactions: db.prepare('SELECT * FROM transactions').all(),
      print_jobs: db.prepare('SELECT * FROM print_jobs').all(),
      expenses: db.prepare('SELECT * FROM expenses').all(),
    };
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'BACKUP_EXPORTED',
      'system',
      'backup',
      'Exported business configuration and ledger backup',
    );
    res.json(backup);
  },
);

adminRouter.get('/alerts/critical-config', requireAuth, (req: AuthenticatedRequest, res) => {
  const rawConfig = getCriticalAlertConfig();
  const config = userHasPermission(req.authUser, 'manage_settings')
    ? rawConfig
    : { ...rawConfig, recipientEmails: [] };
  res.json({
    config,
    smtpConfigured: isSmtpConfigured(),
    scheduleStatus: evaluateOffHoursScheduleWindow(rawConfig),
    serverTime: new Date().toISOString(),
  });
});

adminRouter.put(
  '/alerts/critical-config',
  requireAuth,
  requirePermission('manage_settings', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const incoming = req.body || {};
    const validation = validateCriticalAlertConfig(incoming);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }
    const saved = saveCriticalAlertConfig(incoming);
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'CRITICAL_ALERT_CONFIG_UPDATED',
      'critical_alert_rules',
      'default',
      `Updated off-hours/weekend alert schedule (${saved.enabled ? 'enabled' : 'paused'}, channel: ${saved.channel})`,
    );
    return res.json({
      config: saved,
      smtpConfigured: isSmtpConfigured(),
      scheduleStatus: evaluateOffHoursScheduleWindow(saved),
      serverTime: new Date().toISOString(),
    });
  },
);

adminRouter.get('/alerts/critical-events', requireAuth, (req, res) => {
  const limit = Number(req.query.limit) || 100;
  const events = listCriticalAlertEvents(limit);
  const config = getCriticalAlertConfig();
  res.json({
    events,
    activeCount: events.filter((e) => e.systemAlertStatus === 'active').length,
    scheduleStatus: evaluateOffHoursScheduleWindow(config),
    smtpConfigured: isSmtpConfigured(),
    serverTime: new Date().toISOString(),
  });
});

adminRouter.get('/alerts/reorder-monitor', requireAuth, (_req, res) => {
  const evaluation = evaluateBackgroundReorderThresholdMonitor();
  res.json(evaluation);
});

adminRouter.post(
  '/alerts/critical-events/test',
  requireAuth,
  requirePermission('manage_settings', ['admin', 'manager']),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const simulateOffHours = req.body?.simulateOffHours !== false;
      const result = await evaluateAndDispatchCriticalAlerts({
        forceManualTest: simulateOffHours,
        actorId: req.authUser!.id,
        actorName: req.authUser!.fullName,
      });
      const events = listCriticalAlertEvents(100);
      res.json({
        triggeredEvents: result.triggeredEvents,
        skippedReason: result.skippedReason,
        scheduleStatus: result.scheduleStatus,
        events,
        smtpConfigured: isSmtpConfigured(),
      });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/alerts/critical-events/acknowledge-all',
  requireAuth,
  (req: AuthenticatedRequest, res) => {
    const count = acknowledgeAllCriticalAlertEvents(req.authUser!.fullName);
    const events = listCriticalAlertEvents(100);
    res.json({ ok: true, acknowledgedCount: count, events });
  },
);

adminRouter.post(
  '/alerts/critical-events/:id/acknowledge',
  requireAuth,
  (req: AuthenticatedRequest, res) => {
    const updated = acknowledgeCriticalAlertEvent(
      String(req.params.id),
      req.authUser!.fullName,
    );
    if (!updated) {
      return res.status(404).json({ error: 'Critical alert event not found.' });
    }
    return res.json({ event: updated });
  },
);
