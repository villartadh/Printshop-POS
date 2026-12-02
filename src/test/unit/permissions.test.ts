import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROLE_PERMISSIONS,
  canAccessModule,
  getEffectiveUserPermissions,
  hasPermission,
  mergeRolePermissions,
} from '../../shared/permissions.ts';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';

describe('RBAC permissions engine', () => {
  it('always guarantees admin retains all permissions even if input tries to revoke them', () => {
    const merged = mergeRolePermissions({
      admin: {
        allow_refunds: false,
        manage_users: false,
        view_analytics: false,
      },
      cashier: {
        allow_refunds: true,
        modify_inventory: true,
      },
    });

    expect(merged.admin.allow_refunds).toBe(true);
    expect(merged.admin.manage_users).toBe(true);
    expect(merged.admin.view_analytics).toBe(true);
    expect(merged.cashier.allow_refunds).toBe(true);
    expect(merged.cashier.modify_inventory).toBe(true);
    expect(merged.cashier.allow_voids).toBe(DEFAULT_ROLE_PERMISSIONS.cashier.allow_voids);
  });

  it('merges role matrix with per-user custom permission overrides', () => {
    const cashier = {
      role: 'cashier' as const,
      customPermissions: {
        allow_refunds: true,
        apply_discounts: false,
      },
    };
    const settings = {
      ...DEFAULT_SETTINGS,
      rolePermissions: mergeRolePermissions({
        cashier: {
          view_analytics: true,
        },
      }),
    };

    const effective = getEffectiveUserPermissions(cashier, settings.rolePermissions);
    expect(effective.allow_refunds).toBe(true);
    expect(effective.apply_discounts).toBe(false);
    expect(effective.view_analytics).toBe(true);
    expect(effective.manage_users).toBe(false);

    expect(hasPermission(cashier, settings, 'allow_refunds')).toBe(true);
    expect(hasPermission(cashier, settings, 'apply_discounts')).toBe(false);
    expect(hasPermission(null, settings, 'pos_checkout')).toBe(false);
  });

  it('evaluates module visibility cleanly from role and user permissions', () => {
    const cashier = { role: 'cashier' as const, customPermissions: {} };
    expect(canAccessModule(cashier, DEFAULT_SETTINGS, 'pos')).toBe(true);
    expect(canAccessModule(cashier, DEFAULT_SETTINGS, 'dashboard')).toBe(false);
    expect(canAccessModule(cashier, DEFAULT_SETTINGS, 'finance')).toBe(false);
    expect(canAccessModule(cashier, DEFAULT_SETTINGS, 'settings')).toBe(false);

    const analyticsCashier = {
      role: 'cashier' as const,
      customPermissions: { view_analytics: true },
    };
    expect(canAccessModule(analyticsCashier, DEFAULT_SETTINGS, 'dashboard')).toBe(true);
    expect(canAccessModule(analyticsCashier, DEFAULT_SETTINGS, 'finance')).toBe(true);
  });
});
