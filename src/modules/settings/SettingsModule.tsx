import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiRequest, fetchAuthorizedBlob } from '../../services/apiClient.ts';
import {
  SHOP_COLOR_TEMPLATES,
  applyColorTemplateToTokens,
  resolvePaletteForMode,
} from '../../shared/colorTemplates.ts';
import type {
  AppSettings,
  AuthorizedSessionRecord,
  CategoryTaxRule,
  ModuleId,
  TaxRegionRule,
  ThemeMode,
  UserAccount,
  UserRole,
} from '../../shared/types.ts';
import {
  PERMISSION_DEFINITIONS,
  getDefaultRolePermissions,
  mergeRolePermissions,
  type PermissionKey,
  type UserCustomPermissions,
} from '../../shared/permissions.ts';
import { sanitizeBrandingLogoDataUrl } from '../../shared/security.ts';
import { Button, Card, Input, Select, StatusIndicator } from '../../components/ui/Primitives.tsx';
import { ThemeSwitcher } from '../../components/ui/ThemeSwitcher.tsx';
import { Modal } from '../../components/ui/Overlays.tsx';

import { OfflineSyncManager } from '../sync/OfflineSyncManager.tsx';

const MODULE_LABELS: Record<ModuleId, string> = {
  dashboard: 'Dashboard',
  pos: 'POS Terminal',
  jobs: 'Print Jobs',
  services: 'Services & Pricing',
  inventory: 'Inventory',
  suppliers: 'Supplier Management',
  customers: 'Customers',
  finance: 'Expenses & Reports',
  shifts: 'Cashier Shifts',
  devices: 'Devices & Logs',
  'sync-manager': 'Offline Sync Manager',
  settings: 'Settings',
  'api-docs': 'API Docs',
};

export const SettingsModule: React.FC = () => {
  const {
    session,
    settings,
    categories,
    users,
    outbox,
    isOnline,
    isSyncing,
    lastSyncedAt,
    hasPermission,
    createStaffAccount,
    updateStaffAccount,
    changeOwnCredentials,
    resetAllCredentials,
    saveSettings,
    setThemeMode,
    setDensity,
    updateTokens,
    resetSettingsToDefaults,
    syncNow,
    seedDemo,
    clearDemo,
    refreshBootstrap,
    setActiveModule,
    notify,
  } = useApp();

  const canManageUsers = hasPermission('manage_users');
  const canConfigure = hasPermission('manage_settings') || canManageUsers;

  const [tab, setTab] = useState<
    'branding' | 'appearance' | 'pos_tax' | 'users' | 'sync_data'
  >('branding');
  const [draft, setDraft] = useState<AppSettings>(settings);
  const prevSettingsRef = useRef<AppSettings>(settings);
  const [sessionsList, setSessionsList] = useState<AuthorizedSessionRecord[]>([]);

  // New user modal
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('cashier');
  const [newPassword, setNewPassword] = useState('');
  const [newPin, setNewPin] = useState('');

  // Edit existing staff modal
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('cashier');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [editNewPin, setEditNewPin] = useState('');
  const [editClearPin, setEditClearPin] = useState(false);
  const [editCustomPerms, setEditCustomPerms] = useState<UserCustomPermissions>({});
  const [savingUserEdit, setSavingUserEdit] = useState(false);

  // Self-service credential update & admin reset state
  const [selfCurrentPassword, setSelfCurrentPassword] = useState('');
  const [selfNewUsername, setSelfNewUsername] = useState('');
  const [selfNewPassword, setSelfNewPassword] = useState('');
  const [selfNewPin, setSelfNewPin] = useState('');
  const [selfUpdating, setSelfUpdating] = useState(false);

  const [resetCredModalOpen, setResetCredModalOpen] = useState(false);
  const [resetCurrentPassword, setResetCurrentPassword] = useState('');
  const [resetConfirmPhrase, setResetConfirmPhrase] = useState('');
  const [resettingCredentials, setResettingCredentials] = useState(false);

  // Add region state
  const [newRegionName, setNewRegionName] = useState('');
  const [newRegionCode, setNewRegionCode] = useState('');
  const [newRegionTaxName, setNewRegionTaxName] = useState('VAT');
  const [newRegionRate, setNewRegionRate] = useState('12');
  const [newRegionInclusive, setNewRegionInclusive] = useState(false);

  // Progressive disclosure toggles for advanced settings
  const [showAdvancedTokens, setShowAdvancedTokens] = useState(false);
  const [colorEditorMode, setColorEditorMode] = useState<'light' | 'dark'>('light');
  const [showNavCustomizer, setShowNavCustomizer] = useState(false);
  const [showTaxRules, setShowTaxRules] = useState(false);

  const applyTemplateChoice = (templateId: string, preferredMode?: ThemeMode) => {
    const nextTokens = applyColorTemplateToTokens(draft.tokens, templateId);
    setDraft((prev) => ({
      ...prev,
      ...(preferredMode ? { themeMode: preferredMode } : {}),
      tokens: nextTokens,
    }));
    updateTokens(nextTokens);
    if (preferredMode) {
      setThemeMode(preferredMode);
    }
  };

  useEffect(() => {
    const prev = prevSettingsRef.current;
    prevSettingsRef.current = settings;
    if (prev === settings) return;

    const onlyThemeOrDensityChanged =
      prev.branding === settings.branding &&
      prev.tokens === settings.tokens &&
      prev.posLayout === settings.posLayout &&
      prev.receiptTemplate === settings.receiptTemplate &&
      prev.taxAndCurrency === settings.taxAndCurrency &&
      prev.rolePermissions === settings.rolePermissions &&
      prev.moduleOrder === settings.moduleOrder &&
      prev.hiddenModules === settings.hiddenModules &&
      prev.defaultLandingModule === settings.defaultLandingModule &&
      prev.demoModeActive === settings.demoModeActive;

    if (onlyThemeOrDensityChanged) {
      setDraft((curr) => ({
        ...curr,
        themeMode: settings.themeMode,
        density: settings.density,
      }));
      return;
    }

    setDraft(settings);
  }, [settings]);

  const loadSessions = async () => {
    try {
      const list = await apiRequest<AuthorizedSessionRecord[]>('/api/auth/sessions');
      setSessionsList(Array.isArray(list) ? list : []);
    } catch {
      // Offline fallback
    }
  };

  useEffect(() => {
    if (tab === 'users') void loadSessions();
  }, [tab]);

  const handleSave = async () => {
    if (!canConfigure) {
      notify('You do not have permission to save store settings.', 'error');
      return;
    }
    try {
      await saveSettings(draft);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    }
  };

  const openEditUserModal = (user: UserAccount) => {
    setEditingUser(user);
    setEditFullName(user.fullName);
    setEditEmail(user.email || '');
    setEditRole(user.role);
    setEditIsActive(user.isActive);
    setEditNewPassword('');
    setEditNewPin('');
    setEditClearPin(false);
    setEditCustomPerms({ ...user.customPermissions });
  };

  const rolePermissionsMatrix = mergeRolePermissions(draft.rolePermissions);

  const toggleRolePermission = (role: UserRole, key: PermissionKey) => {
    if (role === 'admin') return;
    const current = mergeRolePermissions(draft.rolePermissions);
    const updatedMatrix = {
      ...current,
      [role]: {
        ...current[role],
        [key]: !current[role][key],
      },
    };
    setDraft((prev) => ({ ...prev, rolePermissions: updatedMatrix }));
  };

  const handleAddTaxRegion = () => {
    const name = newRegionName.trim();
    if (!name) {
      notify('Region name is required.', 'error');
      return;
    }
    const rate = Math.min(100, Math.max(0, Number(newRegionRate) || 0));
    const region: TaxRegionRule = {
      id: `reg_${Date.now()}`,
      name,
      code: (newRegionCode.trim() || name.slice(0, 4)).toUpperCase(),
      taxName: newRegionTaxName.trim() || draft.taxAndCurrency.taxName || 'Tax',
      ratePercent: rate,
      taxInclusive: newRegionInclusive,
      isDefault: (draft.taxAndCurrency.regionalTaxRates || []).length === 0,
    };
    setDraft((prev) => ({
      ...prev,
      taxAndCurrency: {
        ...prev.taxAndCurrency,
        regionalTaxRates: [...(prev.taxAndCurrency.regionalTaxRates || []), region],
        activeRegionId: prev.taxAndCurrency.activeRegionId || region.id,
      },
    }));
    setNewRegionName('');
    setNewRegionCode('');
    setNewRegionRate('12');
  };

  const handleLoadSampleRegions = () => {
    const existing = draft.taxAndCurrency.regionalTaxRates || [];
    if (existing.length > 0) return;
    const samples: TaxRegionRule[] = [
      {
        id: 'reg-metro',
        name: 'Metro Standard',
        code: 'NCR',
        taxName: 'VAT',
        ratePercent: 12,
        taxInclusive: true,
        isDefault: true,
      },
      {
        id: 'reg-eco',
        name: 'Special Economic Zone',
        code: 'PEZA',
        taxName: 'Zero VAT',
        ratePercent: 0,
        taxInclusive: false,
        isDefault: false,
      },
      {
        id: 'reg-prov',
        name: 'Regional Sales Tax',
        code: 'PROV',
        taxName: 'Sales Tax',
        ratePercent: 8,
        taxInclusive: false,
        isDefault: false,
      },
    ];
    setDraft((prev) => ({
      ...prev,
      taxAndCurrency: {
        ...prev.taxAndCurrency,
        taxEnabled: true,
        regionalTaxRates: samples,
        activeRegionId: samples[0].id,
      },
    }));
  };

  const updateCategoryTaxRule = (
    categoryId: string,
    mode: 'inherit' | 'custom' | 'exempt',
    patch?: Partial<CategoryTaxRule>,
  ) => {
    setDraft((prev) => {
      const nextMap = { ...prev.taxAndCurrency.categoryTaxRates };
      if (mode === 'inherit') {
        delete nextMap[categoryId];
      } else if (mode === 'exempt') {
        nextMap[categoryId] = {
          categoryId,
          taxName: 'Exempt',
          ratePercent: 0,
          taxExempt: true,
        };
      } else {
        const existing = nextMap[categoryId];
        nextMap[categoryId] = {
          categoryId,
          taxName: patch?.taxName ?? existing?.taxName ?? prev.taxAndCurrency.taxName ?? 'Tax',
          ratePercent:
            patch?.ratePercent !== undefined
              ? Math.min(100, Math.max(0, patch.ratePercent))
              : existing?.ratePercent ?? prev.taxAndCurrency.taxRatePercent ?? 0,
          taxExempt: false,
        };
      }
      return {
        ...prev,
        taxAndCurrency: {
          ...prev.taxAndCurrency,
          categoryTaxRates: nextMap,
        },
      };
    });
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 512000) {
      notify('Logo image must be under 500 KB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const check = sanitizeBrandingLogoDataUrl(String(reader.result || ''));
      if (!check.valid) {
        notify(check.error, 'error');
        return;
      }
      setDraft((prev) => ({
        ...prev,
        branding: { ...prev.branding, logoDataUrl: check.value },
      }));
    };
    reader.readAsDataURL(file);
  };

  const moveModule = (mod: ModuleId, dir: -1 | 1) => {
    const order = [...draft.moduleOrder];
    const idx = order.indexOf(mod);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= order.length) return;
    const temp = order[idx];
    order[idx] = order[swap];
    order[swap] = temp;
    setDraft({ ...draft, moduleOrder: order });
  };

  const toggleModuleVisibility = (mod: ModuleId) => {
    if (mod === 'settings' || mod === 'pos') return; // Keep core POS & Settings reachable
    const hidden = new Set(draft.hiddenModules);
    if (hidden.has(mod)) hidden.delete(mod);
    else hidden.add(mod);
    setDraft({ ...draft, hiddenModules: Array.from(hidden) });
  };

  const handleExportBackup = async () => {
    try {
      const blob = await fetchAuthorizedBlob('/api/backup/export');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `printshop-pos-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Backup exported.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to export backup.', 'error');
    }
  };

  const handleExportConfig = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'printshop-pos-theme-config.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportConfig = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as AppSettings;
        if (parsed.branding && parsed.tokens) {
          const logoCheck = sanitizeBrandingLogoDataUrl(parsed.branding.logoDataUrl);
          setDraft({
            ...parsed,
            branding: {
              ...parsed.branding,
              logoDataUrl: logoCheck.valid ? logoCheck.value : '',
            },
          });
          notify('Configuration loaded into editor. Click Save Settings to apply.', 'info');
        }
      } catch {
        notify('Invalid configuration JSON file.', 'error');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--pos-text)]">Settings</h1>
          <p className="text-xs text-[var(--pos-text-muted)]">
            Store profile, appearance, tax rules, staff PINs, and offline backups
          </p>
        </div>
        {canConfigure ? (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                resetSettingsToDefaults();
                notify('Default settings restored locally. Click Save Changes to sync.', 'info');
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Defaults
            </Button>
            <Button size="sm" onClick={() => void handleSave()}>
              Save Changes
            </Button>
          </div>
        ) : (
          <Button
            size="sm"
            onClick={() => {
              setThemeMode(draft.themeMode);
              setDensity(draft.density);
              notify('Display theme and density saved for this device.', 'success');
            }}
          >
            Save Display Preferences
          </Button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
        {[
          { id: 'branding', label: 'Branding & Profile' },
          { id: 'appearance', label: 'Theme & Navigation' },
          { id: 'pos_tax', label: 'POS, Tax & Receipts' },
          { id: 'users', label: 'Users & Devices' },
          { id: 'sync_data', label: 'Offline Sync & Data' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === t.id
                ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                : 'text-[var(--pos-text-muted)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'branding' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="space-y-3.5">
            <h2 className="text-sm font-semibold">Application & Store Profile</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Application Name"
                value={draft.branding.appName}
                onChange={(e) =>
                  setDraft({ ...draft, branding: { ...draft.branding, appName: e.target.value } })
                }
              />
              <Input
                label="Business Name"
                value={draft.branding.businessName}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    branding: { ...draft.branding, businessName: e.target.value },
                  })
                }
              />
            </div>
            <Input
              label="Tagline"
              value={draft.branding.tagline}
              onChange={(e) =>
                setDraft({ ...draft, branding: { ...draft.branding, tagline: e.target.value } })
              }
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Branch / Store ID"
                value={draft.branding.storeId}
                onChange={(e) =>
                  setDraft({ ...draft, branding: { ...draft.branding, storeId: e.target.value } })
                }
              />
              <Input
                label="Phone"
                value={draft.branding.phone}
                onChange={(e) =>
                  setDraft({ ...draft, branding: { ...draft.branding, phone: e.target.value } })
                }
              />
            </div>
            <Input
              label="Business Address"
              value={draft.branding.address}
              onChange={(e) =>
                setDraft({ ...draft, branding: { ...draft.branding, address: e.target.value } })
              }
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Email"
                value={draft.branding.email}
                onChange={(e) =>
                  setDraft({ ...draft, branding: { ...draft.branding, email: e.target.value } })
                }
              />
              <Input
                label={`${draft.branding.taxIdLabel} Registration #`}
                value={draft.branding.taxRegistrationNumber}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    branding: { ...draft.branding, taxRegistrationNumber: e.target.value },
                  })
                }
              />
            </div>
          </Card>

          <Card className="space-y-3.5">
            <h2 className="text-sm font-semibold">Logo & Receipt Branding</h2>
            <div className="flex items-center gap-4">
              {draft.branding.logoDataUrl ? (
                <img
                  src={draft.branding.logoDataUrl}
                  alt="Business logo"
                  className="h-14 w-14 rounded-lg object-contain border border-[var(--pos-border)] p-1 bg-white"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="h-14 w-14 rounded-lg border border-dashed border-[var(--pos-border)] flex items-center justify-center text-[11px] text-[var(--pos-text-muted)]">
                  No Logo
                </div>
              )}
              <div className="space-y-1.5">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleLogoUpload}
                  className="text-xs text-[var(--pos-text-muted)]"
                />
                {draft.branding.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({ ...draft, branding: { ...draft.branding, logoDataUrl: '' } })
                    }
                    className="text-xs text-[#DC2626] hover:underline cursor-pointer block"
                  >
                    Remove logo
                  </button>
                )}
              </div>
            </div>
            <Input
              label="Receipt Header Message"
              value={draft.branding.receiptHeader}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  branding: { ...draft.branding, receiptHeader: e.target.value },
                })
              }
            />
            <Input
              label="Receipt Footer Disclaimer"
              value={draft.branding.receiptFooter}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  branding: { ...draft.branding, receiptFooter: e.target.value },
                })
              }
            />
            <div className="flex flex-wrap gap-4 text-xs pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.branding.showLogoOnReceipt}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      branding: { ...draft.branding, showLogoOnReceipt: e.target.checked },
                    })
                  }
                  className="h-4 w-4 accent-[var(--pos-primary)]"
                />
                Show Logo on Receipts
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.branding.showQrOnReceipt}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      branding: { ...draft.branding, showQrOnReceipt: e.target.checked },
                    })
                  }
                  className="h-4 w-4 accent-[var(--pos-primary)]"
                />
                Show QR Verification Code
              </label>
            </div>
          </Card>
        </div>
      )}

      {tab === 'appearance' && (
        <div className="space-y-4">
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 h-8 w-8 rounded-lg border border-[var(--pos-border)] flex items-center justify-center shrink-0 text-[var(--pos-primary)]">
                  <Palette className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">Shop Color Templates (Light &amp; Dark)</h2>
                  <p className="text-xs text-[var(--pos-text-muted)]">
                    Pick a curated print-shop color scheme. Every template pairs coordinated light and dark counter surfaces.
                  </p>
                </div>
              </div>
              <ThemeSwitcher variant="segmented" showLabels />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {SHOP_COLOR_TEMPLATES.map((tpl) => {
                const isSelectedTemplate = draft.tokens.colorPresetId === tpl.id;
                const isLightActive = isSelectedTemplate && draft.themeMode === 'light';
                const isDarkActive = isSelectedTemplate && draft.themeMode === 'dark';

                return (
                  <div
                    key={tpl.id}
                    data-testid={`color-template-${tpl.id}`}
                    style={{ borderRadius: 'var(--pos-radius)' }}
                    className={`border p-3 transition-colors flex flex-col justify-between gap-3 ${
                      isSelectedTemplate
                        ? 'border-[var(--pos-primary)] bg-[var(--pos-primary)]/5'
                        : 'border-[var(--pos-border)] bg-[var(--pos-surface)] hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--pos-text)] truncate">
                            {tpl.name}
                          </div>
                          <div className="text-[11px] text-[var(--pos-text-muted)] line-clamp-2 mt-0.5">
                            {tpl.shopStyle}
                          </div>
                        </div>
                        {isSelectedTemplate && (
                          <span
                            aria-label={`${tpl.name} selected`}
                            className="h-5 w-5 rounded-md bg-[var(--pos-primary)] text-white flex items-center justify-center shrink-0"
                          >
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </div>

                      {/* Dual Light & Dark miniature terminal preview */}
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { mode: 'light', label: 'Light', palette: tpl.light },
                            { mode: 'dark', label: 'Dark', palette: tpl.dark },
                          ] as const
                        ).map((variant) => (
                          <div
                            key={variant.mode}
                            style={{
                              backgroundColor: variant.palette.appBackground,
                              borderColor: variant.palette.border,
                            }}
                            className="rounded-md border p-1.5 flex items-center gap-1.5"
                          >
                            <span
                              style={{ backgroundColor: variant.palette.navBackground }}
                              className="w-2.5 h-6 rounded-xs shrink-0"
                              aria-hidden="true"
                            />
                            <div
                              style={{
                                backgroundColor: variant.palette.surface,
                                borderColor: variant.palette.border,
                              }}
                              className="flex-1 h-6 rounded-xs border px-1.5 flex items-center justify-between gap-1 min-w-0"
                            >
                              <span
                                style={{ color: variant.palette.primaryText }}
                                className="text-[10px] font-medium truncate"
                              >
                                {variant.label}
                              </span>
                              <span
                                style={{ backgroundColor: variant.palette.primary }}
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                aria-hidden="true"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[var(--pos-border)]">
                      <button
                        type="button"
                        onClick={() => applyTemplateChoice(tpl.id, 'light')}
                        aria-label={`Apply ${tpl.name} Light`}
                        aria-pressed={isLightActive}
                        className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 border transition-colors cursor-pointer ${
                          isLightActive
                            ? 'border-[var(--pos-primary)] bg-[var(--pos-primary)] text-white'
                            : 'border-[var(--pos-border)] text-[var(--pos-text)] hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Sun className="w-3 h-3 shrink-0" />
                        <span>Light</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => applyTemplateChoice(tpl.id, 'dark')}
                        aria-label={`Apply ${tpl.name} Dark`}
                        aria-pressed={isDarkActive}
                        className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 border transition-colors cursor-pointer ${
                          isDarkActive
                            ? 'border-[var(--pos-primary)] bg-[var(--pos-primary)] text-white'
                            : 'border-[var(--pos-border)] text-[var(--pos-text)] hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Moon className="w-3 h-3 shrink-0" />
                        <span>Dark</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Display &amp; Startup Preferences</h2>
                <p className="text-xs text-[var(--pos-text-muted)]">
                  Choose light or dark theme, button spacing, and the default opening screen
                </p>
              </div>
              {canConfigure && (
                <span className="text-[11px] text-[var(--pos-text-muted)]">
                  Click <strong className="text-[var(--pos-text)]">Save Changes</strong> above to sync theme settings to the store database.
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select
                label="Theme Mode"
                value={draft.themeMode}
                onChange={(e) => {
                  const nextMode = e.target.value as AppSettings['themeMode'];
                  setDraft((prev) => ({ ...prev, themeMode: nextMode }));
                  setThemeMode(nextMode);
                }}
                options={[
                  { value: 'light', label: 'Light Mode' },
                  { value: 'dark', label: 'Dark Mode' },
                  { value: 'system', label: 'System Theme' },
                ]}
              />
              <Select
                label="Interface Density"
                value={draft.density}
                onChange={(e) => {
                  const nextDensity = e.target.value as AppSettings['density'];
                  setDraft((prev) => ({ ...prev, density: nextDensity }));
                  setDensity(nextDensity);
                }}
                options={[
                  { value: 'comfortable', label: 'Comfortable' },
                  { value: 'compact', label: 'Compact' },
                  { value: 'touch', label: 'Touch-Friendly' },
                ]}
              />
              <Select
                label="Default Landing"
                value={draft.defaultLandingModule}
                onChange={(e) =>
                  setDraft({ ...draft, defaultLandingModule: e.target.value as ModuleId })
                }
                options={Object.entries(MODULE_LABELS).map(([k, v]) => ({ value: k, label: v }))}
              />
            </div>

            <div className="pt-2 border-t border-[var(--pos-border)]">
              <button
                type="button"
                aria-expanded={showAdvancedTokens}
                onClick={() => setShowAdvancedTokens((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-medium text-[var(--pos-primary)] hover:underline cursor-pointer"
              >
                {showAdvancedTokens ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <span>
                  {showAdvancedTokens
                    ? 'Hide Advanced Colors & Typography'
                    : 'Advanced Colors, Fonts & JSON Config'}
                </span>
              </button>

              {showAdvancedTokens && (
                <div className="mt-3.5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-[var(--pos-text-muted)]">
                      Fine-tune colors for each appearance variant:
                    </span>
                    <div
                      role="group"
                      aria-label="Color palette variant to customize"
                      className="inline-flex items-center gap-1 p-0.5 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]"
                    >
                      <button
                        type="button"
                        onClick={() => setColorEditorMode('light')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                          colorEditorMode === 'light'
                            ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                            : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                        }`}
                      >
                        <Sun className="w-3 h-3" />
                        Light Palette
                      </button>
                      <button
                        type="button"
                        onClick={() => setColorEditorMode('dark')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                          colorEditorMode === 'dark'
                            ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                            : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                        }`}
                      >
                        <Moon className="w-3 h-3" />
                        Dark Palette
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {(
                      [
                        { key: 'primary', label: 'Primary Accent' },
                        { key: 'navBackground', label: 'Navigation Rail' },
                        { key: 'appBackground', label: 'App Canvas' },
                        { key: 'surface', label: 'Card Surface' },
                      ] as const
                    ).map((c) => {
                      const activePalette = resolvePaletteForMode(
                        draft.tokens,
                        colorEditorMode === 'dark',
                      );
                      const currentHex = activePalette[c.key];
                      return (
                        <div key={c.key}>
                          <label className="block text-xs font-medium text-[var(--pos-text-muted)] mb-1">
                            {c.label}
                          </label>
                          <div className="flex items-center gap-2 border border-[var(--pos-border)] rounded-lg px-2 py-1.5">
                            <input
                              type="color"
                              value={currentHex}
                              onChange={(e) => {
                                const nextHex = e.target.value;
                                if (colorEditorMode === 'light') {
                                  const nextTokens = {
                                    ...draft.tokens,
                                    colorPresetId: 'custom',
                                    [c.key]: nextHex,
                                  };
                                  setDraft({ ...draft, tokens: nextTokens });
                                  updateTokens(nextTokens);
                                } else {
                                  const baseDark = resolvePaletteForMode(draft.tokens, true);
                                  const nextTokens = {
                                    ...draft.tokens,
                                    colorPresetId: 'custom',
                                    darkTokens: {
                                      ...baseDark,
                                      [c.key]: nextHex,
                                    },
                                  };
                                  setDraft({ ...draft, tokens: nextTokens });
                                  updateTokens(nextTokens);
                                }
                              }}
                              className="h-6 w-6 rounded cursor-pointer border-0 bg-transparent"
                            />
                            <span className="text-[11px] font-mono-num">{currentHex}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Select
                      label="Font Family"
                      value={draft.tokens.fontFamily}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          tokens: { ...draft.tokens, fontFamily: e.target.value },
                        })
                      }
                      options={[
                        { value: 'Plus Jakarta Sans', label: 'Plus Jakarta Sans' },
                        { value: 'DM Sans', label: 'DM Sans' },
                        { value: 'Inter', label: 'Inter' },
                        { value: 'Segoe UI', label: 'Segoe UI' },
                        { value: 'Roboto', label: 'Roboto' },
                      ]}
                    />
                    <Select
                      label="Font Scale"
                      value={String(draft.tokens.fontSizeScale)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          tokens: { ...draft.tokens, fontSizeScale: Number(e.target.value) },
                        })
                      }
                      options={[
                        { value: '0.9', label: '90% (Compact)' },
                        { value: '1', label: '100% (Standard)' },
                        { value: '1.1', label: '110% (Large)' },
                        { value: '1.2', label: '120% (Accessible)' },
                      ]}
                    />
                    <Input
                      label="Corner Radius (px)"
                      type="number"
                      min="2"
                      max="20"
                      value={draft.tokens.borderRadiusPx}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          tokens: { ...draft.tokens, borderRadiusPx: Number(e.target.value) || 10 },
                        })
                      }
                    />
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button variant="outline" size="sm" onClick={handleExportConfig}>
                      <Download className="w-3.5 h-3.5" />
                      Export Config JSON
                    </Button>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--pos-border)] text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                      Import Config JSON
                      <input type="file" accept=".json" onChange={handleImportConfig} className="hidden" />
                    </label>
                  </div>
                </div>
              )}
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Navigation Menu Visibility</h2>
                <p className="text-xs text-[var(--pos-text-muted)]">
                  Hide unused sidebar tabs or customize module order ({draft.hiddenModules.length} hidden)
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-expanded={showNavCustomizer}
                onClick={() => setShowNavCustomizer((v) => !v)}
              >
                {showNavCustomizer ? 'Done' : 'Customize Menu'}
              </Button>
            </div>

            {showNavCustomizer && (
              <div className="space-y-1.5 pt-2 border-t border-[var(--pos-border)]">
                {draft.moduleOrder.map((mod, idx) => {
                  const isHidden = draft.hiddenModules.includes(mod);
                  return (
                    <div
                      key={mod}
                      className="flex items-center justify-between px-3 py-2 rounded-lg border border-[var(--pos-border)] text-sm"
                    >
                      <span className={isHidden ? 'text-[var(--pos-text-muted)] line-through' : ''}>
                        {MODULE_LABELS[mod]}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveModule(mod, -1)}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <ChevronUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draft.moduleOrder.length - 1}
                          onClick={() => moveModule(mod, 1)}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={mod === 'pos' || mod === 'settings'}
                          onClick={() => toggleModuleVisibility(mod)}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          {isHidden ? (
                            <EyeOff className="w-4 h-4 text-[var(--pos-text-muted)]" />
                          ) : (
                            <Eye className="w-4 h-4 text-[var(--pos-primary)]" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'pos_tax' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="space-y-3.5">
            <h2 className="text-sm font-semibold">POS Workspace & Card Preferences</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Default View"
                value={draft.posLayout.defaultView}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    posLayout: {
                      ...draft.posLayout,
                      defaultView: e.target.value as 'grid' | 'list',
                    },
                  })
                }
                options={[
                  { value: 'grid', label: 'Card Grid' },
                  { value: 'list', label: 'Compact List' },
                ]}
              />
              <Select
                label="Desktop Grid Columns"
                value={String(draft.posLayout.gridColumnsDesktop)}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    posLayout: {
                      ...draft.posLayout,
                      gridColumnsDesktop: Number(e.target.value),
                    },
                  })
                }
                options={[
                  { value: '2', label: '2 Columns' },
                  { value: '3', label: '3 Columns' },
                  { value: '4', label: '4 Columns' },
                ]}
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              {[
                { key: 'showPriceOnCard', label: 'Show Price on Cards' },
                { key: 'showCategoryOnCard', label: 'Show Category & SKU' },
                { key: 'showUnitOnCard', label: 'Show Unit Label' },
                { key: 'showQuickItemsBar', label: 'Favorites / Recent Tabs' },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2 p-2.5 rounded-lg border border-[var(--pos-border)] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(draft.posLayout[item.key as keyof typeof draft.posLayout])}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        posLayout: { ...draft.posLayout, [item.key]: e.target.checked },
                      })
                    }
                    className="h-4 w-4 accent-[var(--pos-primary)]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </Card>

          <Card className="space-y-3.5">
            <h2 className="text-sm font-semibold">Currency, Base Tax & Receipt Defaults</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Input
                label="Currency Symbol"
                value={draft.taxAndCurrency.currencySymbol}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    taxAndCurrency: { ...draft.taxAndCurrency, currencySymbol: e.target.value },
                  })
                }
              />
              <Input
                label="Currency Code"
                value={draft.taxAndCurrency.currencyCode}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    taxAndCurrency: { ...draft.taxAndCurrency, currencyCode: e.target.value },
                  })
                }
              />
              <Select
                label="Default Paper Size"
                value={draft.receiptTemplate.defaultPaperSize}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    receiptTemplate: {
                      ...draft.receiptTemplate,
                      defaultPaperSize: e.target.value as AppSettings['receiptTemplate']['defaultPaperSize'],
                    },
                  })
                }
                options={[
                  { value: '58mm', label: '58mm Thermal' },
                  { value: '80mm', label: '80mm Thermal' },
                  { value: 'A4', label: 'A4' },
                  { value: 'Letter', label: 'Letter' },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <label className="flex items-center gap-2 text-xs p-2.5 rounded-lg border border-[var(--pos-border)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.taxAndCurrency.taxEnabled}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      taxAndCurrency: { ...draft.taxAndCurrency, taxEnabled: e.target.checked },
                    })
                  }
                  className="h-4 w-4 accent-[var(--pos-primary)]"
                />
                Enable Sales Tax
              </label>
              <Input
                label="Base Tax Name"
                value={draft.taxAndCurrency.taxName}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    taxAndCurrency: { ...draft.taxAndCurrency, taxName: e.target.value },
                  })
                }
              />
              <Input
                label="Default Tax Rate (%)"
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={draft.taxAndCurrency.taxRatePercent}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    taxAndCurrency: {
                      ...draft.taxAndCurrency,
                      taxRatePercent: Number(e.target.value) || 0,
                    },
                  })
                }
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <label className="flex items-center gap-2 text-xs p-2.5 rounded-lg border border-[var(--pos-border)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.taxAndCurrency.taxInclusive}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      taxAndCurrency: { ...draft.taxAndCurrency, taxInclusive: e.target.checked },
                    })
                  }
                  className="h-4 w-4 accent-[var(--pos-primary)]"
                />
                Tax-Inclusive Pricing (Store Default)
              </label>
              <Select
                label="Active Terminal Tax Region"
                value={draft.taxAndCurrency.activeRegionId || ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    taxAndCurrency: { ...draft.taxAndCurrency, activeRegionId: e.target.value },
                  })
                }
                options={[
                  {
                    value: '',
                    label: `Store Default (${draft.taxAndCurrency.taxName} ${draft.taxAndCurrency.taxRatePercent}%)`,
                  },
                  ...(draft.taxAndCurrency.regionalTaxRates || []).map((r) => ({
                    value: r.id,
                    label: `${r.name} (${r.code}) · ${r.taxName} ${r.ratePercent}%`,
                  })),
                ]}
              />
            </div>
          </Card>

          <Card className="lg:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[var(--pos-primary)]" />
                <div>
                  <h2 className="text-sm font-semibold">Regional &amp; Category Tax Rules</h2>
                  <p className="text-xs text-[var(--pos-text-muted)]">
                    {(draft.taxAndCurrency.regionalTaxRates || []).length} region(s) ·{' '}
                    {Object.keys(draft.taxAndCurrency.categoryTaxRates || {}).length} category override(s)
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-expanded={showTaxRules}
                onClick={() => setShowTaxRules((v) => !v)}
              >
                {showTaxRules ? 'Hide Tax Rules' : 'Configure Tax Rules'}
              </Button>
            </div>
          </Card>

          {showTaxRules && (
            <>
              <Card className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-[var(--pos-primary)]" />
                    <h2 className="text-sm font-semibold">Regional Tax Rates</h2>
                  </div>
              {(draft.taxAndCurrency.regionalTaxRates || []).length === 0 && (
                <Button variant="outline" size="sm" onClick={handleLoadSampleRegions}>
                  Load Sample Regions
                </Button>
              )}
            </div>
            <p className="text-xs text-[var(--pos-text-muted)]">
              Configure regional tax zones that cashiers can switch between at checkout when serving local, provincial, or tax-exempt zone orders.
            </p>

            {(draft.taxAndCurrency.regionalTaxRates || []).length > 0 && (
              <div className="space-y-2">
                {(draft.taxAndCurrency.regionalTaxRates || []).map((reg) => {
                  const isActive = draft.taxAndCurrency.activeRegionId === reg.id;
                  return (
                    <div
                      key={reg.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-[var(--pos-border)] text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--pos-text)]">
                          {reg.name} <span className="text-[var(--pos-text-muted)]">({reg.code})</span>
                        </div>
                        <div className="text-[var(--pos-text-muted)] font-mono-num">
                          {reg.taxName} · {reg.ratePercent}% · {reg.taxInclusive ? 'Inclusive' : 'Added at checkout'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant={isActive ? 'primary' : 'outline'}
                          size="sm"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              taxAndCurrency: {
                                ...prev.taxAndCurrency,
                                activeRegionId: isActive ? '' : reg.id,
                              },
                            }))
                          }
                        >
                          {isActive ? 'Active' : 'Set Active'}
                        </Button>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              taxAndCurrency: {
                                ...prev.taxAndCurrency,
                                activeRegionId:
                                  prev.taxAndCurrency.activeRegionId === reg.id
                                    ? ''
                                    : prev.taxAndCurrency.activeRegionId,
                                regionalTaxRates: (prev.taxAndCurrency.regionalTaxRates || []).filter(
                                  (r) => r.id !== reg.id,
                                ),
                              },
                            }))
                          }
                          className="p-1.5 rounded text-[#DC2626] hover:bg-[#DC2626]/10 cursor-pointer"
                          aria-label={`Delete region ${reg.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-[var(--pos-border)] items-end">
              <div className="col-span-2">
                <Input
                  label="Region Name"
                  placeholder="e.g. California"
                  value={newRegionName}
                  onChange={(e) => setNewRegionName(e.target.value)}
                />
              </div>
              <Input
                label="Code"
                placeholder="CA"
                value={newRegionCode}
                onChange={(e) => setNewRegionCode(e.target.value)}
              />
              <Input
                label="Tax Label"
                placeholder="Sales Tax"
                value={newRegionTaxName}
                onChange={(e) => setNewRegionTaxName(e.target.value)}
              />
              <Input
                label="Rate (%)"
                type="number"
                min="0"
                max="100"
                step="0.25"
                value={newRegionRate}
                onChange={(e) => setNewRegionRate(e.target.value)}
              />
              <label className="col-span-2 sm:col-span-3 flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={newRegionInclusive}
                  onChange={(e) => setNewRegionInclusive(e.target.checked)}
                  className="h-4 w-4 accent-[var(--pos-primary)]"
                />
                Price already includes this regional tax
              </label>
              <div className="col-span-2 flex justify-end">
                <Button size="sm" variant="outline" onClick={handleAddTaxRegion}>
                  <Plus className="w-3.5 h-3.5" />
                  Add Tax Region
                </Button>
              </div>
            </div>
          </Card>

          <Card className="space-y-3.5">
            <h2 className="text-sm font-semibold">Product Category Tax Overrides</h2>
            <p className="text-xs text-[var(--pos-text-muted)]">
              Override the regional or default tax rate for specific print/product categories (or mark a category tax-exempt).
            </p>
            <div className="divide-y divide-[var(--pos-border)]">
              {categories.map((cat) => {
                const rule = draft.taxAndCurrency.categoryTaxRates?.[cat.id];
                const mode: 'inherit' | 'custom' | 'exempt' = !rule
                  ? 'inherit'
                  : rule.taxExempt
                    ? 'exempt'
                    : 'custom';
                return (
                  <div key={cat.id} className="py-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--pos-text)]">{cat.name}</span>
                      <select
                        aria-label={`Tax rule for ${cat.name}`}
                        value={mode}
                        onChange={(e) =>
                          updateCategoryTaxRule(
                            cat.id,
                            e.target.value as 'inherit' | 'custom' | 'exempt',
                          )
                        }
                        style={{ borderRadius: 'var(--pos-radius)' }}
                        className="text-xs border border-[var(--pos-border)] bg-[var(--pos-surface)] px-2.5 py-1.5 text-[var(--pos-text)]"
                      >
                        <option value="inherit">Use Region / Default Rate</option>
                        <option value="custom">Custom Category Rate</option>
                        <option value="exempt">Tax Exempt (0%)</option>
                      </select>
                    </div>
                    {mode === 'custom' && rule && (
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          label="Category Tax Label"
                          value={rule.taxName || ''}
                          onChange={(e) =>
                            updateCategoryTaxRule(cat.id, 'custom', { taxName: e.target.value })
                          }
                        />
                        <Input
                          label="Category Rate (%)"
                          type="number"
                          min="0"
                          max="100"
                          step="0.25"
                          value={rule.ratePercent}
                          onChange={(e) =>
                            updateCategoryTaxRule(cat.id, 'custom', {
                              ratePercent: Number(e.target.value) || 0,
                            })
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
              </Card>
            </>
          )}
        </div>
      )}

      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="lg:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[var(--pos-primary)]" />
                <div>
                  <h2 className="text-sm font-semibold">My Login &amp; Security</h2>
                  <p className="text-xs text-[var(--pos-text-muted)]">
                    Signed in as @{session?.user.username || 'staff'} ({session?.user.role || 'staff'}) — update your username, password, or terminal PIN.
                  </p>
                </div>
              </div>
              {session?.user.role === 'admin' && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setResetCurrentPassword('');
                    setResetConfirmPhrase('');
                    setResetCredModalOpen(true);
                  }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset All Store Logins
                </Button>
              )}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!selfNewUsername.trim() && !selfNewPassword && !selfNewPin) {
                  notify('Enter a new username, password, or PIN to update.', 'info');
                  return;
                }
                setSelfUpdating(true);
                try {
                  await changeOwnCredentials({
                    currentPassword: selfCurrentPassword,
                    ...(selfNewUsername.trim() ? { newUsername: selfNewUsername.trim() } : {}),
                    ...(selfNewPassword ? { newPassword: selfNewPassword } : {}),
                    ...(selfNewPin ? { newPin: selfNewPin } : {}),
                  });
                  setSelfCurrentPassword('');
                  setSelfNewUsername('');
                  setSelfNewPassword('');
                  setSelfNewPin('');
                } catch (err) {
                  notify(
                    err instanceof Error ? err.message : 'Unable to update credentials.',
                    'error',
                  );
                } finally {
                  setSelfUpdating(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end pt-1"
            >
              <Input
                label="Current Password"
                type="password"
                placeholder="Required to confirm"
                value={selfCurrentPassword}
                onChange={(e) => setSelfCurrentPassword(e.target.value)}
                required
              />
              <Input
                label="New Username (Optional)"
                placeholder={session?.user.username || 'admin'}
                value={selfNewUsername}
                onChange={(e) => setSelfNewUsername(e.target.value)}
              />
              <Input
                label="New Password (Optional)"
                type="password"
                placeholder="6+ characters"
                value={selfNewPassword}
                onChange={(e) => setSelfNewPassword(e.target.value)}
              />
              <Input
                label="New PIN (Optional, 4–6 digits)"
                type="password"
                inputMode="numeric"
                maxLength={6}
                placeholder="Leave blank to keep"
                value={selfNewPin}
                onChange={(e) => setSelfNewPin(e.target.value.replace(/\D/g, ''))}
              />
              <Button type="submit" loading={selfUpdating} className="w-full">
                Update My Login
              </Button>
            </form>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Staff Accounts & Terminal PINs</h2>
              {canManageUsers && (
                <Button size="sm" onClick={() => setAddUserOpen(true)}>
                  <Plus className="w-3.5 h-3.5" />
                  Add User
                </Button>
              )}
            </div>
            <div className="divide-y divide-[var(--pos-border)]">
              {users.map((u) => {
                const customCount = Object.keys(u.customPermissions || {}).length;
                return (
                  <div key={u.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[var(--pos-text)] truncate">
                        {u.fullName}
                      </div>
                      <div className="text-[var(--pos-text-muted)]">
                        @{u.username} · {u.role.toUpperCase()} ·{' '}
                        {u.hasPin ? 'PIN enabled' : 'No PIN'}
                        {customCount > 0 ? ` · ${customCount} custom override(s)` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusIndicator
                        tone={u.isActive ? 'success' : 'neutral'}
                        label={u.isActive ? 'Active' : 'Disabled'}
                      />
                      {canManageUsers && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditUserModal(u)}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit / PIN
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold">Authorized Devices & Active Sessions</h2>
            <div className="divide-y divide-[var(--pos-border)]">
              {sessionsList.length === 0 ? (
                <p className="text-xs text-[var(--pos-text-muted)] py-3">
                  No active device sessions loaded.
                </p>
              ) : (
                sessionsList.map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between text-xs gap-2">
                    <div>
                      <div className="font-semibold text-[var(--pos-text)]">
                        {s.deviceName} {s.isCurrent ? '(This Device)' : ''}
                      </div>
                      <div className="text-[var(--pos-text-muted)]">
                        {s.userName} · Last active {new Date(s.lastSeenAt).toLocaleString()}
                      </div>
                    </div>
                    {!s.isCurrent && canManageUsers && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/auth/sessions/${s.id}`, { method: 'DELETE' });
                            await loadSessions();
                          } catch (err) {
                            notify(
                              err instanceof Error ? err.message : 'Unable to revoke session.',
                              'error',
                            );
                          }
                        }}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="lg:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--pos-primary)]" />
                <div>
                  <h2 className="text-sm font-semibold">Role Permission Matrix (RBAC)</h2>
                  <p className="text-xs text-[var(--pos-text-muted)]">
                    Owner controls which POS, refund, analytics, and inventory capabilities each staff role can perform after PIN or password login.
                  </p>
                </div>
              </div>
              {canManageUsers && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        rolePermissions: getDefaultRolePermissions(),
                      }))
                    }
                  >
                    Reset Role Defaults
                  </Button>
                  <Button size="sm" onClick={() => void handleSave()}>
                    Save Permissions
                  </Button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--pos-border)] text-left text-[var(--pos-text-muted)]">
                    <th className="py-2 pr-3 font-medium">Permission</th>
                    <th className="py-2 px-3 font-medium text-center">Owner (Admin)</th>
                    <th className="py-2 px-3 font-medium text-center">Manager</th>
                    <th className="py-2 px-3 font-medium text-center">Cashier</th>
                    <th className="py-2 px-3 font-medium text-center">Operator</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pos-border)]">
                  {PERMISSION_DEFINITIONS.map((perm) => (
                    <tr key={perm.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-[var(--pos-text)]">{perm.label}</div>
                        <div className="text-[11px] text-[var(--pos-text-muted)]">
                          {perm.description}
                        </div>
                      </td>
                      {(['admin', 'manager', 'cashier', 'operator'] as UserRole[]).map((role) => {
                        const checked = Boolean(rolePermissionsMatrix[role]?.[perm.key]);
                        const disabled = role === 'admin' || !canManageUsers;
                        return (
                          <td key={role} className="py-2.5 px-3 text-center">
                            <input
                              type="checkbox"
                              aria-label={`${role} ${perm.label}`}
                              checked={checked}
                              disabled={disabled}
                              onChange={() => toggleRolePermission(role, perm.key)}
                              className="h-4 w-4 accent-[var(--pos-primary)] disabled:opacity-50 cursor-pointer"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'sync_data' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Offline Queue & Synchronization</h2>
                <button
                  type="button"
                  onClick={() => setActiveModule('sync-manager')}
                  className="text-xs font-medium text-[var(--pos-primary)] hover:underline cursor-pointer"
                >
                  Open Full Sync Manager →
                </button>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-[var(--pos-border)] space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--pos-text-muted)]">Connectivity</span>
                  <StatusIndicator
                    tone={isOnline ? 'success' : 'warning'}
                    label={isOnline ? 'Online' : 'Offline Mode'}
                  />
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--pos-text-muted)]">Pending Offline Mutations</span>
                  <span className="font-mono-num font-bold">{outbox.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--pos-text-muted)]">Last Synced</span>
                  <span className="font-mono-num">
                    {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Not yet synced'}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  loading={isSyncing}
                  disabled={!isOnline}
                  onClick={() => void syncNow()}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Synchronize Now
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setActiveModule('sync-manager')}
                >
                  Manage Queue &amp; Conflicts
                </Button>
              </div>
            </Card>

            <Card className="space-y-3">
              <h2 className="text-sm font-semibold">Demonstration Data & Database Backup</h2>
              <p className="text-xs text-[var(--pos-text-muted)]">
                Sample services, customers, and starter transactions are isolated as demonstration records and can be cleared anytime before production use.
              </p>
              <div className="flex flex-wrap gap-2">
                {canConfigure && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        try {
                          await seedDemo();
                        } catch (err) {
                          notify(
                            err instanceof Error ? err.message : 'Unable to load sample demo data.',
                            'error',
                          );
                        }
                      }}
                    >
                      Load Sample Demo Data
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={async () => {
                        try {
                          await clearDemo();
                          await refreshBootstrap();
                        } catch (err) {
                          notify(
                            err instanceof Error ? err.message : 'Unable to clear demo data.',
                            'error',
                          );
                        }
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear Demo Data
                    </Button>
                  </>
                )}
                {canManageUsers && (
                  <Button variant="secondary" size="sm" onClick={() => void handleExportBackup()}>
                    <Download className="w-3.5 h-3.5" />
                    Export Full Backup JSON
                  </Button>
                )}
              </div>
            </Card>
          </div>

          <OfflineSyncManager embedded />
        </div>
      )}

      {/* Add User Modal */}
      <Modal
        open={addUserOpen}
        onClose={() => setAddUserOpen(false)}
        title="Create Staff Account"
        maxWidth="sm"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await createStaffAccount({
                username: newUsername,
                fullName: newFullName,
                email: newEmail,
                role: newRole,
                password: newPassword,
                pin: newPin,
              });
              setNewUsername('');
              setNewFullName('');
              setNewEmail('');
              setNewPassword('');
              setNewPin('');
              setAddUserOpen(false);
            } catch (err) {
              notify(err instanceof Error ? err.message : 'Unable to create account.', 'error');
            }
          }}
          className="space-y-3"
        >
          <Input
            label="Full Name"
            value={newFullName}
            onChange={(e) => setNewFullName(e.target.value)}
            required
          />
          <Input
            label="Username"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            required
          />
          <Input
            label="Email"
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
          />
          <Select
            label="Role"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
            options={[
              { value: 'cashier', label: 'Cashier' },
              { value: 'operator', label: 'Production Operator' },
              { value: 'manager', label: 'Manager' },
              { value: 'admin', label: 'Administrator' },
            ]}
          />
          <Input
            label="Password (6+ chars)"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <Input
            label="Quick PIN (4–6 digits, optional)"
            type="password"
            maxLength={6}
            value={newPin}
            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setAddUserOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Account</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Staff & PIN Modal */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={editingUser ? `Edit Staff: ${editingUser.fullName}` : 'Edit Staff'}
        subtitle={editingUser ? `@${editingUser.username}` : undefined}
        maxWidth="md"
      >
        {editingUser && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingUserEdit(true);
              try {
                await updateStaffAccount(editingUser.id, {
                  fullName: editFullName,
                  email: editEmail,
                  role: editRole,
                  isActive: editIsActive,
                  ...(editNewPassword ? { newPassword: editNewPassword } : {}),
                  ...(editClearPin
                    ? { newPin: '' }
                    : editNewPin
                      ? { newPin: editNewPin }
                      : {}),
                  customPermissions: editCustomPerms,
                });
                setEditingUser(null);
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Unable to update staff account.', 'error');
              } finally {
                setSavingUserEdit(false);
              }
            }}
            className="space-y-3.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Full Name"
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                required
              />
              <Input
                label="Email"
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
              />
              <Select
                label="Role"
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as UserRole)}
                options={[
                  { value: 'cashier', label: 'Cashier' },
                  { value: 'operator', label: 'Production Operator' },
                  { value: 'manager', label: 'Manager' },
                  { value: 'admin', label: 'Administrator' },
                ]}
              />
              <div className="flex items-end">
                <label className="w-full flex items-center gap-2 text-xs p-2.5 rounded-lg border border-[var(--pos-border)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editIsActive}
                    onChange={(e) => setEditIsActive(e.target.checked)}
                    className="h-4 w-4 accent-[var(--pos-primary)]"
                  />
                  Account Active (Can Sign In)
                </label>
              </div>
            </div>

            <div className="p-3 rounded-lg border border-[var(--pos-border)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                  <KeyRound className="w-3.5 h-3.5 text-[var(--pos-primary)]" />
                  Terminal PIN & Credentials
                </span>
                {editingUser.hasPin && (
                  <label className="flex items-center gap-1.5 text-xs text-[#DC2626] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editClearPin}
                      onChange={(e) => {
                        setEditClearPin(e.target.checked);
                        if (e.target.checked) setEditNewPin('');
                      }}
                      className="h-3.5 w-3.5 accent-[#DC2626]"
                    />
                    Remove PIN
                  </label>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={editingUser.hasPin ? 'Set New PIN (4–6 digits)' : 'Assign PIN (4–6 digits)'}
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  disabled={editClearPin}
                  placeholder="Leave blank to keep current"
                  value={editNewPin}
                  onChange={(e) => setEditNewPin(e.target.value.replace(/\D/g, ''))}
                />
                <Input
                  label="Reset Password (Optional)"
                  type="password"
                  placeholder="6+ chars to reset"
                  value={editNewPassword}
                  onChange={(e) => setEditNewPassword(e.target.value)}
                />
              </div>
            </div>

            {editRole !== 'admin' && (
              <div className="p-3 rounded-lg border border-[var(--pos-border)] space-y-2">
                <div className="text-xs font-semibold text-[var(--pos-text)]">
                  Individual Permission Overrides (Optional)
                </div>
                <p className="text-[11px] text-[var(--pos-text-muted)]">
                  Leave on Inherit Role Default unless this specific staff member needs an exception.
                </p>
                <div className="max-h-48 overflow-y-auto divide-y divide-[var(--pos-border)] pr-1">
                  {PERMISSION_DEFINITIONS.map((perm) => {
                    const currentVal = editCustomPerms[perm.key];
                    const selectVal =
                      currentVal === true ? 'allow' : currentVal === false ? 'deny' : 'inherit';
                    return (
                      <div key={perm.key} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                        <span className="truncate">{perm.label}</span>
                        <select
                          aria-label={`Override ${perm.label}`}
                          value={selectVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditCustomPerms((prev) => {
                              const next = { ...prev };
                              if (val === 'inherit') delete next[perm.key];
                              else next[perm.key] = val === 'allow';
                              return next;
                            });
                          }}
                          className="text-xs border border-[var(--pos-border)] rounded px-2 py-1 bg-[var(--pos-surface)] text-[var(--pos-text)]"
                        >
                          <option value="inherit">Role Default</option>
                          <option value="allow">Allow</option>
                          <option value="deny">Deny</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" type="button" onClick={() => setEditingUser(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={savingUserEdit}>
                Save Staff Profile
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Admin Credential Reset Confirmation Modal */}
      <Modal
        open={resetCredModalOpen}
        onClose={() => setResetCredModalOpen(false)}
        title="Reset Store Login Credentials"
        subtitle="Returns this store terminal to First-Run Setup without deleting catalog, inventory, or sales data."
        maxWidth="sm"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setResettingCredentials(true);
            try {
              await resetAllCredentials({
                currentPassword: resetCurrentPassword,
                confirmPhrase: resetConfirmPhrase,
              });
              setResetCredModalOpen(false);
            } catch (err) {
              notify(
                err instanceof Error ? err.message : 'Unable to reset login credentials.',
                'error',
              );
            } finally {
              setResettingCredentials(false);
            }
          }}
          className="space-y-3.5"
        >
          <p className="text-xs text-[var(--pos-text-muted)] leading-relaxed">
            All user accounts and active login sessions will be cleared, signing out every terminal so a fresh administrator account and PIN can be claimed on startup.
          </p>
          <Input
            label="Current Admin Password"
            type="password"
            value={resetCurrentPassword}
            onChange={(e) => setResetCurrentPassword(e.target.value)}
            required
          />
          <Input
            label='Type "RESET" to confirm'
            placeholder="RESET"
            value={resetConfirmPhrase}
            onChange={(e) => setResetConfirmPhrase(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setResetCredModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={resettingCredentials}
              disabled={resetConfirmPhrase.trim() !== 'RESET' || !resetCurrentPassword}
            >
              Reset Credentials &amp; Sign Out
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
