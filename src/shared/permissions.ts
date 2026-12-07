import type { AppSettings, ModuleId, UserAccount, UserRole } from './types.ts';

export type PermissionKey =
  | 'pos_checkout'
  | 'apply_discounts'
  | 'allow_refunds'
  | 'allow_voids'
  | 'view_analytics'
  | 'modify_inventory'
  | 'manage_services'
  | 'manage_customers'
  | 'manage_jobs'
  | 'manage_shifts'
  | 'manage_expenses'
  | 'manage_settings'
  | 'manage_users';

export type RolePermissionsMap = Record<UserRole, Record<PermissionKey, boolean>>;
export type UserCustomPermissions = Partial<Record<PermissionKey, boolean>>;

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  description: string;
  group: 'POS & Checkout' | 'Analytics & Finance' | 'Inventory & Catalog' | 'Administration';
}

export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  {
    key: 'pos_checkout',
    label: 'Process POS Sales',
    description: 'Create orders, holds, quotations, and accept customer payments.',
    group: 'POS & Checkout',
  },
  {
    key: 'apply_discounts',
    label: 'Apply Discounts',
    description: 'Apply line-item and order-wide percentage or fixed discounts.',
    group: 'POS & Checkout',
  },
  {
    key: 'allow_refunds',
    label: 'Allow Refunds',
    description: 'Issue refunds on completed transactions and restore stock.',
    group: 'POS & Checkout',
  },
  {
    key: 'allow_voids',
    label: 'Allow Voids',
    description: 'Void existing sales, holds, or quotations with audit reason.',
    group: 'POS & Checkout',
  },
  {
    key: 'manage_customers',
    label: 'Manage Customers',
    description: 'Create customer profiles, loyalty cards, and collect credit balances.',
    group: 'POS & Checkout',
  },
  {
    key: 'manage_shifts',
    label: 'Manage Cash Shifts',
    description: 'Open, record cash drawer movements, and close cashier shifts.',
    group: 'POS & Checkout',
  },
  {
    key: 'view_analytics',
    label: 'View Analytics & Reports',
    description: 'Access the Dashboard KPIs, revenue charts, and financial reports.',
    group: 'Analytics & Finance',
  },
  {
    key: 'manage_expenses',
    label: 'Manage Expenses',
    description: 'Record and delete shop operating expense entries.',
    group: 'Analytics & Finance',
  },
  {
    key: 'modify_inventory',
    label: 'Modify Inventory & Suppliers',
    description: 'Add, edit, adjust stock quantities, import CSVs, and manage suppliers.',
    group: 'Inventory & Catalog',
  },
  {
    key: 'manage_services',
    label: 'Manage Services & Pricing',
    description: 'Create, edit, duplicate, or delete print services and categories.',
    group: 'Inventory & Catalog',
  },
  {
    key: 'manage_jobs',
    label: 'Manage Print Jobs',
    description: 'View and advance print production queue statuses.',
    group: 'Inventory & Catalog',
  },
  {
    key: 'manage_settings',
    label: 'Configure Shop & Tax Settings',
    description: 'Edit branding, regional/category tax rates, receipt layout, and demo mode.',
    group: 'Administration',
  },
  {
    key: 'manage_users',
    label: 'Manage Staff, PINs & Permissions',
    description: 'Create staff accounts, set login PINs, edit role permissions, and export backups.',
    group: 'Administration',
  },
];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_DEFINITIONS.map((p) => p.key);

export const DEFAULT_ROLE_PERMISSIONS: RolePermissionsMap = {
  admin: {
    pos_checkout: true,
    apply_discounts: true,
    allow_refunds: true,
    allow_voids: true,
    view_analytics: true,
    modify_inventory: true,
    manage_services: true,
    manage_customers: true,
    manage_jobs: true,
    manage_shifts: true,
    manage_expenses: true,
    manage_settings: true,
    manage_users: true,
  },
  manager: {
    pos_checkout: true,
    apply_discounts: true,
    allow_refunds: true,
    allow_voids: true,
    view_analytics: true,
    modify_inventory: true,
    manage_services: true,
    manage_customers: true,
    manage_jobs: true,
    manage_shifts: true,
    manage_expenses: true,
    manage_settings: true,
    manage_users: false,
  },
  cashier: {
    pos_checkout: true,
    apply_discounts: true,
    allow_refunds: false,
    allow_voids: false,
    view_analytics: false,
    modify_inventory: false,
    manage_services: false,
    manage_customers: true,
    manage_jobs: true,
    manage_shifts: true,
    manage_expenses: false,
    manage_settings: false,
    manage_users: false,
  },
  operator: {
    pos_checkout: true,
    apply_discounts: false,
    allow_refunds: false,
    allow_voids: false,
    view_analytics: false,
    modify_inventory: false,
    manage_services: false,
    manage_customers: false,
    manage_jobs: true,
    manage_shifts: false,
    manage_expenses: false,
    manage_settings: false,
    manage_users: false,
  },
};

export function getDefaultRolePermissions(): RolePermissionsMap {
  return {
    admin: { ...DEFAULT_ROLE_PERMISSIONS.admin },
    manager: { ...DEFAULT_ROLE_PERMISSIONS.manager },
    cashier: { ...DEFAULT_ROLE_PERMISSIONS.cashier },
    operator: { ...DEFAULT_ROLE_PERMISSIONS.operator },
  };
}

export function mergeRolePermissions(raw?: Partial<Record<UserRole, Partial<Record<PermissionKey, boolean>>>> | null): RolePermissionsMap {
  const base = getDefaultRolePermissions();
  if (!raw || typeof raw !== 'object') {
    return base;
  }

  for (const role of ['admin', 'manager', 'cashier', 'operator'] as UserRole[]) {
    const incoming = raw[role];
    if (!incoming || typeof incoming !== 'object') continue;
    for (const key of ALL_PERMISSION_KEYS) {
      if (typeof incoming[key] === 'boolean') {
        base[role][key] = incoming[key] as boolean;
      }
    }
  }

  // Owner / admin always retains full access to prevent lockout
  for (const key of ALL_PERMISSION_KEYS) {
    base.admin[key] = true;
  }

  return base;
}

export function sanitizeCustomPermissions(raw: unknown): UserCustomPermissions {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: UserCustomPermissions = {};
  for (const key of ALL_PERMISSION_KEYS) {
    const val = (raw as Record<string, unknown>)[key];
    if (typeof val === 'boolean') {
      result[key] = val;
    }
  }
  return result;
}

export function getEffectiveUserPermissions(
  user: Pick<UserAccount, 'role' | 'customPermissions'> | null | undefined,
  rolePermissions?: RolePermissionsMap | null,
): Record<PermissionKey, boolean> {
  const matrix = mergeRolePermissions(rolePermissions);
  if (!user) {
    return { ...matrix.operator, pos_checkout: false, manage_jobs: false };
  }
  if (user.role === 'admin') {
    return { ...matrix.admin };
  }
  const roleDefaults = matrix[user.role] || matrix.cashier;
  const overrides = sanitizeCustomPermissions(user.customPermissions);
  return {
    ...roleDefaults,
    ...overrides,
  };
}

export function hasPermission(
  user: Pick<UserAccount, 'role' | 'customPermissions'> | null | undefined,
  settingsOrPerms: Pick<AppSettings, 'rolePermissions'> | RolePermissionsMap | null | undefined,
  permission: PermissionKey,
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const rolePerms =
    settingsOrPerms && 'rolePermissions' in settingsOrPerms
      ? settingsOrPerms.rolePermissions
      : (settingsOrPerms as RolePermissionsMap | null | undefined);
  const effective = getEffectiveUserPermissions(user, rolePerms);
  return Boolean(effective[permission]);
}

export function canAccessModule(
  user: Pick<UserAccount, 'role' | 'customPermissions'> | null | undefined,
  settings: Pick<AppSettings, 'rolePermissions' | 'hiddenModules'> | null | undefined,
  moduleId: ModuleId,
): boolean {
  if (!user) return false;
  if (settings?.hiddenModules?.includes(moduleId) && user.role !== 'admin') {
    return false;
  }
  switch (moduleId) {
    case 'dashboard':
    case 'finance':
      return hasPermission(user, settings, 'view_analytics');
    case 'pos':
      return hasPermission(user, settings, 'pos_checkout');
    case 'jobs':
      return hasPermission(user, settings, 'manage_jobs');
    case 'services':
      return hasPermission(user, settings, 'manage_services') || hasPermission(user, settings, 'pos_checkout');
    case 'inventory':
      return hasPermission(user, settings, 'modify_inventory') || hasPermission(user, settings, 'pos_checkout');
    case 'suppliers':
      return hasPermission(user, settings, 'modify_inventory');
    case 'customers':
      return hasPermission(user, settings, 'manage_customers') || hasPermission(user, settings, 'pos_checkout');
    case 'shifts':
      return hasPermission(user, settings, 'manage_shifts');
    case 'settings':
      return (
        hasPermission(user, settings, 'manage_settings') ||
        hasPermission(user, settings, 'manage_users')
      );
    case 'devices':
    case 'sync-manager':
      return true;
    case 'api-docs':
      return (
        hasPermission(user, settings, 'manage_settings') ||
        hasPermission(user, settings, 'manage_users')
      );
    default:
      return true;
  }
}
