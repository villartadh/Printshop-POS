import express from 'express';
import { db, writeAuditLog } from '../db.ts';
import {
  getRolePermissionsFromDb,
  requireAuth,
  requirePermission,
  sanitizeUser,
  userHasPermission,
  type AuthenticatedRequest,
  type UserRow,
} from '../auth.ts';
import { mergeRolePermissions } from '../../shared/permissions.ts';
import {
  DEFAULT_DARK_PALETTE,
  getColorTemplateById,
  sanitizeThemePaletteColors,
} from '../../shared/colorTemplates.ts';
import {
  isSafeEntityId,
  sanitizeBrandingLogoDataUrl,
  sanitizeHexColor,
} from '../../shared/security.ts';
import { parseFiniteNumber, requireNonEmptyString, requirePlainObject } from '../httpUtils.ts';
import {
  genId,
  mapInventoryItemRow,
  mapPrintJobRow,
  mapServiceRow,
  mapStockMovementRow,
  mapSupplierDocumentRow,
  mapSupplierRow,
  mapTransactionRow,
  parseJsonSafe,
} from '../mappers.ts';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import {
  cloneServiceDraft,
  normalizeAndValidateServicePayload,
} from '../../shared/serviceTemplates.ts';
import {
  getCriticalAlertConfig,
  isSmtpConfigured,
  listCriticalAlertEvents,
} from '../criticalAlertService.ts';
import type {
  AppSettings,
  Customer,
  ExpenseRecord,
  PrintService,
  ServiceCategory,
  SupplyCategory,
} from '../../shared/types.ts';

export const catalogRouter = express.Router();

catalogRouter.get('/bootstrap', requireAuth, (req: AuthenticatedRequest, res) => {
  const canManageUsers = userHasPermission(req.authUser, 'manage_users');
  const canViewAnalytics = userHasPermission(req.authUser, 'view_analytics');
  const canManageExpenses = userHasPermission(req.authUser, 'manage_expenses');
  const canModifyInventory = userHasPermission(req.authUser, 'modify_inventory');
  const canManageSettings = userHasPermission(req.authUser, 'manage_settings');

  const settingsRow = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get('app_settings') as
    | { value_json: string }
    | undefined;
  const settings: AppSettings = settingsRow
    ? parseJsonSafe(settingsRow.value_json, DEFAULT_SETTINGS)
    : DEFAULT_SETTINGS;

  const categories = (
    db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all() as Array<
      Record<string, unknown>
    >
  ).map((c) => ({
    id: String(c.id),
    name: String(c.name),
    sortOrder: Number(c.sort_order) || 0,
    isDemo: c.is_demo === 1,
  }));

  const services = (
    db.prepare('SELECT * FROM services ORDER BY is_favorite DESC, name ASC').all() as Array<
      Record<string, unknown>
    >
  ).map(mapServiceRow);

  const supplyCategories: SupplyCategory[] = (
    db.prepare('SELECT * FROM supply_categories ORDER BY sort_order ASC, name ASC').all() as Array<
      Record<string, unknown>
    >
  ).map((sc) => ({
    id: String(sc.id),
    name: String(sc.name),
    description: String(sc.description || ''),
    defaultUnit: String(sc.default_unit || 'pc'),
    sortOrder: Number(sc.sort_order) || 0,
    isDemo: sc.is_demo === 1,
  }));

  const inventory = (
    db.prepare('SELECT * FROM inventory_items ORDER BY name ASC').all() as Array<
      Record<string, unknown>
    >
  ).map(mapInventoryItemRow);

  const suppliers =
    canModifyInventory || canManageSettings
      ? (
          db.prepare('SELECT * FROM suppliers ORDER BY name ASC').all() as Array<
            Record<string, unknown>
          >
        ).map(mapSupplierRow)
      : [];

  const stockMovements = (
    db.prepare('SELECT * FROM stock_movements ORDER BY created_at DESC LIMIT 200').all() as Array<
      Record<string, unknown>
    >
  ).map(mapStockMovementRow);

  const customers = (
    db.prepare('SELECT * FROM customers ORDER BY name ASC').all() as Array<Record<string, unknown>>
  ).map((c) => ({
    id: String(c.id),
    name: String(c.name),
    phone: String(c.phone || ''),
    email: String(c.email || ''),
    address: String(c.address || ''),
    group: c.customer_group as Customer['group'],
    discountPercent: Number(c.discount_percent) || 0,
    loyaltyPoints: Number(c.loyalty_points) || 0,
    outstandingBalance: Number(c.outstanding_balance) || 0,
    totalSpent: Number(c.total_spent) || 0,
    notes: String(c.notes || ''),
    isDemo: c.is_demo === 1,
    createdAt: String(c.created_at),
  }));

  const transactions = (
    db.prepare('SELECT * FROM transactions ORDER BY created_at DESC LIMIT 300').all() as Array<
      Record<string, unknown>
    >
  ).map(mapTransactionRow);

  const printJobs = (
    db.prepare('SELECT * FROM print_jobs ORDER BY created_at DESC LIMIT 200').all() as Array<
      Record<string, unknown>
    >
  ).map(mapPrintJobRow);

  const expenses =
    canViewAnalytics || canManageExpenses
      ? (
          db
            .prepare('SELECT * FROM expenses ORDER BY expense_date DESC, created_at DESC LIMIT 200')
            .all() as Array<Record<string, unknown>>
        ).map((e) => ({
          id: String(e.id),
          category: e.category as ExpenseRecord['category'],
          description: String(e.description),
          amount: Number(e.amount) || 0,
          vendor: String(e.vendor || ''),
          recordedBy: String(e.recorded_by),
          expenseDate: String(e.expense_date),
          isDemo: e.is_demo === 1,
          createdAt: String(e.created_at),
        }))
      : [];

  const shifts = (
    db.prepare('SELECT * FROM cashier_shifts ORDER BY started_at DESC LIMIT 50').all() as Array<
      Record<string, unknown>
    >
  ).map((s) => ({
    id: String(s.id),
    cashierId: String(s.cashier_id),
    cashierName: String(s.cashier_name),
    status: s.status as 'open' | 'closed',
    openingCash: Number(s.opening_cash) || 0,
    cashSales: Number(s.cash_sales) || 0,
    electronicSales: Number(s.electronic_sales) || 0,
    refundsTotal: Number(s.refunds_total) || 0,
    cashMovements: parseJsonSafe(s.cash_movements_json as string, []),
    expectedCash: Number(s.expected_cash) || 0,
    actualCash: s.actual_cash !== null ? Number(s.actual_cash) : null,
    discrepancy: s.discrepancy !== null ? Number(s.discrepancy) : null,
    reconciliationNote: String(s.reconciliation_note || ''),
    startedAt: String(s.started_at),
    endedAt: s.ended_at ? String(s.ended_at) : null,
  }));

  const allUserRows = db.prepare('SELECT * FROM users ORDER BY created_at ASC').all() as UserRow[];
  const users = canManageUsers
    ? allUserRows.map(sanitizeUser)
    : allUserRows.filter((u) => u.id === req.authUser?.id).map(sanitizeUser);
  const quickUsers = allUserRows
    .filter((u) => u.is_active === 1)
    .map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.full_name,
      role: u.role,
      hasPin: Boolean(u.pin_hash),
    }));

  const auditLogs =
    canManageUsers || canViewAnalytics
      ? (
          db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100').all() as Array<
            Record<string, unknown>
          >
        ).map((a) => ({
          id: String(a.id),
          actorId: String(a.actor_id),
          actorName: String(a.actor_name),
          action: String(a.action),
          entityType: String(a.entity_type),
          entityId: String(a.entity_id),
          summary: String(a.summary),
          createdAt: String(a.created_at),
        }))
      : [];

  const rawCriticalAlertConfig = getCriticalAlertConfig();
  const criticalAlertConfig = canManageSettings
    ? rawCriticalAlertConfig
    : { ...rawCriticalAlertConfig, recipientEmails: [] };
  const criticalAlertEvents = listCriticalAlertEvents(100);
  const criticalAlertSmtpConfigured = isSmtpConfigured();
  const supplierDocuments =
    canModifyInventory || canManageSettings
      ? (
          db.prepare('SELECT * FROM supplier_documents ORDER BY created_at DESC').all() as Array<
            Record<string, unknown>
          >
        ).map(mapSupplierDocumentRow)
      : [];

  res.json({
    settings,
    categories,
    supplyCategories,
    services,
    inventory,
    suppliers,
    supplierDocuments,
    stockMovements,
    customers,
    transactions,
    printJobs,
    expenses,
    shifts,
    users,
    quickUsers,
    auditLogs,
    criticalAlertConfig,
    criticalAlertEvents,
    criticalAlertSmtpConfigured,
    serverTime: new Date().toISOString(),
  });
});

catalogRouter.put(
  '/settings',
  requireAuth,
  requirePermission('manage_settings', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const incomingRaw = requirePlainObject(req.body, 'Settings payload');
    const incoming = incomingRaw as unknown as AppSettings;
    if (
      !incoming.branding ||
      typeof incoming.branding !== 'object' ||
      Array.isArray(incoming.branding) ||
      !incoming.tokens ||
      typeof incoming.tokens !== 'object' ||
      Array.isArray(incoming.tokens)
    ) {
      return res.status(400).json({ error: 'Invalid settings payload.' });
    }

    const logoValidation = sanitizeBrandingLogoDataUrl(incoming.branding.logoDataUrl);
    if (!logoValidation.valid) {
      return res.status(400).json({ error: logoValidation.error });
    }

    const taxRateRaw = incoming.taxAndCurrency?.taxRatePercent;
    if (
      taxRateRaw !== undefined &&
      (!Number.isFinite(Number(taxRateRaw)) || Number(taxRateRaw) < 0 || Number(taxRateRaw) > 100)
    ) {
      return res.status(400).json({ error: 'Tax rate percent must be between 0 and 100.' });
    }
    const decimalRaw = incoming.taxAndCurrency?.decimalPlaces;
    if (
      decimalRaw !== undefined &&
      (!Number.isInteger(Number(decimalRaw)) || Number(decimalRaw) < 0 || Number(decimalRaw) > 4)
    ) {
      return res.status(400).json({ error: 'Decimal places must be an integer between 0 and 4.' });
    }
    const roundingRaw = incoming.taxAndCurrency?.roundingMode;
    if (
      roundingRaw !== undefined &&
      !['none', 'nearest_0_25', 'nearest_1'].includes(String(roundingRaw))
    ) {
      return res.status(400).json({ error: 'Invalid rounding mode.' });
    }
    const customWidthRaw = incoming.receiptTemplate?.customWidthMm;
    if (
      customWidthRaw !== undefined &&
      (!Number.isFinite(Number(customWidthRaw)) ||
        Number(customWidthRaw) < 40 ||
        Number(customWidthRaw) > 120)
    ) {
      return res.status(400).json({ error: 'Receipt custom width must be between 40mm and 120mm.' });
    }
    const cartWidthRaw = incoming.posLayout?.cartPanelWidthPx;
    if (
      cartWidthRaw !== undefined &&
      (!Number.isFinite(Number(cartWidthRaw)) ||
        Number(cartWidthRaw) < 280 ||
        Number(cartWidthRaw) > 720)
    ) {
      return res.status(400).json({ error: 'POS cart panel width must be between 280px and 720px.' });
    }

    const existingRow = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get('app_settings') as
      | { value_json: string }
      | undefined;
    const existingSettings = existingRow
      ? parseJsonSafe<AppSettings>(existingRow.value_json, DEFAULT_SETTINGS)
      : DEFAULT_SETTINGS;

    const existingPermissions = getRolePermissionsFromDb();
    const canManageUsers = userHasPermission(req.authUser, 'manage_users');
    const incomingPermissions = incoming.rolePermissions
      ? mergeRolePermissions(incoming.rolePermissions)
      : existingPermissions;
    if (
      incoming.rolePermissions &&
      !canManageUsers &&
      JSON.stringify(incomingPermissions) !== JSON.stringify(existingPermissions)
    ) {
      return res.status(403).json({
        error: 'Only the owner or users with Staff & Permissions access can modify role permissions.',
        requiredPermission: 'manage_users',
      });
    }

    const sanitizedTokensBase = sanitizeThemePaletteColors(incoming.tokens, DEFAULT_SETTINGS.tokens);
    const presetId =
      typeof incoming.tokens.colorPresetId === 'string' &&
      getColorTemplateById(incoming.tokens.colorPresetId)
        ? incoming.tokens.colorPresetId
        : incoming.tokens.colorPresetId === 'custom'
          ? 'custom'
          : DEFAULT_SETTINGS.tokens.colorPresetId;
    const preset = getColorTemplateById(presetId);
    const sanitizedDarkTokens =
      incoming.tokens.darkTokens && typeof incoming.tokens.darkTokens === 'object'
        ? sanitizeThemePaletteColors(
            incoming.tokens.darkTokens,
            preset?.dark ?? DEFAULT_DARK_PALETTE,
          )
        : undefined;

    const updated: AppSettings = {
      themeMode: incoming.themeMode ?? existingSettings.themeMode,
      density: incoming.density ?? existingSettings.density,
      defaultLandingModule: incoming.defaultLandingModule ?? existingSettings.defaultLandingModule,
      moduleOrder: Array.isArray(incoming.moduleOrder) ? incoming.moduleOrder : existingSettings.moduleOrder,
      hiddenModules: Array.isArray(incoming.hiddenModules)
        ? incoming.hiddenModules
        : existingSettings.hiddenModules,
      ...(incoming.shellPreferences !== undefined
        ? { shellPreferences: incoming.shellPreferences }
        : existingSettings.shellPreferences !== undefined
          ? { shellPreferences: existingSettings.shellPreferences }
          : {}),
      tokens: {
        ...DEFAULT_SETTINGS.tokens,
        ...incoming.tokens,
        ...sanitizedTokensBase,
        success: sanitizeHexColor(incoming.tokens.success, DEFAULT_SETTINGS.tokens.success),
        warning: sanitizeHexColor(incoming.tokens.warning, DEFAULT_SETTINGS.tokens.warning),
        error: sanitizeHexColor(incoming.tokens.error, DEFAULT_SETTINGS.tokens.error),
        colorPresetId: presetId,
        ...(sanitizedDarkTokens ? { darkTokens: sanitizedDarkTokens } : {}),
      },
      branding: {
        ...incoming.branding,
        logoDataUrl: logoValidation.value,
      },
      posLayout: incoming.posLayout ?? existingSettings.posLayout,
      dashboardWidgets: Array.isArray(incoming.dashboardWidgets)
        ? incoming.dashboardWidgets
        : existingSettings.dashboardWidgets,
      receiptTemplate: incoming.receiptTemplate ?? existingSettings.receiptTemplate,
      paymentMethods: Array.isArray(incoming.paymentMethods)
        ? incoming.paymentMethods
        : existingSettings.paymentMethods,
      taxAndCurrency: incoming.taxAndCurrency ?? existingSettings.taxAndCurrency,
      rolePermissions: canManageUsers ? incomingPermissions : existingPermissions,
      demoModeActive:
        typeof incoming.demoModeActive === 'boolean'
          ? incoming.demoModeActive
          : existingSettings.demoModeActive,
      updatedAt: new Date().toISOString(),
    };
    db.prepare(
      'INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)',
    ).run('app_settings', JSON.stringify(updated), updated.updatedAt);

    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'SETTINGS_UPDATED',
      'app_settings',
      'app_settings',
      'Updated business branding, tax, permissions, and system settings',
    );
    return res.json(updated);
  },
);

catalogRouter.post(
  '/categories',
  requireAuth,
  requirePermission('manage_services', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const body = requirePlainObject(req.body, 'Category');
    const name = requireNonEmptyString(body.name, 'Category name', 80);
    const sortOrder = parseFiniteNumber(body.sortOrder, 'Sort order', {
      min: 0,
      max: 10000,
      integer: true,
      fallback: 10,
    });
    const cat: ServiceCategory = {
      id: genId('cat'),
      name,
      sortOrder,
      isDemo: false,
    };
    db.prepare('INSERT INTO categories (id, name, sort_order, is_demo) VALUES (?, ?, ?, 0)').run(
      cat.id,
      cat.name,
      cat.sortOrder,
    );
    return res.status(201).json(cat);
  },
);

catalogRouter.delete(
  '/categories/:id',
  requireAuth,
  requirePermission('manage_services', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    db.prepare('DELETE FROM categories WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  },
);

catalogRouter.post(
  '/services',
  requireAuth,
  requirePermission('manage_services', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const body = (req.body || {}) as Partial<PrintService>;
    const validation = normalizeAndValidateServicePayload(body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }
    const s = validation.service;

    const categoryExists = db
      .prepare('SELECT id FROM categories WHERE id = ?')
      .get(s.categoryId) as { id: string } | undefined;
    if (!categoryExists) {
      return res.status(400).json({ error: 'Selected service category does not exist.' });
    }

    const skuConflict = db
      .prepare('SELECT id FROM services WHERE LOWER(sku) = LOWER(?)')
      .get(s.sku) as { id: string } | undefined;
    if (skuConflict) {
      return res.status(409).json({ error: `A service with SKU "${s.sku}" already exists.` });
    }

    if (s.barcode) {
      const barcodeConflict = db
        .prepare("SELECT id FROM services WHERE barcode != '' AND LOWER(barcode) = LOWER(?)")
        .get(s.barcode) as { id: string } | undefined;
      if (barcodeConflict) {
        return res.status(409).json({ error: `A service with barcode "${s.barcode}" already exists.` });
      }
    }

    const requestedId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : '';
    if (requestedId && !isSafeEntityId(requestedId)) {
      return res.status(400).json({ error: 'Invalid service ID format.' });
    }
    const id = requestedId || genId('srv');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO services (
        id, sku, barcode, name, category_id, description, icon_name, pricing_method, base_price, unit_label,
        cost_estimate, requires_configuration, requires_production_job, allow_custom_dimensions,
        allow_pages_and_copies, allow_rush_fee, rush_fee_percent, default_design_fee,
        bulk_tiers_json, formula_expression, attribute_groups_json, consumables_json,
        is_favorite, is_archived, is_demo, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      id,
      s.sku,
      s.barcode || '',
      s.name,
      s.categoryId,
      s.description,
      s.iconName,
      s.pricingMethod,
      s.basePrice,
      s.unitLabel,
      s.costEstimate,
      s.requiresConfiguration ? 1 : 0,
      s.requiresProductionJob ? 1 : 0,
      s.allowCustomDimensions ? 1 : 0,
      s.allowPagesAndCopies ? 1 : 0,
      s.allowRushFee ? 1 : 0,
      s.rushFeePercent,
      s.defaultDesignFee,
      JSON.stringify(s.bulkTiers),
      s.formulaExpression || '',
      JSON.stringify(s.attributeGroups),
      JSON.stringify(s.consumables),
      s.isFavorite ? 1 : 0,
      s.isArchived ? 1 : 0,
      now,
    );
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'SERVICE_CREATED',
      'service',
      id,
      `Created printing service ${s.name} (${s.sku})`,
    );
    const created = db.prepare('SELECT * FROM services WHERE id = ?').get(id) as Record<string, unknown>;
    return res.status(201).json(mapServiceRow(created));
  },
);

catalogRouter.put(
  '/services/:id',
  requireAuth,
  requirePermission('manage_services', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const existingRow = db.prepare('SELECT * FROM services WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existingRow) return res.status(404).json({ error: 'Service not found.' });

    const existing = mapServiceRow(existingRow);
    const body = (req.body || {}) as Partial<PrintService>;
    const merged: Partial<PrintService> = {
      ...existing,
      ...body,
      id,
    };

    const validation = normalizeAndValidateServicePayload(merged);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }
    const s = validation.service;

    const categoryExists = db
      .prepare('SELECT id FROM categories WHERE id = ?')
      .get(s.categoryId) as { id: string } | undefined;
    if (!categoryExists) {
      return res.status(400).json({ error: 'Selected service category does not exist.' });
    }

    const skuConflict = db
      .prepare('SELECT id FROM services WHERE LOWER(sku) = LOWER(?) AND id != ?')
      .get(s.sku, id) as { id: string } | undefined;
    if (skuConflict) {
      return res.status(409).json({ error: `A service with SKU "${s.sku}" already exists.` });
    }

    if (s.barcode) {
      const barcodeConflict = db
        .prepare("SELECT id FROM services WHERE barcode != '' AND LOWER(barcode) = LOWER(?) AND id != ?")
        .get(s.barcode, id) as { id: string } | undefined;
      if (barcodeConflict) {
        return res.status(409).json({ error: `A service with barcode "${s.barcode}" already exists.` });
      }
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE services SET
        sku = ?, barcode = ?, name = ?, category_id = ?, description = ?, icon_name = ?, pricing_method = ?,
        base_price = ?, unit_label = ?, cost_estimate = ?, requires_configuration = ?,
        requires_production_job = ?, allow_custom_dimensions = ?, allow_pages_and_copies = ?,
        allow_rush_fee = ?, rush_fee_percent = ?, default_design_fee = ?, bulk_tiers_json = ?,
        formula_expression = ?, attribute_groups_json = ?, consumables_json = ?, is_favorite = ?,
        is_archived = ?, updated_at = ?
      WHERE id = ?
    `).run(
      s.sku,
      s.barcode || '',
      s.name,
      s.categoryId,
      s.description,
      s.iconName,
      s.pricingMethod,
      s.basePrice,
      s.unitLabel,
      s.costEstimate,
      s.requiresConfiguration ? 1 : 0,
      s.requiresProductionJob ? 1 : 0,
      s.allowCustomDimensions ? 1 : 0,
      s.allowPagesAndCopies ? 1 : 0,
      s.allowRushFee ? 1 : 0,
      s.rushFeePercent,
      s.defaultDesignFee,
      JSON.stringify(s.bulkTiers),
      s.formulaExpression || '',
      JSON.stringify(s.attributeGroups),
      JSON.stringify(s.consumables),
      s.isFavorite ? 1 : 0,
      s.isArchived ? 1 : 0,
      now,
      id,
    );
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'SERVICE_UPDATED',
      'service',
      id,
      `Updated printing service ${s.name} (${s.sku})`,
    );
    const updated = db.prepare('SELECT * FROM services WHERE id = ?').get(id) as Record<string, unknown>;
    return res.json(mapServiceRow(updated));
  },
);

catalogRouter.post(
  '/services/:id/duplicate',
  requireAuth,
  requirePermission('manage_services', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const sourceId = String(req.params.id);
    const sourceRow = db.prepare('SELECT * FROM services WHERE id = ?').get(sourceId) as
      | Record<string, unknown>
      | undefined;
    if (!sourceRow) {
      return res.status(404).json({ error: 'Source service not found.' });
    }

    const sourceService = mapServiceRow(sourceRow);
    const allRows = db.prepare('SELECT * FROM services').all() as Array<Record<string, unknown>>;
    const existingServices = allRows.map(mapServiceRow);
    const draft = cloneServiceDraft(sourceService, existingServices);

    const overrides = (req.body || {}) as Partial<PrintService>;
    const validation = normalizeAndValidateServicePayload({
      ...draft,
      ...(typeof overrides.name === 'string' && overrides.name.trim()
        ? { name: overrides.name.trim() }
        : {}),
      ...(typeof overrides.sku === 'string' && overrides.sku.trim()
        ? { sku: overrides.sku.trim() }
        : {}),
      ...(typeof overrides.categoryId === 'string' && overrides.categoryId.trim()
        ? { categoryId: overrides.categoryId.trim() }
        : {}),
    });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }
    const s = validation.service;

    const skuConflict = db
      .prepare('SELECT id FROM services WHERE LOWER(sku) = LOWER(?)')
      .get(s.sku) as { id: string } | undefined;
    if (skuConflict) {
      return res.status(409).json({ error: `A service with SKU "${s.sku}" already exists.` });
    }

    const newId = genId('srv');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO services (
        id, sku, barcode, name, category_id, description, icon_name, pricing_method, base_price, unit_label,
        cost_estimate, requires_configuration, requires_production_job, allow_custom_dimensions,
        allow_pages_and_copies, allow_rush_fee, rush_fee_percent, default_design_fee,
        bulk_tiers_json, formula_expression, attribute_groups_json, consumables_json,
        is_favorite, is_archived, is_demo, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      newId,
      s.sku,
      s.barcode || '',
      s.name,
      s.categoryId,
      s.description,
      s.iconName,
      s.pricingMethod,
      s.basePrice,
      s.unitLabel,
      s.costEstimate,
      s.requiresConfiguration ? 1 : 0,
      s.requiresProductionJob ? 1 : 0,
      s.allowCustomDimensions ? 1 : 0,
      s.allowPagesAndCopies ? 1 : 0,
      s.allowRushFee ? 1 : 0,
      s.rushFeePercent,
      s.defaultDesignFee,
      JSON.stringify(s.bulkTiers),
      s.formulaExpression || '',
      JSON.stringify(s.attributeGroups),
      JSON.stringify(s.consumables),
      s.isFavorite ? 1 : 0,
      s.isArchived ? 1 : 0,
      now,
    );

    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'SERVICE_DUPLICATED',
      'service',
      newId,
      `Duplicated ${sourceService.name} into ${s.name} (${s.sku})`,
    );

    const created = db
      .prepare('SELECT * FROM services WHERE id = ?')
      .get(newId) as Record<string, unknown>;
    return res.status(201).json(mapServiceRow(created));
  },
);

catalogRouter.delete(
  '/services/:id',
  requireAuth,
  requirePermission('manage_services', ['admin', 'manager']),
  (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT id, name FROM services WHERE id = ?').get(id) as
      | { id: string; name: string }
      | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Service not found.' });
    }
    db.prepare('DELETE FROM services WHERE id = ?').run(id);
    writeAuditLog(
      req.authUser!.id,
      req.authUser!.fullName,
      'SERVICE_DELETED',
      'service',
      id,
      `Deleted service ${existing.name} (${id})`,
    );
    return res.json({ ok: true });
  },
);
