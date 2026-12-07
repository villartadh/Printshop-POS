import type { ApiFieldDoc, ApiResponseDoc } from '../shared/apiDocsTypes.ts';

export interface EndpointDocSpec {
  summary: string;
  description: string;
  group?: string;
  pathParams?: ApiFieldDoc[];
  queryParams?: ApiFieldDoc[];
  requestBody?: {
    contentType: string;
    fields: ApiFieldDoc[];
    example: unknown;
  };
  responses: ApiResponseDoc[];
}

const ERR_400 = (detail = 'Invalid or missing request parameters.'): ApiResponseDoc => ({
  status: 400,
  label: 'Bad Request',
  description: detail,
  example: { error: detail },
});

const ERR_401: ApiResponseDoc = {
  status: 401,
  label: 'Unauthorized',
  description: 'Missing, invalid, or expired Bearer session token.',
  example: { error: 'Authentication required. Please sign in.' },
};

const ERR_403: ApiResponseDoc = {
  status: 403,
  label: 'Forbidden',
  description: 'Authenticated user role does not have permission for this endpoint.',
  example: { error: 'Permission denied for your current role.' },
};

const ERR_404 = (entity = 'Resource'): ApiResponseDoc => ({
  status: 404,
  label: 'Not Found',
  description: `${entity} with the specified ID does not exist.`,
  example: { error: `${entity} not found.` },
});

const ERR_409 = (detail = 'Conflict with existing record state.'): ApiResponseDoc => ({
  status: 409,
  label: 'Conflict',
  description: detail,
  example: { error: detail },
});

const USER_SUMMARY_EXAMPLE = {
  id: 'usr_01JABC',
  username: 'admin',
  fullName: 'Maria Santos',
  email: 'maria@printshop.local',
  role: 'admin',
  isActive: true,
  hasPin: true,
  preferredLandingModule: 'pos',
  createdAt: '2026-11-28T08:00:00.000Z',
};

const SESSION_EXAMPLE = {
  token: 'eyJzaWQiOiJzZXNfMTIzNCIsInVpZCI6InVzcl8wMUpBQkMifQ.hmac_signature',
  user: USER_SUMMARY_EXAMPLE,
  deviceId: 'web-browser',
  deviceName: 'Front Counter Chrome',
  expiresAt: '2026-12-05T08:00:00.000Z',
};

export const API_DOCS_CATALOG: Record<string, EndpointDocSpec> = {
  'GET /health': {
    summary: 'Health check',
    description: 'Verifies the Express API server is responsive and returns the current server UTC timestamp.',
    group: 'System & Docs',
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'API server is healthy.',
        fields: [
          { name: 'status', type: 'string', required: true, description: 'Always "ok" when healthy.' },
          { name: 'time', type: 'string (ISO 8601)', required: true, description: 'Current server timestamp.' },
        ],
        example: { status: 'ok', time: '2026-11-28T10:00:00.000Z' },
      },
    ],
  },

  'GET /docs': {
    summary: 'Automated API specification',
    description:
      'Introspects live routes registered on src/server/routes.ts (and mounted sub-routers) and returns structured endpoints, RBAC rules, and expected request/response payloads.',
    group: 'System & Docs',
    queryParams: [
      {
        name: 'format',
        type: 'string',
        required: false,
        description: 'Pass "openapi" to receive an OpenAPI 3.0.3 JSON document instead of the native catalog.',
        example: 'openapi',
      },
    ],
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Returns discovered endpoints and schema metadata.',
        fields: [
          { name: 'title', type: 'string', required: true, description: 'API specification title.' },
          { name: 'version', type: 'string', required: true, description: 'Schema version.' },
          { name: 'basePath', type: 'string', required: true, description: 'Mounted API prefix (/api).' },
          { name: 'totalEndpoints', type: 'number', required: true, description: 'Count of live discovered endpoints.' },
          { name: 'groups', type: 'string[]', required: true, description: 'Ordered functional endpoint groups.' },
          { name: 'endpoints', type: 'ApiEndpointDoc[]', required: true, description: 'Complete endpoint catalog.' },
        ],
        example: {
          title: 'Printshop POS API',
          version: '1.0.0',
          basePath: '/api',
          sourceEntry: 'src/server/routes.ts',
          generatedAt: '2026-11-28T10:00:00.000Z',
          totalEndpoints: 58,
          documentedCount: 58,
          groups: ['Auth & Users', 'Catalog & Settings'],
          endpoints: [],
        },
      },
      ERR_401,
    ],
  },

  // ---------------- AUTH & USERS ----------------
  'GET /auth/status': {
    summary: 'Get initialization status',
    description:
      'Checks whether initial administrator onboarding is needed without enumerating active staff accounts.',
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Initialization flag indicating whether setup-admin is required.',
        fields: [
          { name: 'needsSetup', type: 'boolean', required: true, description: 'True when zero active admin users exist.' },
        ],
        example: {
          needsSetup: false,
        },
      },
    ],
  },

  'POST /auth/setup-admin': {
    summary: 'Create first administrator account',
    description: 'One-time bootstrap endpoint to create the initial store admin and immediately issue an authenticated session.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'username', type: 'string', required: true, description: 'Unique login handle (max 60 chars).' },
        { name: 'fullName', type: 'string', required: true, description: 'Display name on receipts and audit logs.' },
        { name: 'password', type: 'string', required: true, description: 'Password between 6 and 200 characters.' },
        { name: 'pin', type: 'string', required: false, description: 'Optional 4–6 digit terminal quick-switch PIN.' },
        { name: 'email', type: 'string', required: false, description: 'Optional administrator email.' },
        { name: 'deviceId', type: 'string', required: false, description: 'Client terminal identifier.' },
        { name: 'deviceName', type: 'string', required: false, description: 'Human-readable terminal label.' },
      ],
      example: {
        username: 'admin',
        fullName: 'Maria Santos',
        email: 'maria@printshop.local',
        password: 'ChangeMe123!',
        pin: '1234',
        deviceId: 'web-browser',
        deviceName: 'Front Counter Chrome',
      },
    },
    responses: [
      {
        status: 201,
        label: 'Created',
        description: 'Admin account created and session issued.',
        example: SESSION_EXAMPLE,
      },
      ERR_400('Username, full name, and a password of at least 6 characters are required.'),
      ERR_409('An administrator account already exists. Please sign in.'),
    ],
  },

  'POST /auth/login': {
    summary: 'Sign in with username/email & password',
    description: 'Authenticates an active user by username or email and returns a signed Bearer token.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'username', type: 'string', required: true, description: 'Username or email address.' },
        { name: 'password', type: 'string', required: true, description: 'Account password.' },
        { name: 'deviceId', type: 'string', required: false, description: 'Client terminal identifier.' },
        { name: 'deviceName', type: 'string', required: false, description: 'Human-readable terminal label.' },
      ],
      example: {
        username: 'admin',
        password: 'ChangeMe123!',
        deviceId: 'pos-desk-1',
        deviceName: 'Counter Terminal 1',
      },
    },
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Authenticated session payload.',
        example: SESSION_EXAMPLE,
      },
      ERR_400('Username and password are required.'),
      { status: 401, label: 'Unauthorized', description: 'Invalid credentials.', example: { error: 'Invalid username or password.' } },
    ],
  },

  'POST /auth/pin-login': {
    summary: 'Sign in with cashier PIN',
    description: 'Fast terminal switch or sign-in using a user ID or username/email and 4–6 digit numeric PIN.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'userId', type: 'string', required: false, description: 'Target user ID (required when switching within an authenticated terminal).' },
        { name: 'username', type: 'string', required: false, description: 'Username or email (required when userId is not supplied).' },
        { name: 'pin', type: 'string | number', required: true, description: '4–6 digit numeric PIN.' },
        { name: 'deviceId', type: 'string', required: false, description: 'Client terminal identifier.' },
        { name: 'deviceName', type: 'string', required: false, description: 'Human-readable terminal label.' },
      ],
      example: { username: 'cashier1', pin: '1234', deviceId: 'pos-desk-1', deviceName: 'Counter Terminal 1' },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Authenticated session payload.', example: SESSION_EXAMPLE },
      ERR_400('Username or operator selection is required for PIN sign-in.'),
      { status: 401, label: 'Unauthorized', description: 'Invalid PIN.', example: { error: 'Invalid cashier PIN.' } },
    ],
  },

  'POST /auth/logout': {
    summary: 'Sign out current session',
    description: 'Invalidates the Bearer session token used in the Authorization header.',
    responses: [
      { status: 200, label: 'OK', description: 'Session deleted.', example: { ok: true } },
      ERR_401,
    ],
  },

  'GET /auth/sessions': {
    summary: 'List active terminal sessions',
    description: 'Returns all unexpired terminal sessions across staff members.',
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Array of active sessions.',
        example: [
          {
            id: 'ses_1234',
            userId: 'usr_01JABC',
            userName: 'Maria Santos',
            role: 'admin',
            deviceId: 'web-browser',
            deviceName: 'Front Counter Chrome',
            createdAt: '2026-11-28T08:00:00.000Z',
            lastSeenAt: '2026-11-28T09:50:00.000Z',
            isCurrent: true,
          },
        ],
      },
      ERR_401,
    ],
  },

  'DELETE /auth/sessions/:id': {
    summary: 'Revoke a terminal session',
    description: 'Revokes the caller’s own session or any user session if called by an admin.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Session ID to revoke.', example: 'ses_1234' }],
    responses: [
      { status: 200, label: 'OK', description: 'Session revoked.', example: { ok: true } },
      ERR_401,
      ERR_403,
      ERR_404('Session'),
    ],
  },

  'POST /auth/users': {
    summary: 'Create staff user account',
    description: 'Creates a new admin, manager, cashier, or operator account with password and optional terminal PIN.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'username', type: 'string', required: true, description: 'Unique username (lowercased).' },
        { name: 'fullName', type: 'string', required: true, description: 'Staff member full name.' },
        { name: 'password', type: 'string', required: true, description: 'Password (6–200 chars).' },
        { name: 'role', type: "'admin' | 'manager' | 'cashier' | 'operator'", required: true, description: 'RBAC role.' },
        { name: 'pin', type: 'string', required: false, description: 'Optional 4–6 digit PIN.' },
        { name: 'email', type: 'string', required: false, description: 'Optional staff email.' },
        { name: 'customPermissions', type: 'Partial<Record<PermissionKey, boolean>>', required: false, description: 'Optional per-user RBAC permission overrides.' },
      ],
      example: {
        username: 'cashier1',
        fullName: 'Juan Dela Cruz',
        email: 'juan@printshop.local',
        role: 'cashier',
        password: 'StaffPassword123',
        pin: '4321',
      },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Sanitized user account.', example: { ...USER_SUMMARY_EXAMPLE, username: 'cashier1', role: 'cashier' } },
      ERR_400('Username, full name, and 6+ char password required.'),
      ERR_401,
      ERR_403,
      ERR_409('Username already exists.'),
    ],
  },

  'PATCH /auth/users/:id': {
    summary: 'Update staff user account',
    description: 'Updates profile details, RBAC role, active status, password, or terminal PIN.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'User ID.', example: 'usr_01JABC' }],
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'fullName', type: 'string', required: false, description: 'Updated full name.' },
        { name: 'email', type: 'string', required: false, description: 'Updated email address.' },
        { name: 'role', type: 'UserRole', required: false, description: 'Updated role.' },
        { name: 'isActive', type: 'boolean', required: false, description: 'Enable/disable sign-in.' },
        { name: 'newPassword', type: 'string', required: false, description: 'Replacement password (6+ chars).' },
        { name: 'newPin', type: 'string', required: false, description: 'Replacement 4–6 digit PIN or empty string to clear.' },
        { name: 'customPermissions', type: 'Partial<Record<PermissionKey, boolean>>', required: false, description: 'Optional per-user RBAC permission overrides.' },
      ],
      example: { role: 'manager', isActive: true, newPin: '5678' },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated user account.', example: USER_SUMMARY_EXAMPLE },
      ERR_400('Invalid user role.'),
      ERR_401,
      ERR_403,
      ERR_404('User'),
    ],
  },

  'POST /auth/change-credentials': {
    summary: 'Update own password, PIN, or username',
    description:
      'Allows the authenticated user to rotate their password, terminal PIN, or username after verifying their current password, revoking other active sessions.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'currentPassword', type: 'string', required: true, description: 'Current password for re-authentication.' },
        { name: 'newUsername', type: 'string', required: false, description: 'Optional replacement username.' },
        { name: 'newPassword', type: 'string', required: false, description: 'Optional replacement password (6–200 chars).' },
        { name: 'newPin', type: 'string', required: false, description: 'Optional 4–6 digit PIN or empty string to clear.' },
      ],
      example: { currentPassword: 'CurrentPassword123', newPassword: 'NewPassword456', newPin: '5678' },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated user profile.', example: USER_SUMMARY_EXAMPLE },
      ERR_400('New password must be 6 to 200 characters.'),
      ERR_401,
      ERR_409('That username is already taken.'),
    ],
  },

  'POST /auth/reset-credentials': {
    summary: 'Reset all store login credentials',
    description:
      'Administrator-only endpoint requiring current password verification and explicit confirmation to clear all users and sessions and return to first-run setup without deleting catalog or sales data.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'currentPassword', type: 'string', required: true, description: 'Current administrator password.' },
        { name: 'confirmPhrase', type: 'string', required: true, description: 'Must equal "RESET".' },
      ],
      example: { currentPassword: 'AdminPassword123', confirmPhrase: 'RESET' },
    },
    responses: [
      { status: 200, label: 'OK', description: 'All accounts and sessions cleared; setup required.', example: { ok: true, needsSetup: true } },
      ERR_400('Type RESET to confirm clearing all login credentials.'),
      ERR_401,
      ERR_403,
    ],
  },

  'POST /auth/recover-admin': {
    summary: 'Recover admin access via server recovery key',
    description:
      'Protected endpoint gated by the host ADMIN_RECOVERY_KEY environment variable (12+ chars) to reclaim administrator credentials and revoke prior sessions.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'recoveryKey', type: 'string', required: true, description: 'Matches host ADMIN_RECOVERY_KEY.' },
        { name: 'username', type: 'string', required: true, description: 'Admin username to create or update.' },
        { name: 'fullName', type: 'string', required: true, description: 'Admin full name.' },
        { name: 'password', type: 'string', required: true, description: 'New admin password (6–200 chars).' },
        { name: 'pin', type: 'string', required: false, description: 'Optional 4–6 digit terminal PIN.' },
        { name: 'email', type: 'string', required: false, description: 'Optional contact email.' },
      ],
      example: {
        recoveryKey: '<server-recovery-key>',
        username: 'admin',
        fullName: 'Store Owner',
        password: 'NewAdminPassword123',
        pin: '1234',
      },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Recovered admin session.', example: SESSION_EXAMPLE },
      ERR_400('New password must be 6 to 200 characters.'),
      ERR_401,
    ],
  },

  // ---------------- CATALOG & SETTINGS ----------------
  'GET /bootstrap': {
    summary: 'Load initial POS workspace state',
    description:
      'Hydrates settings, categories, services, inventory, suppliers, documents, stock movements, customers, transactions, print jobs, expenses, shifts, users, audit logs, and alert configs in a single call.',
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Complete POS application state snapshot.',
        example: {
          settings: { branding: { businessName: 'Print & Copy Studio' }, taxAndCurrency: { currencySymbol: '₱' } },
          categories: [{ id: 'cat-doc', name: 'Documents', sortOrder: 1, isDemo: false }],
          supplyCategories: [{ id: 'supcat-paper', name: 'Paper & Media', defaultUnit: 'ream' }],
          services: [],
          inventory: [],
          suppliers: [],
          supplierDocuments: [],
          stockMovements: [],
          customers: [],
          transactions: [],
          printJobs: [],
          expenses: [],
          shifts: [],
          users: [USER_SUMMARY_EXAMPLE],
          auditLogs: [],
          criticalAlertConfig: { enabled: true, channel: 'email' },
          criticalAlertEvents: [],
          criticalAlertSmtpConfigured: false,
          serverTime: '2026-11-28T10:00:00.000Z',
        },
      },
      ERR_401,
    ],
  },

  'PUT /settings': {
    summary: 'Save store settings & tokens',
    description: 'Persists full AppSettings including branding, design tokens, POS layout, receipt templates, payment methods, and tax rules.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'branding', type: 'BrandingConfig', required: true, description: 'Business name, address, tax ID, receipt header/footer.' },
        { name: 'tokens', type: 'DesignTokens', required: true, description: 'Theme color palette, radius, and typography tokens.' },
        { name: 'taxAndCurrency', type: 'TaxCurrencyConfig', required: false, description: 'Currency symbol, tax rate, and rounding mode.' },
        { name: 'paymentMethods', type: 'PaymentMethodConfig[]', required: false, description: 'Enabled tender options.' },
      ],
      example: {
        branding: { appName: 'Printshop POS', businessName: 'Print & Copy Studio' },
        tokens: { primary: '#0D9488', navBackground: '#0B3445' },
        taxAndCurrency: { currencyCode: 'PHP', currencySymbol: '₱', taxEnabled: false, taxRatePercent: 12 },
      },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Persisted settings object with updatedAt.', example: { updatedAt: '2026-11-28T10:00:00.000Z' } },
      ERR_400('Invalid settings payload.'),
      ERR_401,
      ERR_403,
    ],
  },

  'POST /categories': {
    summary: 'Create service category',
    description: 'Adds a new printing service category used to organize POS tiles.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'name', type: 'string', required: true, description: 'Display name of the category.' },
        { name: 'sortOrder', type: 'number', required: false, description: 'Ascending display priority (default 10).' },
      ],
      example: { name: 'Large Format Signage', sortOrder: 2 },
    },
    responses: [
      { status: 201, label: 'Created', description: 'New category record.', example: { id: 'cat_01', name: 'Large Format Signage', sortOrder: 2, isDemo: false } },
      ERR_400('Category name is required.'),
      ERR_401,
      ERR_403,
    ],
  },

  'DELETE /categories/:id': {
    summary: 'Delete service category',
    description: 'Removes a service category by ID.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Category ID.', example: 'cat_01' }],
    responses: [
      { status: 200, label: 'OK', description: 'Category removed.', example: { ok: true } },
      ERR_401,
      ERR_403,
    ],
  },

  'POST /services': {
    summary: 'Create dynamic printing service',
    description: 'Creates a reusable printing service with pricing method, bulk quantity tiers, formula expression, dynamic attribute option groups, and inventory material bindings.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'sku', type: 'string', required: true, description: 'Unique SKU code.' },
        { name: 'barcode', type: 'string', required: false, description: 'Optional scannable EAN/UPC/Code128 barcode.' },
        { name: 'name', type: 'string', required: true, description: 'Service display name.' },
        { name: 'categoryId', type: 'string', required: true, description: 'Existing category ID.' },
        { name: 'pricingMethod', type: 'PricingMethod', required: true, description: 'fixed | per_page | per_sq_ft | tiered_bulk | formula.' },
        { name: 'basePrice', type: 'number', required: true, description: 'Base unit rate.' },
        { name: 'unitLabel', type: 'string', required: true, description: 'Unit label (page, sq ft, pc, set).' },
        { name: 'bulkTiers', type: 'BulkTier[]', required: false, description: 'Optional quantity break pricing tiers.' },
        { name: 'attributeGroups', type: 'ServiceAttributeGroup[]', required: false, description: 'Dynamic option groups with priceDelta or priceMultiplier.' },
        { name: 'consumables', type: 'ServiceConsumableBinding[]', required: false, description: 'Linked inventory items auto-deducted at checkout.' },
      ],
      example: {
        sku: 'MUG-SUB-01',
        name: 'Custom Mug Sublimation',
        categoryId: 'cat-merch',
        pricingMethod: 'tiered_bulk',
        basePrice: 180,
        unitLabel: 'pc',
        costEstimate: 65,
        requiresConfiguration: true,
        requiresProductionJob: true,
        bulkTiers: [{ minQty: 10, maxQty: 49, unitPrice: 150 }],
        attributeGroups: [
          {
            key: 'mugType',
            label: 'Mug Style',
            defaultOptionId: 'classic',
            options: [
              { id: 'classic', label: 'White Ceramic', priceDelta: 0, priceMultiplier: 1 },
              { id: 'magic', label: 'Color-Changing Magic', priceDelta: 70, priceMultiplier: 1 },
            ],
          },
        ],
        consumables: [{ inventoryItemId: 'inv-mug', quantityPerUnit: 1 }],
      },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Saved PrintService object.', example: { id: 'srv_01', sku: 'MUG-SUB-01', name: 'Custom Mug Sublimation', basePrice: 180 } },
      ERR_400('Validation error or missing category.'),
      ERR_401,
      ERR_403,
      ERR_409('A service with SKU already exists.'),
    ],
  },

  'PUT /services/:id': {
    summary: 'Update printing service',
    description: 'Updates pricing rules, bulk tiers, dynamic option groups, or consumable bindings for an existing service.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Service ID.', example: 'srv_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'sku', type: 'string', required: false, description: 'Updated unique SKU code.' },
        { name: 'barcode', type: 'string', required: false, description: 'Updated scannable barcode.' },
        { name: 'name', type: 'string', required: false, description: 'Updated service name.' },
        { name: 'basePrice', type: 'number', required: false, description: 'Updated base rate.' },
        { name: 'isArchived', type: 'boolean', required: false, description: 'Hide service from POS terminal without deleting history.' },
      ],
      example: { basePrice: 195, isFavorite: true },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated PrintService object.', example: { id: 'srv_01', sku: 'MUG-SUB-01', basePrice: 195 } },
      ERR_400('Validation error.'),
      ERR_401,
      ERR_403,
      ERR_404('Service'),
      ERR_409('Duplicate SKU conflict.'),
    ],
  },

  'POST /services/:id/duplicate': {
    summary: 'Clone / duplicate service',
    description: 'Clones an existing printing service along with its tiers, option groups, and material bindings using a unique generated SKU.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Source service ID.', example: 'srv_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'name', type: 'string', required: false, description: 'Optional override name for cloned service.' },
        { name: 'sku', type: 'string', required: false, description: 'Optional custom SKU override.' },
        { name: 'categoryId', type: 'string', required: false, description: 'Optional target category ID.' },
      ],
      example: { name: 'Custom Mug Sublimation — Gift Boxed', sku: 'MUG-SUB-BOX' },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Newly duplicated PrintService record.', example: { id: 'srv_02', sku: 'MUG-SUB-BOX', name: 'Custom Mug Sublimation — Gift Boxed' } },
      ERR_401,
      ERR_403,
      ERR_404('Source service'),
      ERR_409('SKU conflict.'),
    ],
  },

  'DELETE /services/:id': {
    summary: 'Delete printing service',
    description: 'Permanently deletes a printing service and writes an audit log entry.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Service ID.', example: 'srv_01' }],
    responses: [
      { status: 200, label: 'OK', description: 'Service deleted.', example: { ok: true } },
      ERR_401,
      ERR_403,
      ERR_404('Service'),
    ],
  },

  // ---------------- POS, PRINT JOBS, CUSTOMERS, EXPENSES, SHIFTS ----------------
  'GET /transactions': {
    summary: 'List recent POS transactions',
    description:
      'Returns persisted POS transactions within a rolling day window (default 30 days) with optional transaction type and row limit filters.',
    queryParams: [
      {
        name: 'days',
        type: 'number',
        required: false,
        description: 'Rolling calendar day window from 1 to 365 (defaults to 30).',
        example: '30',
      },
      {
        name: 'type',
        type: "'sale' | 'quotation' | 'held'",
        required: false,
        description: 'Optional filter by transaction workflow type.',
        example: 'sale',
      },
      {
        name: 'limit',
        type: 'number',
        required: false,
        description: 'Maximum transactions to return (1–1000, default 500).',
        example: '500',
      },
    ],
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Matching transactions ordered newest first.',
        fields: [
          { name: 'transactions', type: 'Transaction[]', required: true, description: 'Matched transactions.' },
          { name: 'windowDays', type: 'number', required: true, description: 'Applied rolling window in days.' },
          { name: 'totalCount', type: 'number', required: true, description: 'Number of returned transactions.' },
          { name: 'serverTime', type: 'string (ISO 8601)', required: true, description: 'Current server UTC timestamp.' },
        ],
        example: {
          transactions: [],
          windowDays: 30,
          totalCount: 0,
          serverTime: '2026-11-28T10:00:00.000Z',
        },
      },
      ERR_400('Invalid query parameter (days, limit, or type).'),
      ERR_401,
    ],
  },

  'POST /transactions': {
    summary: 'Create POS sale, quotation, or held order',
    description:
      'Idempotently creates a transaction using clientMutationId. For sales, atomically deducts bound inventory consumables, creates Print Jobs when required, updates customer totals/points, and updates the active cashier shift.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'clientMutationId', type: 'string', required: true, description: 'Unique idempotency key generated by client.' },
        { name: 'type', type: "'sale' | 'quotation' | 'held'", required: true, description: 'Transaction workflow type.' },
        { name: 'paymentStatus', type: "'paid' | 'partial' | 'unpaid'", required: true, description: 'Payment status.' },
        { name: 'items', type: 'CartItem[]', required: true, description: 'Non-empty array of configured cart line items.' },
        { name: 'totalAmount', type: 'number', required: true, description: 'Final calculated transaction total.' },
        { name: 'payments', type: 'PaymentSplit[]', required: false, description: 'Split/single tender entries.' },
        { name: 'shiftId', type: 'string', required: false, description: 'Open cashier shift ID.' },
        { name: 'customerId', type: 'string', required: false, description: 'Linked customer ID.' },
        { name: 'customerReference', type: 'TransactionCustomerReference', required: false, description: 'Structured customer reference (auto-resolved from customerId or walk-in fallback).' },
        { name: 'loyaltyPointsRedeemed', type: 'number', required: false, description: 'Integer loyalty points redeemed to discount the sale total (1 pt = 1.00 currency unit).' },
        { name: 'taxRegionId', type: 'string', required: false, description: 'Selected regional tax jurisdiction ID applied at checkout.' },
        { name: 'taxAmount', type: 'number', required: false, description: 'Computed order tax amount.' },
        { name: 'taxBreakdown', type: 'TaxBreakdownLine[]', required: false, description: 'Per-rate or per-category tax summary lines printed on receipt.' },
      ],
      example: {
        clientMutationId: 'mut_txn_176430001',
        type: 'sale',
        paymentStatus: 'paid',
        customerId: 'cust_01',
        customerName: 'Walk-in Customer',
        customerReference: {
          customerId: 'cust_01',
          name: 'Emma Carter',
          phone: '+63 917 224 8910',
          email: 'emma@studio.local',
          group: 'vip',
          referenceCode: 'cust_01',
        },
        loyaltyPointsRedeemed: 50,
        shiftId: 'shf_01',
        subtotal: 300,
        itemDiscountsTotal: 0,
        orderDiscountType: 'none',
        orderDiscountValue: 0,
        orderDiscountAmount: 0,
        taxAmount: 0,
        totalAmount: 250,
        amountPaid: 300,
        changeAmount: 50,
        balanceDue: 0,
        payments: [{ methodId: 'cash', methodName: 'Cash', methodType: 'cash', amount: 300 }],
        items: [
          {
            id: 'line_1',
            serviceId: 'srv_01',
            serviceName: 'A4 Color Print',
            effectiveQuantity: 25,
            lineTotal: 300,
            requiresProductionJob: false,
            consumables: [{ inventoryItemId: 'inv-a4', quantityPerUnit: 1 }],
          },
        ],
      },
    },
    responses: [
      {
        status: 201,
        label: 'Created',
        description: 'New transaction persisted (returns 200 with duplicate: true if clientMutationId was already applied).',
        example: {
          transaction: {
            id: 'txn_01',
            receiptNumber: 'OR-261128-4821',
            paymentStatus: 'paid',
            totalAmount: 250,
            loyaltyPointsEarned: 25,
            loyaltyPointsRedeemed: 50,
            loyaltyDiscountAmount: 50,
            customerReference: {
              customerId: 'cust_01',
              name: 'Emma Carter',
              phone: '+63 917 224 8910',
              email: 'emma@studio.local',
              group: 'vip',
              referenceCode: 'cust_01',
            },
          },
          duplicate: false,
        },
      },
      ERR_400('Transaction items and clientMutationId are required.'),
      ERR_401,
    ],
  },

  'DELETE /transactions/:id/held': {
    summary: 'Discard held order',
    description: 'Deletes a held order once recalled or cancelled.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Held transaction ID.', example: 'txn_held_1' }],
    responses: [
      { status: 200, label: 'OK', description: 'Held order removed.', example: { ok: true } },
      ERR_401,
    ],
  },

  'POST /transactions/:id/void': {
    summary: 'Void transaction & restore stock',
    description: 'Marks a transaction voided, reverses cashier shift cash/electronic sales, reverses customer balances/points, and restores deducted inventory consumables.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Transaction ID.', example: 'txn_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [{ name: 'reason', type: 'string', required: true, description: 'Mandatory audit reason for voiding.' }],
      example: { reason: 'Customer cancelled before printing started' },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated voided Transaction.', example: { id: 'txn_01', paymentStatus: 'voided', voidReason: 'Customer cancelled before printing started' } },
      ERR_400('A void reason is required.'),
      ERR_401,
      ERR_403,
      ERR_404('Transaction'),
      ERR_409('Transaction is already voided or refunded.'),
    ],
  },

  'POST /transactions/:id/refund': {
    summary: 'Refund completed sale',
    description: 'Marks a completed sale as refunded, updates shift refunds total & expected drawer cash, and updates linked customer & print job statuses.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Sale transaction ID.', example: 'txn_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [{ name: 'reason', type: 'string', required: true, description: 'Mandatory refund explanation.' }],
      example: { reason: 'Misaligned print cut on tarpaulin' },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated refunded Transaction.', example: { id: 'txn_01', paymentStatus: 'refunded', refundReason: 'Misaligned print cut on tarpaulin' } },
      ERR_400('A refund reason is required.'),
      ERR_401,
      ERR_403,
      ERR_404('Transaction'),
      ERR_409('Transaction is already refunded or voided.'),
    ],
  },

  'POST /print-jobs': {
    summary: 'Create print job order',
    description: 'Logs a production job ticket manually with specifications, deposit tracking, and deadline.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'title', type: 'string', required: true, description: 'Job title.' },
        { name: 'customerName', type: 'string', required: true, description: 'Client name.' },
        { name: 'totalAmount', type: 'number', required: false, description: 'Total quoted price.' },
        { name: 'depositAmount', type: 'number', required: false, description: 'Initial deposit collected.' },
        { name: 'specifications', type: 'string', required: false, description: 'Print dimensions, stock, and finishing specs.' },
        { name: 'deadline', type: 'string (ISO 8601)', required: false, description: 'Target pickup timestamp.' },
      ],
      example: {
        title: '4x8ft Storefront Tarpaulin',
        customerName: 'Apex Cafe',
        customerPhone: '+63 917 000 1122',
        specifications: '4ft x 8ft · 13oz Matte · With Eyelets',
        totalAmount: 1200,
        depositAmount: 600,
      },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Created PrintJob record.', example: { id: 'job_01', jobOrderNumber: 'JO-261128-304', productionStatus: 'pending', paymentStatus: 'partial', remainingBalance: 600 } },
      ERR_400('Job title and customer name are required.'),
      ERR_401,
    ],
  },

  'PATCH /print-jobs/:id': {
    summary: 'Update print job status or deposit',
    description: 'Advances production workflow status, assigns an operator, updates instructions, or records additional deposit payments.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Print job ID.', example: 'job_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'productionStatus', type: 'string', required: false, description: 'pending | designing | printing | finishing | ready_for_pickup | completed.' },
        { name: 'paymentStatus', type: 'string', required: false, description: 'paid | partial | unpaid.' },
        { name: 'assignedOperator', type: 'string', required: false, description: 'Assigned technician name.' },
        { name: 'depositAmount', type: 'number', required: false, description: 'Updated total deposit paid.' },
        { name: 'note', type: 'string', required: false, description: 'Status history note.' },
      ],
      example: { productionStatus: 'printing', assignedOperator: 'Leo Reyes', note: 'Sent RIP file to Roland plotter' },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated PrintJob record.', example: { id: 'job_01', productionStatus: 'printing', assignedOperator: 'Leo Reyes' } },
      ERR_401,
      ERR_404('Print job'),
    ],
  },

  'POST /customers': {
    summary: 'Create customer account',
    description: 'Registers a client profile with optional customer tier discount percentage.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'name', type: 'string', required: true, description: 'Customer or company name.' },
        { name: 'phone', type: 'string', required: false, description: 'Phone number.' },
        { name: 'email', type: 'string', required: false, description: 'Email address.' },
        { name: 'group', type: "'regular' | 'student' | 'corporate' | 'vip'", required: false, description: 'Pricing group (default regular).' },
        { name: 'discountPercent', type: 'number', required: false, description: 'Auto-applied POS discount (0–100).' },
      ],
      example: { name: 'Apex Cafe', phone: '+63 917 000 1122', group: 'corporate', discountPercent: 10 },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Created Customer record.', example: { id: 'cust_01', name: 'Apex Cafe', group: 'corporate', discountPercent: 10, outstandingBalance: 0 } },
      ERR_400('Customer name is required.'),
      ERR_401,
    ],
  },

  'POST /customers/:id/pay-balance': {
    summary: 'Collect customer unpaid balance',
    description: 'Applies a payment toward a customer’s outstanding receivables and records an audit entry.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Customer ID.', example: 'cust_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [{ name: 'amount', type: 'number', required: true, description: 'Payment amount (> 0).' }],
      example: { amount: 600 },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated balance.', example: { id: 'cust_01', outstandingBalance: 0 } },
      ERR_400('Payment amount must be greater than zero.'),
      ERR_401,
      ERR_404('Customer'),
    ],
  },

  'POST /expenses': {
    summary: 'Record shop expense',
    description: 'Logs an operating expense (utilities, rent, ink/paper purchase, maintenance, payroll).',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'description', type: 'string', required: true, description: 'Expense description.' },
        { name: 'amount', type: 'number', required: true, description: 'Expense amount (> 0).' },
        { name: 'category', type: 'string', required: false, description: 'Expense category (default "other").' },
        { name: 'vendor', type: 'string', required: false, description: 'Payee or vendor.' },
        { name: 'expenseDate', type: 'string (YYYY-MM-DD)', required: false, description: 'Expense date.' },
      ],
      example: { category: 'utilities', description: 'Monthly fiber internet', amount: 1899, vendor: 'PLDT', expenseDate: '2026-11-28' },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Saved ExpenseRecord.', example: { id: 'exp_01', description: 'Monthly fiber internet', amount: 1899 } },
      ERR_400('Expense description and positive amount are required.'),
      ERR_401,
    ],
  },

  'DELETE /expenses/:id': {
    summary: 'Delete shop expense',
    description: 'Removes an expense record by ID.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Expense ID.', example: 'exp_01' }],
    responses: [
      { status: 200, label: 'OK', description: 'Expense deleted.', example: { ok: true } },
      ERR_401,
      ERR_403,
    ],
  },

  'POST /shifts/start': {
    summary: 'Open cashier shift',
    description: 'Starts a new open cashier shift with an opening cash drawer float.',
    requestBody: {
      contentType: 'application/json',
      fields: [{ name: 'openingCash', type: 'number', required: false, description: 'Starting drawer float (default 0).' }],
      example: { openingCash: 2500 },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Open CashierShift record.', example: { id: 'shf_01', status: 'open', openingCash: 2500, expectedCash: 2500 } },
      ERR_401,
      ERR_409('You already have an open cashier shift.'),
    ],
  },

  'POST /shifts/:id/movement': {
    summary: 'Log cash-in or cash-out movement',
    description: 'Records mid-shift cash drawer additions or petty cash payouts.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Open shift ID.', example: 'shf_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'type', type: "'cash_in' | 'cash_out'", required: true, description: 'Cash movement direction.' },
        { name: 'amount', type: 'number', required: true, description: 'Amount (> 0).' },
        { name: 'reason', type: 'string', required: true, description: 'Explanation for drawer movement.' },
      ],
      example: { type: 'cash_out', amount: 150, reason: 'GrabExpress rush delivery fee' },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated shift cash movements & expected cash.', example: { id: 'shf_01', cashMovements: [], expectedCash: 2350 } },
      ERR_400('Movement type must be cash_in or cash_out.'),
      ERR_401,
      ERR_404('Open shift'),
    ],
  },

  'POST /shifts/:id/close': {
    summary: 'Close & reconcile cashier shift',
    description: 'Closes an open shift, compares physical counted cash against expected cash, and records discrepancy.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Open shift ID.', example: 'shf_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'actualCash', type: 'number', required: true, description: 'Counted physical cash in drawer.' },
        { name: 'reconciliationNote', type: 'string', required: false, description: 'Optional variance explanation.' },
      ],
      example: { actualCash: 4850, reconciliationNote: 'Balanced on count' },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Closed shift summary.', example: { id: 'shf_01', status: 'closed', actualCash: 4850, discrepancy: 0, endedAt: '2026-11-28T18:00:00.000Z' } },
      ERR_400('Actual cash count is required.'),
      ERR_401,
      ERR_404('Open shift'),
    ],
  },

  // ---------------- INVENTORY & STOCK ----------------
  'GET /inventory': {
    summary: 'List inventory items & stock movements',
    description: 'Returns all inventory items, supply categories, and the latest 200 stock movement ledger rows.',
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Inventory snapshot.',
        example: { items: [], stockMovements: [], supplyCategories: [], serverTime: '2026-11-28T10:00:00.000Z' },
      },
      ERR_401,
    ],
  },

  'POST /inventory': {
    summary: 'Create inventory item',
    description: 'Adds a consumable or finished retail item with automatic unique SKU generation if omitted and optional opening stock movement.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'name', type: 'string', required: true, description: 'Item name.' },
        { name: 'unit', type: 'string', required: true, description: 'Stock unit (ream, sheet, roll, pc, bottle).' },
        { name: 'sku', type: 'string', required: false, description: 'Custom SKU (auto-generated if omitted).' },
        { name: 'barcode', type: 'string', required: false, description: 'Scannable EAN/UPC/Code128 value.' },
        { name: 'itemType', type: "'consumable' | 'finished_product'", required: false, description: 'Classification.' },
        { name: 'quantityOnHand', type: 'number', required: false, description: 'Opening quantity (default 0).' },
        { name: 'reorderLevel', type: 'number', required: false, description: 'Low-stock warning threshold.' },
        { name: 'minimumThreshold', type: 'number', required: false, description: 'Critical alert threshold.' },
        { name: 'unitCost', type: 'number', required: false, description: 'Purchase cost per unit.' },
        { name: 'supplier', type: 'string', required: false, description: 'Primary supplier name.' },
      ],
      example: {
        name: 'A4 Bond Paper 80gsm (500 sheets)',
        unit: 'ream',
        category: 'Paper & Media',
        itemType: 'consumable',
        quantityOnHand: 40,
        reorderLevel: 10,
        minimumThreshold: 4,
        unitCost: 195,
        supplier: 'PaperOne Distributors',
      },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Created InventoryItem.', example: { id: 'inv_01', sku: 'PAP-PAP-001', name: 'A4 Bond Paper 80gsm (500 sheets)', quantityOnHand: 40 } },
      ERR_400('Validation error or duplicate SKU.'),
      ERR_401,
      ERR_403,
    ],
  },

  'PATCH /inventory/bulk': {
    summary: 'Bulk-update inventory category or supplier',
    description: 'Applies a supply category or supplier metadata update across up to 500 inventory items atomically.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'ids', type: 'string[]', required: true, description: 'Target inventory item IDs (1–500).' },
        { name: 'categoryId', type: 'string', required: false, description: 'Target supply category ID.' },
        { name: 'category', type: 'string', required: false, description: 'Target category label.' },
        { name: 'supplier', type: 'string', required: false, description: 'Supplier name to assign.' },
        { name: 'leadTimeDays', type: 'number', required: false, description: 'Supplier delivery lead time in days.' },
      ],
      example: { ids: ['inv_01', 'inv_02'], supplier: 'PaperOne Distributors', leadTimeDays: 3 },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated items & count.', example: { items: [], updatedCount: 2 } },
      ERR_400('Select at least one inventory item to update.'),
      ERR_401,
      ERR_403,
      ERR_404('No matching inventory items'),
    ],
  },

  'POST /inventory/supplier-import': {
    summary: 'Import mapped supplier CSV fields',
    description: 'Applies supplier, contact, vendor SKU, lead time, and unit cost mappings from a parsed CSV batch onto matching inventory items.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'sourceFilename', type: 'string', required: false, description: 'Original CSV filename for audit logging.' },
        { name: 'mappings', type: 'Array<{ inventoryItemId, supplier?, supplierContact?, supplierSku?, leadTimeDays?, unitCost? }>', required: true, description: 'Up to 500 item mappings.' },
      ],
      example: {
        sourceFilename: 'paperone-rates-2026.csv',
        mappings: [{ inventoryItemId: 'inv_01', supplier: 'PaperOne Distributors', unitCost: 190, leadTimeDays: 2 }],
      },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated inventory items.', example: { items: [], updatedCount: 1 } },
      ERR_400('Provide at least one supplier mapping to apply.'),
      ERR_401,
      ERR_403,
      ERR_404('No matching inventory items'),
    ],
  },

  'PATCH /inventory/:id': {
    summary: 'Update inventory item metadata',
    description: 'Updates item name, SKU, barcode, unit, reorder thresholds, unit cost, or supplier metadata.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Inventory item ID.', example: 'inv_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'name', type: 'string', required: false, description: 'Item name.' },
        { name: 'sku', type: 'string', required: false, description: 'Unique SKU.' },
        { name: 'barcode', type: 'string', required: false, description: 'Barcode value.' },
        { name: 'reorderLevel', type: 'number', required: false, description: 'Low-stock warning threshold.' },
        { name: 'minimumThreshold', type: 'number', required: false, description: 'Critical alert threshold.' },
        { name: 'unitCost', type: 'number', required: false, description: 'Unit cost.' },
      ],
      example: { reorderLevel: 15, minimumThreshold: 5, unitCost: 198 },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated InventoryItem.', example: { id: 'inv_01', reorderLevel: 15, minimumThreshold: 5 } },
      ERR_400('Validation error.'),
      ERR_401,
      ERR_403,
      ERR_404('Inventory item'),
    ],
  },

  'DELETE /inventory/:id': {
    summary: 'Delete inventory item',
    description: 'Deletes an inventory item and its stock movements inside a database transaction.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Inventory item ID.', example: 'inv_01' }],
    responses: [
      { status: 200, label: 'OK', description: 'Deleted confirmation.', example: { ok: true, id: 'inv_01' } },
      ERR_401,
      ERR_403,
      ERR_404('Inventory item'),
    ],
  },

  'POST /inventory/:id/adjust': {
    summary: 'Adjust stock quantity & record movement',
    description:
      'Applies a stock movement (purchase, adjustment, waste, return, audit_count, etc.) and appends an immutable row to stock_movements.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Inventory item ID.', example: 'inv_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'movementType', type: 'StockMovementType', required: false, description: 'purchase | adjustment | waste | return | sale_deduction | initial_stock.' },
        { name: 'quantityDelta', type: 'number', required: true, description: 'Quantity change amount.' },
        { name: 'unitCost', type: 'number', required: false, description: 'Optional updated unit cost on purchase.' },
        { name: 'reference', type: 'string', required: false, description: 'Invoice, PO, or count sheet reference.' },
        { name: 'note', type: 'string', required: false, description: 'Audit note.' },
      ],
      example: { movementType: 'purchase', quantityDelta: 25, unitCost: 192, reference: 'DR-8821', note: 'Weekly paper delivery' },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated stock level, item, and movement record.', example: { id: 'inv_01', quantityOnHand: 65, item: {}, movement: {} } },
      ERR_400('Invalid movement input.'),
      ERR_401,
      ERR_404('Inventory item'),
    ],
  },

  // ---------------- SUPPLIERS & DOCUMENTS ----------------
  'GET /suppliers': {
    summary: 'List supplier profiles',
    description: 'Returns all vendor profiles ordered alphabetically.',
    responses: [
      { status: 200, label: 'OK', description: 'Suppliers list.', example: { suppliers: [], serverTime: '2026-11-28T10:00:00.000Z' } },
      ERR_401,
    ],
  },

  'POST /suppliers': {
    summary: 'Create supplier profile',
    description: 'Registers a supplier and optionally syncs contact details and lead time onto linked inventory items.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'name', type: 'string', required: true, description: 'Unique supplier company name.' },
        { name: 'contactPerson', type: 'string', required: false, description: 'Primary account manager.' },
        { name: 'phone', type: 'string', required: false, description: 'Phone number.' },
        { name: 'email', type: 'string', required: false, description: 'Email address.' },
        { name: 'defaultLeadTimeDays', type: 'number', required: false, description: 'Standard delivery lead time (0–365).' },
        { name: 'paymentTerms', type: 'string', required: false, description: 'e.g. Net 30, COD.' },
        { name: 'syncToLinkedItems', type: 'boolean', required: false, description: 'Propagate contact & lead time to matching inventory items.' },
      ],
      example: { name: 'PaperOne Distributors', contactPerson: 'Ana Lim', phone: '+63 918 555 9012', defaultLeadTimeDays: 3, paymentTerms: 'Net 15', syncToLinkedItems: true },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Created supplier and sync count.', example: { supplier: { id: 'sup_01', name: 'PaperOne Distributors' }, syncedItemsCount: 4 } },
      ERR_400('Supplier name is required.'),
      ERR_401,
      ERR_403,
      ERR_409('A supplier with this name already exists.'),
    ],
  },

  'PATCH /suppliers/:id': {
    summary: 'Update supplier profile',
    description: 'Updates supplier contact info, terms, or lead time and cascades renames to linked inventory items & documents.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Supplier ID.', example: 'sup_01' }],
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'name', type: 'string', required: false, description: 'Updated vendor name.' },
        { name: 'defaultLeadTimeDays', type: 'number', required: false, description: 'Updated lead time.' },
        { name: 'syncToLinkedItems', type: 'boolean', required: false, description: 'Update linked inventory lead time/contact.' },
      ],
      example: { defaultLeadTimeDays: 2, syncToLinkedItems: true },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Updated supplier and synced item count.', example: { supplier: { id: 'sup_01', defaultLeadTimeDays: 2 }, syncedItemsCount: 4 } },
      ERR_400('Supplier name cannot be empty.'),
      ERR_401,
      ERR_403,
      ERR_404('Supplier'),
      ERR_409('Duplicate supplier name.'),
    ],
  },

  'DELETE /suppliers/:id': {
    summary: 'Delete supplier profile',
    description: 'Removes a supplier profile by ID.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Supplier ID.', example: 'sup_01' }],
    responses: [
      { status: 200, label: 'OK', description: 'Deleted confirmation.', example: { ok: true, id: 'sup_01' } },
      ERR_401,
      ERR_403,
      ERR_404('Supplier'),
    ],
  },

  'GET /suppliers/documents': {
    summary: 'List supplier contracts & documents',
    description: 'Returns metadata for uploaded rate sheets, invoices, and supplier agreements.',
    responses: [
      { status: 200, label: 'OK', description: 'Supplier document metadata array.', example: { documents: [] } },
      ERR_401,
    ],
  },

  'POST /suppliers/documents': {
    summary: 'Upload supplier document',
    description: 'Uploads a base64-encoded PDF, image, CSV, TXT, DOCX, or XLSX file (up to 3 MB) linked to a supplier.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'supplierName', type: 'string', required: true, description: 'Supplier name.' },
        { name: 'title', type: 'string', required: true, description: 'Document title.' },
        { name: 'docType', type: "'contract' | 'rate_sheet' | 'invoice' | 'certificate' | 'other'", required: false, description: 'Document category.' },
        { name: 'fileName', type: 'string', required: true, description: 'Original file name.' },
        { name: 'mimeType', type: 'string', required: true, description: 'Validated MIME type (e.g. application/pdf).' },
        { name: 'dataBase64', type: 'string', required: true, description: 'Base64 file payload (or data URL).' },
      ],
      example: {
        supplierName: 'PaperOne Distributors',
        title: 'Q4 2026 Price Agreement',
        docType: 'rate_sheet',
        fileName: 'q4-rates.pdf',
        mimeType: 'application/pdf',
        dataBase64: 'JVBERi0xLjQK...',
      },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Saved SupplierDocument metadata.', example: { document: { id: 'sdoc_01', title: 'Q4 2026 Price Agreement' } } },
      ERR_400('Invalid file format or missing metadata.'),
      ERR_401,
      ERR_403,
    ],
  },

  'GET /supplier-documents/:id/file': {
    summary: 'Download or preview supplier document file',
    description: 'Streams the stored document binary with Content-Disposition inline or attachment.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Supplier document ID.', example: 'sdoc_01' }],
    queryParams: [{ name: 'download', type: 'string', required: false, description: 'Pass "1" to force attachment download.', example: '1' }],
    responses: [
      { status: 200, label: 'OK (Binary)', description: 'Raw file stream with document MIME Content-Type.', example: '<binary file stream>' },
      ERR_401,
      ERR_404('Document'),
    ],
  },

  'DELETE /suppliers/documents/:id': {
    summary: 'Delete supplier document',
    description: 'Removes the document file from disk and deletes its database metadata.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Supplier document ID.', example: 'sdoc_01' }],
    responses: [
      { status: 200, label: 'OK', description: 'Document removed.', example: { ok: true, id: 'sdoc_01' } },
      ERR_401,
      ERR_403,
      ERR_404('Supplier document'),
    ],
  },

  'POST /suppliers/record-order': {
    summary: 'Record supplier purchase order',
    description: 'Logs a multi-line purchase order and atomically applies purchase stock increments + unit cost updates for every line.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'supplierName', type: 'string', required: true, description: 'Vendor fulfilling the order.' },
        { name: 'reference', type: 'string', required: true, description: 'Purchase order reference number.' },
        { name: 'items', type: 'Array<{ inventoryItemId, quantity, unitCost? }>', required: true, description: '1–100 line items.' },
        { name: 'expectedDeliveryAt', type: 'string (ISO 8601)', required: false, description: 'Expected delivery date.' },
      ],
      example: {
        supplierName: 'PaperOne Distributors',
        reference: 'PO-2026-104',
        expectedDeliveryAt: '2026-12-01T00:00:00.000Z',
        items: [{ inventoryItemId: 'inv_01', quantity: 50, unitCost: 190 }],
      },
    },
    responses: [
      { status: 201, label: 'Created', description: 'Recorded PO movements and updated inventory items.', example: { reference: 'PO-2026-104', supplierName: 'PaperOne Distributors', movements: [], items: [] } },
      ERR_400('Supplier name, PO reference #, and positive line quantities are required.'),
      ERR_401,
      ERR_403,
    ],
  },

  // ---------------- SYNC, DEMO, BACKUP & CRITICAL ALERTS ----------------
  'POST /sync/batch': {
    summary: 'Flush offline mutation outbox',
    description: 'Applies queued offline CREATE_TRANSACTION and ADJUST_INVENTORY mutations idempotently in batch order.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'mutations', type: 'OfflineMutation[]', required: true, description: 'Queued client mutations.' },
      ],
      example: {
        mutations: [
          {
            clientMutationId: 'mut_offline_01',
            type: 'ADJUST_INVENTORY',
            payload: { inventoryItemId: 'inv_01', movementType: 'waste', quantityDelta: 2, note: 'Damaged sheets' },
          },
        ],
      },
    },
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Per-mutation sync statuses.',
        example: { results: [{ clientMutationId: 'mut_offline_01', status: 'applied' }], syncedAt: '2026-11-28T10:00:00.000Z' },
      },
      ERR_401,
    ],
  },

  'POST /demo/seed': {
    summary: 'Load sample demonstration dataset',
    description: 'Seeds demo categories, printing services, inventory items, suppliers, customers, and sample transactions.',
    responses: [
      { status: 200, label: 'OK', description: 'Demo dataset loaded.', example: { ok: true } },
      ERR_401,
      ERR_403,
    ],
  },

  'POST /demo/clear': {
    summary: 'Clear demonstration records',
    description: 'Removes only records flagged as demo (is_demo = 1) without affecting live store records.',
    responses: [
      { status: 200, label: 'OK', description: 'Demo records cleared.', example: { ok: true } },
      ERR_401,
      ERR_403,
    ],
  },

  'GET /backup/export': {
    summary: 'Export full database backup JSON',
    description: 'Exports settings, catalog, inventory, suppliers, customers, transactions, print jobs, and expenses as a JSON backup.',
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Full store JSON backup.',
        example: {
          exportedAt: '2026-11-28T10:00:00.000Z',
          schemaVersion: '1.0.0',
          exportedBy: 'admin',
          settings: {},
          categories: [],
          services: [],
          suppliers: [],
          inventory_items: [],
          customers: [],
          transactions: [],
          print_jobs: [],
          expenses: [],
        },
      },
      ERR_401,
      ERR_403,
    ],
  },

  'GET /alerts/critical-config': {
    summary: 'Get critical stock alert schedule',
    description: 'Returns off-hours/weekend critical stock threshold monitoring rules, SMTP readiness, and active schedule window.',
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Critical alert configuration.',
        example: {
          config: { enabled: true, channel: 'email', quietHoursStart: '18:00', quietHoursEnd: '08:00' },
          smtpConfigured: false,
          scheduleStatus: { inOffHoursWindow: false, reason: 'Standard business hours' },
          serverTime: '2026-11-28T10:00:00.000Z',
        },
      },
      ERR_401,
    ],
  },

  'PUT /alerts/critical-config': {
    summary: 'Update critical stock alert schedule',
    description: 'Validates and saves off-hours/weekend critical alert notification settings.',
    requestBody: {
      contentType: 'application/json',
      fields: [
        { name: 'enabled', type: 'boolean', required: true, description: 'Enable or pause alert monitoring.' },
        { name: 'channel', type: "'in_app' | 'email' | 'both'", required: true, description: 'Notification delivery target.' },
        { name: 'recipientEmails', type: 'string[]', required: false, description: 'Email recipients when SMTP is enabled.' },
      ],
      example: { enabled: true, channel: 'both', recipientEmails: ['manager@printshop.local'] },
    },
    responses: [
      { status: 200, label: 'OK', description: 'Saved configuration and live schedule state.', example: { config: { enabled: true }, smtpConfigured: false } },
      ERR_400('Invalid critical alert configuration.'),
      ERR_401,
      ERR_403,
    ],
  },

  'GET /alerts/critical-events': {
    summary: 'List critical stock alert events',
    description: 'Lists recent critical minimum-threshold breach events and active unacknowledged count.',
    queryParams: [{ name: 'limit', type: 'number', required: false, description: 'Maximum events returned (default 100).', example: '50' }],
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Events array and summary flags.',
        example: { events: [], activeCount: 0, scheduleStatus: {}, smtpConfigured: false, serverTime: '2026-11-28T10:00:00.000Z' },
      },
      ERR_401,
    ],
  },

  'GET /alerts/reorder-monitor': {
    summary: 'Evaluate live supply reorder threshold alerts',
    description:
      'Runs the background inventory reorder threshold evaluator against current inventory items and returns triggered critical printing supply alerts.',
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Current supply reorder monitor evaluation snapshot.',
        example: {
          checkedAt: '2026-12-01T08:00:00.000Z',
          monitoredSupplyCount: 12,
          criticalCount: 1,
          warningCount: 2,
          alertSignature: 'inv-1:critical:2',
          triggeredAlerts: [],
        },
      },
      ERR_401,
    ],
  },

  'POST /alerts/critical-events/test': {
    summary: 'Trigger test critical stock alert check',
    description: 'Evaluates current inventory items against minimum thresholds immediately (simulating off-hours by default).',
    requestBody: {
      contentType: 'application/json',
      fields: [{ name: 'simulateOffHours', type: 'boolean', required: false, description: 'Force evaluation outside business hours (default true).' }],
      example: { simulateOffHours: true },
    },
    responses: [
      {
        status: 200,
        label: 'OK',
        description: 'Triggered events and evaluation summary.',
        example: { triggeredEvents: [], skippedReason: null, events: [], smtpConfigured: false },
      },
      ERR_401,
      ERR_403,
    ],
  },

  'POST /alerts/critical-events/acknowledge-all': {
    summary: 'Acknowledge all critical stock alerts',
    description: 'Marks every active critical stock breach alert as acknowledged by the current user.',
    responses: [
      { status: 200, label: 'OK', description: 'Acknowledged count and updated events.', example: { ok: true, acknowledgedCount: 2, events: [] } },
      ERR_401,
    ],
  },

  'POST /alerts/critical-events/:id/acknowledge': {
    summary: 'Acknowledge single critical stock alert',
    description: 'Marks one critical stock breach alert as acknowledged.',
    pathParams: [{ name: 'id', type: 'string', required: true, description: 'Alert event ID.', example: 'alrt_01' }],
    responses: [
      { status: 200, label: 'OK', description: 'Updated alert event.', example: { event: { id: 'alrt_01', systemAlertStatus: 'acknowledged' } } },
      ERR_401,
      ERR_404('Critical alert event'),
    ],
  },
};
