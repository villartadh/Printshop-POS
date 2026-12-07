import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAppState } from './AppStateContext.tsx';
import type {
  AppSettings,
  AuditLogEntry,
  AuthSession,
  BrandingConfig,
  BulkInventoryUpdatePayload,
  CashierShift,
  CriticalAlertEvent,
  CriticalAlertScheduleConfig,
  Customer,
  DesignTokens,
  ExpenseRecord,
  InterfaceDensity,
  InventoryAlertNotification,
  InventoryItem,
  ModuleId,
  OfflineMutation,
  PlatformPreviewMode,
  PrintJob,
  PrintService,
  RecordSupplierOrderPayload,
  ReorderRequestScope,
  ServiceCategory,
  StockAdjustmentPayload,
  StockMovement,
  SupplierCsvImportPayload,
  SupplierDocument,
  SupplierDocumentUploadPayload,
  SupplierRecord,
  SupplierSavePayload,
  SupplyCategory,
  ThemeMode,
  Transaction,
  UserAccount,
} from '../shared/types.ts';
import { DEFAULT_SUPPLY_CATEGORIES } from '../shared/defaults.ts';
import {
  canAccessModule as checkCanAccessModule,
  hasPermission as checkHasPermission,
  type PermissionKey,
  type UserCustomPermissions,
} from '../shared/permissions.ts';
import { DEFAULT_CRITICAL_ALERT_CONFIG, normalizeCriticalAlertConfig } from '../shared/criticalAlertSchedule.ts';
import { normalizeSupplierRecord } from '../shared/supplierModel.ts';
import {
  buildInventoryAlertNotifications,
  calculateInventoryValuation,
  computeSignedStockDelta,
  inferReferenceType,
  isLowStockItem,
  normalizeInventoryItem,
  normalizeStockMovement,
  validateInventoryItemInput,
  validateStockMovementInput,
} from '../shared/inventoryModel.ts';
import { apiRequest, getDeviceDescriptor, isNetworkError, setMemoryToken } from '../services/apiClient.ts';
import {
  createInventoryMonitorService,
  evaluateCriticalSupplyThresholds,
  type InventoryMonitorEvaluation,
  type SupplyReorderAlertItem,
} from '../services/inventoryMonitorService.ts';
import {
  appendDiagnosticLog,
  enqueueOfflineMutation,
  getOfflineDbStatus,
  getOutboxMutations,
  loadOfflineSnapshot,
  removeOfflineSnapshot,
  removeOutboxMutation,
  saveOfflineSnapshot,
  subscribeOfflineDbChanges,
  updateOutboxMutation,
  type OfflineDbHealthSnapshot,
} from '../services/offlineDb.ts';
import { generateFreshMutationId } from '../shared/offlineSyncModel.ts';
import { useOnlineStatus } from '../hooks/usePWAInstall.ts';

export interface SyncCompletionEvent {
  count: number;
  syncedAt: string;
  summary: string;
}

const INITIAL_OFFLINE_DB_STATUS: OfflineDbHealthSnapshot = {
  availability: typeof indexedDB === 'undefined' ? 'unavailable' : 'ready',
  dbName: 'printshop_pos_offline_v1',
  hasCachedSnapshot: false,
  snapshotSavedAt: null,
  outboxCount: 0,
  pendingCount: 0,
  conflictCount: 0,
  diagnosticsCount: 0,
  checkedAt: new Date().toISOString(),
};

function formatSyncedMutationsSummary(mutations: OfflineMutation[]): string {
  if (mutations.length === 0) return '0 local changes';
  const counts: Record<OfflineMutation['type'], number> = {
    CREATE_TRANSACTION: 0,
    ADJUST_INVENTORY: 0,
    UPDATE_JOB_STATUS: 0,
    CREATE_EXPENSE: 0,
  };
  for (const mut of mutations) {
    counts[mut.type] = (counts[mut.type] || 0) + 1;
  }
  const parts: string[] = [];
  if (counts.CREATE_TRANSACTION > 0) {
    parts.push(`${counts.CREATE_TRANSACTION} ${counts.CREATE_TRANSACTION === 1 ? 'sale' : 'sales'}`);
  }
  if (counts.ADJUST_INVENTORY > 0) {
    parts.push(`${counts.ADJUST_INVENTORY} stock ${counts.ADJUST_INVENTORY === 1 ? 'update' : 'updates'}`);
  }
  if (counts.UPDATE_JOB_STATUS > 0) {
    parts.push(`${counts.UPDATE_JOB_STATUS} job ${counts.UPDATE_JOB_STATUS === 1 ? 'update' : 'updates'}`);
  }
  if (counts.CREATE_EXPENSE > 0) {
    parts.push(`${counts.CREATE_EXPENSE} ${counts.CREATE_EXPENSE === 1 ? 'expense' : 'expenses'}`);
  }
  return parts.length > 0 ? parts.join(', ') : `${mutations.length} local change(s)`;
}

export interface QuickUserInfo {
  id: string;
  username: string;
  fullName: string;
  role: UserAccount['role'];
  hasPin: boolean;
}

export interface ToastMessage {
  id: string;
  tone: 'success' | 'error' | 'info';
  text: string;
}

export interface InventoryStateSlice {
  items: InventoryItem[];
  stockMovements: StockMovement[];
  supplyCategories: SupplyCategory[];
  lowStockItems: InventoryItem[];
  totalValuation: number;
  loading: boolean;
  error: string | null;
  lastLoadedAt: string | null;
}

interface BootstrapPayload {
  settings: AppSettings;
  categories: ServiceCategory[];
  supplyCategories?: SupplyCategory[];
  services: PrintService[];
  inventory: InventoryItem[];
  suppliers?: SupplierRecord[];
  supplierDocuments?: SupplierDocument[];
  stockMovements: StockMovement[];
  customers: Customer[];
  transactions: Transaction[];
  printJobs: PrintJob[];
  expenses: ExpenseRecord[];
  shifts: CashierShift[];
  users: UserAccount[];
  quickUsers?: QuickUserInfo[];
  auditLogs: AuditLogEntry[];
  criticalAlertConfig?: CriticalAlertScheduleConfig;
  criticalAlertEvents?: CriticalAlertEvent[];
  criticalAlertSmtpConfigured?: boolean;
  serverTime: string;
}

interface AppContextValue {
  // Auth & shell
  authChecked: boolean;
  needsSetup: boolean;
  quickUsers: QuickUserInfo[];
  session: AuthSession | null;
  isLocked: boolean;
  setIsLocked: (locked: boolean) => void;
  activeModule: ModuleId;
  setActiveModule: (mod: ModuleId) => void;
  platformPreview: PlatformPreviewMode;
  setPlatformPreview: (mode: PlatformPreviewMode) => void;
  fullScreenCashier: boolean;
  setFullScreenCashier: (val: boolean) => void;
  helpToolkitOpen: boolean;
  setHelpToolkitOpen: (open: boolean) => void;
  toggleHelpToolkit: () => void;

  // Connectivity & Sync
  isOnline: boolean;
  isSyncing: boolean;
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  outbox: OfflineMutation[];
  offlineDbStatus: OfflineDbHealthSnapshot;
  syncError: string | null;
  lastSyncEvent: SyncCompletionEvent | null;
  dismissSyncEvent: () => void;
  refreshOfflineDbStatus: () => Promise<OfflineDbHealthSnapshot>;
  updateOutboxMutationPayload: (
    id: string,
    payload: unknown,
    options?: { regenerateMutationId?: boolean },
  ) => Promise<void>;
  retryOutboxMutation: (
    id: string,
    options?: { editedPayload?: unknown; regenerateMutationId?: boolean },
  ) => Promise<void>;
  dismissOutboxMutation: (id: string) => Promise<void>;
  syncNow: (options?: { includeConflicts?: boolean }) => Promise<void>;

  // Data stores
  loadingData: boolean;
  dataError: string | null;
  settings: AppSettings;
  categories: ServiceCategory[];
  supplyCategories: SupplyCategory[];
  services: PrintService[];
  inventory: InventoryItem[];
  suppliers: SupplierRecord[];
  supplierDocuments: SupplierDocument[];
  inventoryState: InventoryStateSlice;
  stockMovements: StockMovement[];
  customers: Customer[];
  transactions: Transaction[];
  printJobs: PrintJob[];
  expenses: ExpenseRecord[];
  shifts: CashierShift[];
  activeShift: CashierShift | null;
  users: UserAccount[];
  auditLogs: AuditLogEntry[];

  // Toasts & Notification Center
  toasts: ToastMessage[];
  notify: (text: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: string) => void;
  belowMinimumItems: InventoryItem[];
  hasSimultaneousThresholdBreach: boolean;
  supplyReorderAlerts: SupplyReorderAlertItem[];
  supplyMonitorEvaluation: InventoryMonitorEvaluation;
  runSupplyMonitorCheck: () => InventoryMonitorEvaluation;
  inventoryNotifications: InventoryAlertNotification[];
  acknowledgedAlertSignatures: string[];
  unreadNotificationCount: number;
  markNotificationRead: (signature: string) => void;
  markAllNotificationsRead: () => void;
  reorderModalOpen: boolean;
  reorderModalScope: ReorderRequestScope;
  openReorderRequestModal: (scope?: ReorderRequestScope) => void;
  closeReorderRequestModal: () => void;
  criticalAlertConfig: CriticalAlertScheduleConfig;
  criticalAlertEvents: CriticalAlertEvent[];
  activeCriticalSystemAlerts: CriticalAlertEvent[];
  criticalAlertSmtpConfigured: boolean;
  alertSettingsModalOpen: boolean;
  openAlertSettingsModal: () => void;
  closeAlertSettingsModal: () => void;
  refreshCriticalAlerts: () => Promise<void>;
  saveCriticalAlertConfig: (next: CriticalAlertScheduleConfig) => Promise<CriticalAlertScheduleConfig>;
  triggerCriticalAlertTest: (simulateOffHours?: boolean) => Promise<{
    triggeredEvents: CriticalAlertEvent[];
    skippedReason?: string;
  }>;
  acknowledgeCriticalAlert: (eventId: string) => Promise<void>;
  acknowledgeAllCriticalAlerts: () => Promise<void>;

  // Auth Actions
  refreshAuthStatus: () => Promise<void>;
  setupAdmin: (payload: {
    username: string;
    fullName: string;
    email: string;
    password: string;
    pin: string;
  }) => Promise<void>;
  loginWithPassword: (username: string, password: string) => Promise<void>;
  loginWithPin: (userId: string | null | undefined, pin: string, username?: string) => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (permission: PermissionKey) => boolean;
  canAccessModule: (moduleId: ModuleId) => boolean;
  createStaffAccount: (payload: {
    username: string;
    fullName: string;
    email?: string;
    role: UserAccount['role'];
    password: string;
    pin?: string;
    customPermissions?: UserCustomPermissions;
  }) => Promise<UserAccount>;
  updateStaffAccount: (
    userId: string,
    patch: {
      fullName?: string;
      email?: string;
      role?: UserAccount['role'];
      isActive?: boolean;
      newPassword?: string;
      newPin?: string | null;
      customPermissions?: UserCustomPermissions;
    },
  ) => Promise<UserAccount>;
  changeOwnCredentials: (payload: {
    currentPassword: string;
    newUsername?: string;
    newPassword?: string;
    newPin?: string | null;
  }) => Promise<UserAccount>;
  resetAllCredentials: (payload: {
    currentPassword: string;
    confirmPhrase: string;
  }) => Promise<void>;
  recoverAdminAccess: (payload: {
    recoveryKey: string;
    username: string;
    fullName: string;
    email?: string;
    password: string;
    pin?: string;
  }) => Promise<void>;

  // Domain Actions
  refreshBootstrap: () => Promise<void>;
  saveSettings: (next: AppSettings) => Promise<void>;
  setThemeMode: (mode: ThemeMode) => void;
  setDensity: (density: InterfaceDensity) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  updateBranding: (patch: Partial<BrandingConfig>) => void;
  updateTokens: (patch: Partial<DesignTokens>) => void;
  resetSettingsToDefaults: () => void;
  submitTransaction: (txn: Transaction) => Promise<{ transaction: Transaction; queuedOffline: boolean }>;
  deleteHeldOrder: (id: string) => Promise<void>;
  voidTransaction: (id: string, reason: string) => Promise<void>;
  refundTransaction: (id: string, reason: string) => Promise<void>;
  createCategory: (name: string) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  saveService: (service: Partial<PrintService> & { id?: string }) => Promise<PrintService>;
  duplicateService: (id: string, overrides?: Partial<PrintService>) => Promise<PrintService>;
  deleteService: (id: string) => Promise<void>;
  createPrintJob: (job: Partial<PrintJob>) => Promise<PrintJob>;
  updatePrintJob: (
    id: string,
    patch: {
      productionStatus?: PrintJob['productionStatus'];
      paymentStatus?: PrintJob['paymentStatus'];
      assignedOperator?: string;
      instructions?: string;
      depositAmount?: number;
      note?: string;
    },
  ) => Promise<void>;
  loadInventory: () => Promise<InventoryItem[]>;
  createInventoryItem: (item: Partial<InventoryItem>) => Promise<InventoryItem>;
  updateInventoryItem: (id: string, patch: Partial<InventoryItem>) => Promise<InventoryItem>;
  bulkUpdateInventoryItems: (payload: BulkInventoryUpdatePayload) => Promise<InventoryItem[]>;
  importSupplierMappings: (payload: SupplierCsvImportPayload) => Promise<InventoryItem[]>;
  saveSupplier: (payload: SupplierSavePayload) => Promise<SupplierRecord>;
  deleteSupplier: (id: string) => Promise<void>;
  uploadSupplierDocument: (payload: SupplierDocumentUploadPayload) => Promise<SupplierDocument>;
  deleteSupplierDocument: (id: string) => Promise<void>;
  recordSupplierOrder: (payload: RecordSupplierOrderPayload) => Promise<StockMovement[]>;
  deleteInventoryItem: (id: string) => Promise<void>;
  trackStockChange: (id: string, payload: StockAdjustmentPayload) => Promise<StockMovement>;
  adjustInventory: (
    id: string,
    payload: StockAdjustmentPayload,
  ) => Promise<StockMovement>;
  getInventoryItemById: (id: string) => InventoryItem | undefined;
  getItemStockMovements: (inventoryItemId: string) => StockMovement[];
  createCustomer: (customer: Partial<Customer>) => Promise<Customer>;
  collectCustomerBalance: (id: string, amount: number) => Promise<void>;
  createExpense: (expense: Partial<ExpenseRecord>) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  startShift: (openingCash: number) => Promise<void>;
  recordCashMovement: (shiftId: string, type: 'cash_in' | 'cash_out', amount: number, reason: string) => Promise<void>;
  closeShift: (shiftId: string, actualCash: number, reconciliationNote: string) => Promise<void>;
  seedDemo: () => Promise<void>;
  clearDemo: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    settings,
    hasLocalCustomizations,
    setSettingsState,
    updateBranding,
    updateTokens,
    setThemeMode,
    setDensity,
    setSidebarCollapsed,
    resetSettingsToDefaults,
  } = useAppState();

  const isOnline = useOnlineStatus();
  const [authChecked, setAuthChecked] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [quickUsers, setQuickUsers] = useState<QuickUserInfo[]>([]);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isLocked, setIsLocked] = useState(false);

  const [activeModule, setActiveModule] = useState<ModuleId>('pos');
  const [platformPreview, setPlatformPreview] = useState<PlatformPreviewMode>('auto');
  const [fullScreenCashier, setFullScreenCashier] = useState(false);
  const [helpToolkitOpen, setHelpToolkitOpen] = useState(false);
  const toggleHelpToolkit = useCallback(() => {
    setHelpToolkitOpen((prev) => !prev);
  }, []);

  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [supplyCategories, setSupplyCategories] = useState<SupplyCategory[]>(
    DEFAULT_SUPPLY_CATEGORIES,
  );
  const [services, setServices] = useState<PrintService[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [supplierDocuments, setSupplierDocuments] = useState<SupplierDocument[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [inventoryLastLoadedAt, setInventoryLastLoadedAt] = useState<string | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [printJobs, setPrintJobs] = useState<PrintJob[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [shifts, setShifts] = useState<CashierShift[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [outbox, setOutbox] = useState<OfflineMutation[]>([]);
  const outboxRef = useRef<OfflineMutation[]>([]);
  outboxRef.current = outbox;
  const [isSyncing, setIsSyncing] = useState(false);
  const isSyncingRef = useRef(false);
  const lastAutoSyncKeyRef = useRef('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [offlineDbStatus, setOfflineDbStatus] = useState<OfflineDbHealthSnapshot>(
    INITIAL_OFFLINE_DB_STATUS,
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncEvent, setLastSyncEvent] = useState<SyncCompletionEvent | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [acknowledgedAlertSignatures, setAcknowledgedAlertSignatures] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('printshop_ack_alerts');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string') : [];
    } catch {
      return [];
    }
  });
  const [reorderModalOpen, setReorderModalOpen] = useState(false);
  const [reorderModalScope, setReorderModalScope] = useState<ReorderRequestScope>('below_minimum');
  const [criticalAlertConfig, setCriticalAlertConfig] = useState<CriticalAlertScheduleConfig>(
    DEFAULT_CRITICAL_ALERT_CONFIG,
  );
  const [criticalAlertEvents, setCriticalAlertEvents] = useState<CriticalAlertEvent[]>([]);
  const [criticalAlertSmtpConfigured, setCriticalAlertSmtpConfigured] = useState(false);
  const [alertSettingsModalOpen, setAlertSettingsModalOpen] = useState(false);
  const prevBreachSignatureRef = useRef<string | null>(null);
  const [supplyMonitorEvaluation, setSupplyMonitorEvaluation] = useState<InventoryMonitorEvaluation>(
    () => evaluateCriticalSupplyThresholds([]),
  );
  const inventoryRef = useRef<InventoryItem[]>(inventory);
  inventoryRef.current = inventory;

  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const applyBootstrapData = useCallback(
    (data: BootstrapPayload, outboxSnapshot?: OfflineMutation[]) => {
      const serverTs = Date.parse(data.settings?.updatedAt || '') || 0;
      const localTs = Date.parse(settings.updatedAt || '') || 0;
      if (data.settings && (!hasLocalCustomizations || serverTs > localTs)) {
        setSettingsState((prev) => ({
          ...data.settings,
          shellPreferences: data.settings.shellPreferences ?? prev.shellPreferences,
        }));
      }
      setCategories(Array.isArray(data.categories) ? data.categories : []);
      if (Array.isArray(data.supplyCategories) && data.supplyCategories.length > 0) {
        setSupplyCategories(data.supplyCategories);
      }
      setServices(Array.isArray(data.services) ? data.services : []);
      setInventory(
        (Array.isArray(data.inventory) ? data.inventory : []).map((item) =>
          normalizeInventoryItem(item),
        ),
      );
      setSuppliers(
        (Array.isArray(data.suppliers) ? data.suppliers : []).map((sup) =>
          normalizeSupplierRecord(sup),
        ),
      );
      setSupplierDocuments(Array.isArray(data.supplierDocuments) ? data.supplierDocuments : []);
      setStockMovements(
        (Array.isArray(data.stockMovements) ? data.stockMovements : []).map((mov) =>
          normalizeStockMovement(mov),
        ),
      );
      setInventoryLastLoadedAt(data.serverTime || new Date().toISOString());
      setInventoryError(null);
      setCustomers(Array.isArray(data.customers) ? data.customers : []);
      const serverTxns = Array.isArray(data.transactions) ? data.transactions : [];
      const seenMutationIds = new Set(serverTxns.map((t) => t.clientMutationId).filter(Boolean));
      const queuedOfflineTxns = (outboxSnapshot ?? outboxRef.current)
        .filter((m) => m.type === 'CREATE_TRANSACTION' && m.payload && typeof m.payload === 'object')
        .map((m) => ({
          ...(m.payload as Transaction),
          syncStatus: (m.status === 'conflict' || m.status === 'failed'
            ? 'conflict'
            : 'pending_sync') as Transaction['syncStatus'],
        }))
        .filter((t) => t.clientMutationId && !seenMutationIds.has(t.clientMutationId));
      setTransactions([...queuedOfflineTxns, ...serverTxns]);
      setPrintJobs(Array.isArray(data.printJobs) ? data.printJobs : []);
      setExpenses(Array.isArray(data.expenses) ? data.expenses : []);
      setShifts(Array.isArray(data.shifts) ? data.shifts : []);
      const safeUsers = Array.isArray(data.users) ? data.users : [];
      setUsers(safeUsers);
      const nextQuickUsers = Array.isArray(data.quickUsers)
        ? data.quickUsers
        : safeUsers
            .filter((u) => u.isActive)
            .map((u) => ({
              id: u.id,
              username: u.username,
              fullName: u.fullName,
              role: u.role,
              hasPin: u.hasPin,
            }));
      setQuickUsers(nextQuickUsers);
      setAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);
      if (data.criticalAlertConfig) {
        setCriticalAlertConfig(normalizeCriticalAlertConfig(data.criticalAlertConfig));
      }
      if (Array.isArray(data.criticalAlertEvents)) {
        setCriticalAlertEvents(data.criticalAlertEvents);
      }
      if (typeof data.criticalAlertSmtpConfigured === 'boolean') {
        setCriticalAlertSmtpConfigured(data.criticalAlertSmtpConfigured);
      }
    },
    [hasLocalCustomizations, setSettingsState, settings.updatedAt],
  );

  const refreshOfflineDbStatus = useCallback(async () => {
    const status = await getOfflineDbStatus();
    setOfflineDbStatus(status);
    return status;
  }, []);

  const dismissSyncEvent = useCallback(() => {
    setLastSyncEvent(null);
  }, []);

  const dismissOutboxMutation = useCallback(
    async (id: string) => {
      const currentQueue = await getOutboxMutations();
      const target = currentQueue.find((m) => m.id === id);
      await removeOutboxMutation(id);
      if (target?.type === 'CREATE_TRANSACTION') {
        setTransactions((prev) =>
          prev.filter(
            (txn) =>
              !(
                txn.clientMutationId === target.clientMutationId &&
                (txn.syncStatus === 'pending_sync' || txn.syncStatus === 'conflict')
              ),
          ),
        );
      }
      const remaining = await getOutboxMutations();
      setOutbox(remaining);
      if (!remaining.some((m) => m.status === 'conflict' || m.status === 'failed')) {
        setSyncError(null);
      }
      if (target) {
        void appendDiagnosticLog({
          level: 'info',
          category: 'sync',
          message: `Discarded queued ${target.type} (${target.clientMutationId}) to retain server state.`,
        });
      }
      await refreshOfflineDbStatus();
    },
    [refreshOfflineDbStatus],
  );

  const updateOutboxMutationPayload = useCallback(
    async (
      id: string,
      payload: unknown,
      options?: { regenerateMutationId?: boolean },
    ) => {
      const currentQueue = await getOutboxMutations();
      const target = currentQueue.find((m) => m.id === id);
      if (!target) return;

      const nextClientMutationId = options?.regenerateMutationId
        ? generateFreshMutationId(target.type === 'CREATE_TRANSACTION' ? 'txn' : 'mut')
        : target.clientMutationId;

      let normalizedPayload = payload;
      if (
        target.type === 'CREATE_TRANSACTION' &&
        payload &&
        typeof payload === 'object' &&
        !Array.isArray(payload)
      ) {
        normalizedPayload = {
          ...(payload as Transaction),
          clientMutationId: nextClientMutationId,
          syncStatus: 'pending_sync' as const,
        };
      }

      await updateOutboxMutation({
        ...target,
        clientMutationId: nextClientMutationId,
        payload: normalizedPayload,
        status: 'pending',
        errorMessage: undefined,
      });

      if (target.type === 'CREATE_TRANSACTION' && normalizedPayload && typeof normalizedPayload === 'object') {
        const nextTxn = normalizedPayload as Transaction;
        setTransactions((prev) =>
          prev.map((txn) =>
            txn.clientMutationId === target.clientMutationId || txn.id === nextTxn.id
              ? { ...nextTxn, syncStatus: 'pending_sync' }
              : txn,
          ),
        );
      }

      const updatedQueue = await getOutboxMutations();
      setOutbox(updatedQueue);
      if (!updatedQueue.some((m) => m.status === 'conflict' || m.status === 'failed')) {
        setSyncError(null);
      }
      await refreshOfflineDbStatus();
    },
    [refreshOfflineDbStatus],
  );

  const refreshBootstrap = useCallback(async () => {
    setLoadingData(true);
    setDataError(null);
    const currentOutbox = await getOutboxMutations();
    try {
      const data = await apiRequest<BootstrapPayload>('/api/bootstrap');
      applyBootstrapData(data, currentOutbox);
      setLastSyncedAt(data.serverTime || new Date().toISOString());
      await saveOfflineSnapshot('bootstrap', data);
      await refreshOfflineDbStatus();
    } catch (err) {
      const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
      if (cached) {
        applyBootstrapData(cached, currentOutbox);
        setLastSyncedAt((prev) => prev || cached.serverTime || null);
        await refreshOfflineDbStatus();
        notify('Working from cached offline store data.', 'info');
      } else {
        setDataError(err instanceof Error ? err.message : 'Unable to load store records.');
      }
    } finally {
      setLoadingData(false);
    }
  }, [applyBootstrapData, notify, refreshOfflineDbStatus]);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await apiRequest<{ needsSetup?: boolean; quickUsers?: QuickUserInfo[] }>(
        '/api/auth/status',
      );
      setNeedsSetup(Boolean(status?.needsSetup));
      setQuickUsers(Array.isArray(status?.quickUsers) ? status.quickUsers : []);
    } catch {
      setQuickUsers([]);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    void refreshAuthStatus();
    void getOutboxMutations().then(setOutbox);
    void refreshOfflineDbStatus();
    return subscribeOfflineDbChanges(() => {
      void getOutboxMutations().then(setOutbox);
      void refreshOfflineDbStatus();
    });
  }, [refreshAuthStatus, refreshOfflineDbStatus]);

  const syncNow = useCallback(
    async (options?: { includeConflicts?: boolean }) => {
      if (!session || !isOnline || isSyncingRef.current) return;
      const includeConflicts = options?.includeConflicts ?? true;
      const queue = await getOutboxMutations();
      if (queue.length === 0) {
        setSyncError(null);
        await refreshBootstrap();
        return;
      }

      const targetQueue = includeConflicts
        ? queue
        : queue.filter((m) => m.status === 'pending' || m.status === 'syncing');

      if (targetQueue.length === 0) return;

      isSyncingRef.current = true;
      setIsSyncing(true);
      setSyncError(null);
      try {
        const res = await apiRequest<{
          results: Array<{ clientMutationId: string; status: string; error?: string }>;
          syncedAt: string;
        }>('/api/sync/batch', {
          method: 'POST',
          body: JSON.stringify({ mutations: targetQueue }),
        });

        const appliedMutations: OfflineMutation[] = [];
        const conflictedMutationErrors = new Map<string, string>();
        let conflictCount = 0;
        for (const item of res.results) {
          const mut = targetQueue.find((q) => q.clientMutationId === item.clientMutationId);
          if (!mut) continue;
          if (item.status === 'applied' || item.status === 'duplicate') {
            await removeOutboxMutation(mut.id);
            appliedMutations.push(mut);
          } else {
            conflictCount += 1;
            const errMsg = item.error || 'Sync conflict';
            conflictedMutationErrors.set(mut.clientMutationId, errMsg);
            await updateOutboxMutation({
              ...mut,
              status: 'conflict',
              retryCount: mut.retryCount + 1,
              errorMessage: errMsg,
            });
            void appendDiagnosticLog({
              level: 'warn',
              category: 'sync',
              message: `Sync conflict on ${mut.type} (${mut.clientMutationId}): ${errMsg}`,
            });
          }
        }
        if (conflictedMutationErrors.size > 0) {
          setTransactions((prev) =>
            prev.map((txn) =>
              conflictedMutationErrors.has(txn.clientMutationId)
                ? { ...txn, syncStatus: 'conflict' }
                : txn,
            ),
          );
        }
        const remaining = await getOutboxMutations();
        setOutbox(remaining);
        setLastSyncedAt(res.syncedAt);
        await refreshOfflineDbStatus();

        if (appliedMutations.length > 0) {
          const summary = formatSyncedMutationsSummary(appliedMutations);
          setLastSyncEvent({
            count: appliedMutations.length,
            syncedAt: res.syncedAt,
            summary,
          });
          notify(
            `Synchronized ${appliedMutations.length} pending local change(s) (${summary}) with the server.`,
            'success',
          );
        }
        if (conflictCount > 0) {
          setSyncError(`${conflictCount} queued change(s) could not be synchronized.`);
        }
        await refreshBootstrap();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Batch sync failed';
        setSyncError(message);
        void appendDiagnosticLog({
          level: 'warn',
          category: 'sync',
          message,
        });
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [isOnline, notify, refreshBootstrap, refreshOfflineDbStatus, session],
  );

  const retryOutboxMutation = useCallback(
    async (
      id: string,
      options?: { editedPayload?: unknown; regenerateMutationId?: boolean },
    ) => {
      const currentQueue = await getOutboxMutations();
      const target = currentQueue.find((m) => m.id === id);
      if (!target) return;

      await updateOutboxMutationPayload(
        id,
        options?.editedPayload !== undefined ? options.editedPayload : target.payload,
        { regenerateMutationId: options?.regenerateMutationId },
      );

      if (isOnline && session) {
        await syncNow({ includeConflicts: false });
      } else {
        notify('Updated local queue item. Will sync when online.', 'info');
      }
    },
    [isOnline, notify, session, syncNow, updateOutboxMutationPayload],
  );

  useEffect(() => {
    if (!isOnline) {
      lastAutoSyncKeyRef.current = '';
      return;
    }
    const pendingMutations = outbox.filter(
      (m) => m.status === 'pending' || m.status === 'syncing',
    );
    if (!session || pendingMutations.length === 0) return;

    const autoSyncKey = `${session.user.id}:${pendingMutations.map((m) => m.id).join(',')}`;
    if (lastAutoSyncKeyRef.current === autoSyncKey) return;
    lastAutoSyncKeyRef.current = autoSyncKey;

    void syncNow({ includeConflicts: false });
  }, [isOnline, outbox, session, syncNow]);

  const completeSignIn = useCallback(
    async (authSession: AuthSession) => {
      setMemoryToken(authSession.token);
      setSession(authSession);
      setIsLocked(false);
      setNeedsSetup(false);
      await refreshBootstrap();
      const targetMod = authSession.user.preferredLandingModule || settings.defaultLandingModule || 'pos';
      if (checkCanAccessModule(authSession.user, settings, targetMod)) {
        setActiveModule(targetMod);
      } else {
        const fallbackMod =
          settings.moduleOrder.find((m) => checkCanAccessModule(authSession.user, settings, m)) || 'pos';
        setActiveModule(fallbackMod);
      }
    },
    [refreshBootstrap, settings],
  );

  const setupAdmin = async (payload: {
    username: string;
    fullName: string;
    email: string;
    password: string;
    pin: string;
  }) => {
    const dev = getDeviceDescriptor();
    const res = await apiRequest<AuthSession>('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify({ ...payload, ...dev }),
    });
    await completeSignIn(res);
    notify('Administrator account created and signed in.', 'success');
  };

  const loginWithPassword = async (username: string, password: string) => {
    const dev = getDeviceDescriptor();
    const res = await apiRequest<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, ...dev }),
    });
    await completeSignIn(res);
    notify(`Signed in as ${res.user.fullName}.`, 'success');
  };

  const loginWithPin = async (
    userId: string | null | undefined,
    pin: string,
    username?: string,
  ) => {
    const dev = getDeviceDescriptor();
    const trimmedUsername = typeof username === 'string' ? username.trim() : '';
    const res = await apiRequest<AuthSession>('/api/auth/pin-login', {
      method: 'POST',
      body: JSON.stringify({
        userId: userId || undefined,
        username: trimmedUsername || undefined,
        pin,
        ...dev,
      }),
    });
    await completeSignIn(res);
    notify(`Signed in as ${res.user.fullName}.`, 'success');
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on sign-out
    }
    setMemoryToken('');
    setSession(null);
    setIsLocked(false);
    setQuickUsers([]);
    setUsers([]);
    setCustomers([]);
    setTransactions([]);
    setPrintJobs([]);
    setExpenses([]);
    setShifts([]);
    setAuditLogs([]);
    setSuppliers([]);
    setSupplierDocuments([]);
    setStockMovements([]);
    setCriticalAlertEvents([]);
    await removeOfflineSnapshot('bootstrap');
    await refreshOfflineDbStatus();
    await refreshAuthStatus();
  };

  const hasPermission = useCallback(
    (permission: PermissionKey): boolean => {
      return checkHasPermission(session?.user, settings, permission);
    },
    [session?.user, settings],
  );

  const canAccessModule = useCallback(
    (moduleId: ModuleId): boolean => {
      return checkCanAccessModule(session?.user, settings, moduleId);
    },
    [session?.user, settings],
  );

  useEffect(() => {
    if (!session?.user) return;
    if (!checkCanAccessModule(session.user, settings, activeModule)) {
      const nextMod =
        settings.moduleOrder.find((m) => checkCanAccessModule(session.user, settings, m)) || 'pos';
      setActiveModule(nextMod);
    }
  }, [activeModule, session?.user, settings]);

  const createStaffAccount = async (payload: {
    username: string;
    fullName: string;
    email?: string;
    role: UserAccount['role'];
    password: string;
    pin?: string;
    customPermissions?: UserCustomPermissions;
  }) => {
    const created = await apiRequest<UserAccount>('/api/auth/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await Promise.all([refreshBootstrap(), refreshAuthStatus()]);
    notify(`Staff account ${created.fullName} created.`, 'success');
    return created;
  };

  const updateStaffAccount = async (
    userId: string,
    patch: {
      fullName?: string;
      email?: string;
      role?: UserAccount['role'];
      isActive?: boolean;
      newPassword?: string;
      newPin?: string | null;
      customPermissions?: UserCustomPermissions;
    },
  ) => {
    const updated = await apiRequest<UserAccount>(`/api/auth/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (session?.user.id === updated.id) {
      setSession((prev) => (prev ? { ...prev, user: updated } : prev));
    }
    await Promise.all([refreshBootstrap(), refreshAuthStatus()]);
    notify(`Updated staff profile for ${updated.fullName}.`, 'success');
    return updated;
  };

  const changeOwnCredentials = async (payload: {
    currentPassword: string;
    newUsername?: string;
    newPassword?: string;
    newPin?: string | null;
  }) => {
    const updated = await apiRequest<UserAccount>('/api/auth/change-credentials', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setSession((prev) => (prev ? { ...prev, user: updated } : prev));
    await Promise.all([refreshBootstrap(), refreshAuthStatus()]);
    notify('Your login credentials have been updated.', 'success');
    return updated;
  };

  const resetAllCredentials = async (payload: {
    currentPassword: string;
    confirmPhrase: string;
  }) => {
    await apiRequest<{ ok: boolean; needsSetup: boolean }>('/api/auth/reset-credentials', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setMemoryToken('');
    setSession(null);
    setIsLocked(false);
    setQuickUsers([]);
    setUsers([]);
    setAuditLogs([]);
    await removeOfflineSnapshot('bootstrap');
    await refreshOfflineDbStatus();
    setNeedsSetup(true);
    await refreshAuthStatus();
    notify('Store login credentials reset. Set up a new admin account.', 'info');
  };

  const recoverAdminAccess = async (payload: {
    recoveryKey: string;
    username: string;
    fullName: string;
    email?: string;
    password: string;
    pin?: string;
  }) => {
    const dev = getDeviceDescriptor();
    const res = await apiRequest<AuthSession>('/api/auth/recover-admin', {
      method: 'POST',
      body: JSON.stringify({ ...payload, ...dev }),
    });
    await completeSignIn(res);
    notify(`Recovered admin access for ${res.user.fullName}.`, 'success');
  };

  const saveSettings = async (next: AppSettings) => {
    const stamped: AppSettings = {
      ...next,
      updatedAt: new Date().toISOString(),
    };
    const persisted = setSettingsState(stamped);

    const canSyncServer =
      isOnline &&
      session &&
      checkHasPermission(session.user, settings, 'manage_settings');

    if (canSyncServer) {
      try {
        const updated = await apiRequest<AppSettings>('/api/settings', {
          method: 'PUT',
          body: JSON.stringify(persisted),
        });
        setSettingsState(updated);
        notify('Settings saved and synced.', 'success');
        return;
      } catch (err) {
        if (!isNetworkError(err)) {
          throw err;
        }
        notify('Settings saved locally (offline).', 'info');
        return;
      }
    }

    notify('Preferences saved locally on this device.', 'success');
  };

  const submitTransaction = async (txn: Transaction) => {
    if (!isOnline) {
      const offlineTxn: Transaction = { ...txn, syncStatus: 'pending_sync' };
      const mut: OfflineMutation = {
        id: generateFreshMutationId('mut'),
        clientMutationId: txn.clientMutationId,
        type: 'CREATE_TRANSACTION',
        endpoint: '/api/transactions',
        method: 'POST',
        payload: offlineTxn,
        status: 'pending',
        retryCount: 0,
        createdAt: new Date().toISOString(),
      };
      await enqueueOfflineMutation(mut);
      setOutbox(await getOutboxMutations());
      setTransactions((prev) => [offlineTxn, ...prev]);
      if (offlineTxn.type === 'sale' && offlineTxn.customerId) {
        const redeemed = Math.max(0, Math.floor(offlineTxn.loyaltyPointsRedeemed ?? 0));
        const earned = Math.max(0, Math.floor(offlineTxn.loyaltyPointsEarned ?? 0));
        setCustomers((prev) =>
          prev.map((c) =>
            c.id === offlineTxn.customerId
              ? {
                  ...c,
                  loyaltyPoints: Math.max(0, c.loyaltyPoints - redeemed + earned),
                  totalSpent: Number((c.totalSpent + offlineTxn.amountPaid).toFixed(2)),
                  outstandingBalance: Number((c.outstandingBalance + offlineTxn.balanceDue).toFixed(2)),
                }
              : c,
          ),
        );
      }
      notify('Offline mode: transaction queued safely for sync.', 'info');
      return { transaction: offlineTxn, queuedOffline: true };
    }

    try {
      const res = await apiRequest<{ transaction: Transaction; duplicate: boolean }>(
        '/api/transactions',
        {
          method: 'POST',
          body: JSON.stringify(txn),
        },
      );
      await refreshBootstrap();
      return { transaction: res.transaction, queuedOffline: false };
    } catch (err) {
      // Fallback to offline queue if network drops mid-checkout
      if (isNetworkError(err)) {
        const offlineTxn: Transaction = { ...txn, syncStatus: 'pending_sync' };
        const mut: OfflineMutation = {
          id: generateFreshMutationId('mut'),
          clientMutationId: txn.clientMutationId,
          type: 'CREATE_TRANSACTION',
          endpoint: '/api/transactions',
          method: 'POST',
          payload: offlineTxn,
          status: 'pending',
          retryCount: 0,
          createdAt: new Date().toISOString(),
        };
        await enqueueOfflineMutation(mut);
        setOutbox(await getOutboxMutations());
        setTransactions((prev) => [offlineTxn, ...prev]);
        if (offlineTxn.type === 'sale' && offlineTxn.customerId) {
          const redeemed = Math.max(0, Math.floor(offlineTxn.loyaltyPointsRedeemed ?? 0));
          const earned = Math.max(0, Math.floor(offlineTxn.loyaltyPointsEarned ?? 0));
          setCustomers((prev) =>
            prev.map((c) =>
              c.id === offlineTxn.customerId
                ? {
                    ...c,
                    loyaltyPoints: Math.max(0, c.loyaltyPoints - redeemed + earned),
                    totalSpent: Number((c.totalSpent + offlineTxn.amountPaid).toFixed(2)),
                    outstandingBalance: Number((c.outstandingBalance + offlineTxn.balanceDue).toFixed(2)),
                  }
                : c,
            ),
          );
        }
        notify('Connection lost: transaction queued for automatic sync.', 'info');
        return { transaction: offlineTxn, queuedOffline: true };
      }
      throw err;
    }
  };

  const deleteHeldOrder = async (id: string) => {
    await apiRequest(`/api/transactions/${id}/held`, { method: 'DELETE' });
    setTransactions((prev) => prev.filter((t) => t.id !== id));
  };

  const voidTransaction = async (id: string, reason: string) => {
    const updated = await apiRequest<Transaction>(`/api/transactions/${id}/void`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    await refreshBootstrap();
    setTransactions((prev) => prev.map((t) => (t.id === id ? updated : t)));
    notify('Transaction voided.', 'info');
  };

  const refundTransaction = async (id: string, reason: string) => {
    const updated = await apiRequest<Transaction>(`/api/transactions/${id}/refund`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    await refreshBootstrap();
    setTransactions((prev) => prev.map((t) => (t.id === id ? updated : t)));
    notify('Refund recorded.', 'info');
  };

  const createCategory = async (name: string) => {
    const cat = await apiRequest<ServiceCategory>('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ name, sortOrder: categories.length + 1 }),
    });
    setCategories((prev) => [...prev, cat]);
    notify(`Category "${name}" added.`, 'success');
  };

  const deleteCategory = async (id: string) => {
    await apiRequest(`/api/categories/${id}`, { method: 'DELETE' });
    setCategories((prev) => prev.filter((c) => c.id !== id));
  };

  const saveService = async (service: Partial<PrintService> & { id?: string }) => {
    const saved = service.id
      ? await apiRequest<PrintService>(`/api/services/${service.id}`, {
          method: 'PUT',
          body: JSON.stringify(service),
        })
      : await apiRequest<PrintService>('/api/services', {
          method: 'POST',
          body: JSON.stringify(service),
        });
    await refreshBootstrap();
    notify(`Service "${saved.name}" saved.`, 'success');
    return saved;
  };

  const duplicateService = async (id: string, overrides?: Partial<PrintService>) => {
    const cloned = await apiRequest<PrintService>(`/api/services/${id}/duplicate`, {
      method: 'POST',
      body: JSON.stringify(overrides || {}),
    });
    await refreshBootstrap();
    notify(`Cloned service "${cloned.name}".`, 'success');
    return cloned;
  };

  const deleteService = async (id: string) => {
    await apiRequest(`/api/services/${id}`, { method: 'DELETE' });
    setServices((prev) => prev.filter((s) => s.id !== id));
    notify('Service deleted.', 'info');
  };

  const createPrintJob = async (job: Partial<PrintJob>) => {
    const created = await apiRequest<PrintJob>('/api/print-jobs', {
      method: 'POST',
      body: JSON.stringify(job),
    });
    setPrintJobs((prev) => [created, ...prev]);
    notify(`Job Order ${created.jobOrderNumber} created.`, 'success');
    return created;
  };

  const updatePrintJob = async (
    id: string,
    patch: {
      productionStatus?: PrintJob['productionStatus'];
      paymentStatus?: PrintJob['paymentStatus'];
      assignedOperator?: string;
      instructions?: string;
      depositAmount?: number;
      note?: string;
    },
  ) => {
    const updated = await apiRequest<PrintJob>(`/api/print-jobs/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setPrintJobs((prev) => prev.map((j) => (j.id === id ? updated : j)));
    notify('Print job updated.', 'success');
  };

  const loadInventory = useCallback(async (): Promise<InventoryItem[]> => {
    setInventoryLoading(true);
    setInventoryError(null);
    try {
      const data = await apiRequest<{
        items: InventoryItem[];
        stockMovements: StockMovement[];
        supplyCategories?: SupplyCategory[];
        serverTime: string;
      }>('/api/inventory');

      const normalizedItems = (data.items || []).map((item) => normalizeInventoryItem(item));
      const normalizedMovements = (data.stockMovements || []).map((mov) =>
        normalizeStockMovement(mov),
      );
      setInventory(normalizedItems);
      setStockMovements(normalizedMovements);
      if (Array.isArray(data.supplyCategories) && data.supplyCategories.length > 0) {
        setSupplyCategories(data.supplyCategories);
      }
      setInventoryLastLoadedAt(data.serverTime || new Date().toISOString());

      const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
      if (cached) {
        await saveOfflineSnapshot('bootstrap', {
          ...cached,
          inventory: normalizedItems,
          stockMovements: normalizedMovements,
          supplyCategories: data.supplyCategories ?? cached.supplyCategories,
        });
      }
      return normalizedItems;
    } catch (err) {
      const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
      if (cached?.inventory) {
        const normalizedItems = cached.inventory.map((item) => normalizeInventoryItem(item));
        const normalizedMovements = (cached.stockMovements || []).map((mov) =>
          normalizeStockMovement(mov),
        );
        setInventory(normalizedItems);
        setStockMovements(normalizedMovements);
        return normalizedItems;
      }
      const message = err instanceof Error ? err.message : 'Unable to load inventory records.';
      setInventoryError(message);
      throw err;
    } finally {
      setInventoryLoading(false);
    }
  }, []);

  const createInventoryItem = async (item: Partial<InventoryItem>): Promise<InventoryItem> => {
    const validation = validateInventoryItemInput(item);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
    const created = await apiRequest<InventoryItem>('/api/inventory', {
      method: 'POST',
      body: JSON.stringify(item),
    });
    const normalized = normalizeInventoryItem(created);
    setInventory((prev) =>
      [...prev, normalized].sort((a, b) => a.name.localeCompare(b.name)),
    );
    if (normalized.quantityOnHand > 0) {
      await loadInventory();
    }
    notify(`Added "${normalized.name}" to inventory.`, 'success');
    return normalized;
  };

  const updateInventoryItem = async (
    id: string,
    patch: Partial<InventoryItem>,
  ): Promise<InventoryItem> => {
    const updated = await apiRequest<InventoryItem>(`/api/inventory/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    const normalized = normalizeInventoryItem(updated);
    setInventory((prev) => prev.map((item) => (item.id === id ? normalized : item)));
    notify(`Updated "${normalized.name}".`, 'success');
    return normalized;
  };

  const bulkUpdateInventoryItems = async (
    payload: BulkInventoryUpdatePayload,
  ): Promise<InventoryItem[]> => {
    const res = await apiRequest<{ items: InventoryItem[]; updatedCount: number }>(
      '/api/inventory/bulk',
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
    const normalizedList = (res.items || []).map((item) => normalizeInventoryItem(item));
    const updatedMap = new Map(normalizedList.map((item) => [item.id, item]));
    const nextItems = inventory.map((item) => updatedMap.get(item.id) ?? item);
    setInventory(nextItems);

    const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
    if (cached) {
      await saveOfflineSnapshot('bootstrap', {
        ...cached,
        inventory: nextItems,
      });
    }

    notify(`Updated ${normalizedList.length} inventory item(s).`, 'success');
    return normalizedList;
  };

  const importSupplierMappings = async (
    payload: SupplierCsvImportPayload,
  ): Promise<InventoryItem[]> => {
    const res = await apiRequest<{ items: InventoryItem[]; updatedCount: number }>(
      '/api/inventory/supplier-import',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    const normalizedList = (res.items || []).map((item) => normalizeInventoryItem(item));
    const updatedMap = new Map(normalizedList.map((item) => [item.id, item]));
    const nextItems = inventory.map((item) => updatedMap.get(item.id) ?? item);
    setInventory(nextItems);

    const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
    if (cached) {
      await saveOfflineSnapshot('bootstrap', {
        ...cached,
        inventory: nextItems,
      });
    }

    notify(`Mapped suppliers to ${normalizedList.length} inventory item(s).`, 'success');
    return normalizedList;
  };

  const saveSupplier = async (
    payload: SupplierSavePayload,
  ): Promise<SupplierRecord> => {
    const res = payload.id
      ? await apiRequest<{ supplier: SupplierRecord; syncedItemsCount?: number }>(
          `/api/suppliers/${payload.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          },
        )
      : await apiRequest<{ supplier: SupplierRecord; syncedItemsCount?: number }>(
          '/api/suppliers',
          {
            method: 'POST',
            body: JSON.stringify(payload),
          },
        );

    const normalizedSupplier = normalizeSupplierRecord(res.supplier);
    setSuppliers((prev) => {
      const exists = prev.some((s) => s.id === normalizedSupplier.id);
      const next = exists
        ? prev.map((s) => (s.id === normalizedSupplier.id ? normalizedSupplier : s))
        : [...prev, normalizedSupplier];
      return next.sort((a, b) => a.name.localeCompare(b.name));
    });

    if (
      payload.id &&
      payload.previousName &&
      payload.previousName.trim().toLowerCase() !== normalizedSupplier.name.toLowerCase()
    ) {
      const prevLower = payload.previousName.trim().toLowerCase();
      setSupplierDocuments((prev) =>
        prev.map((doc) =>
          doc.supplierId === normalizedSupplier.id ||
          doc.supplierName.trim().toLowerCase() === prevLower
            ? {
                ...doc,
                supplierId: normalizedSupplier.id,
                supplierName: normalizedSupplier.name,
              }
            : doc,
        ),
      );
    }

    if (res.syncedItemsCount && res.syncedItemsCount > 0) {
      await loadInventory();
    } else {
      const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
      if (cached) {
        const prevList = cached.suppliers ?? [];
        const exists = prevList.some((s) => s.id === normalizedSupplier.id);
        const nextList = exists
          ? prevList.map((s) => (s.id === normalizedSupplier.id ? normalizedSupplier : s))
          : [...prevList, normalizedSupplier];
        await saveOfflineSnapshot('bootstrap', {
          ...cached,
          suppliers: nextList,
        });
      }
    }

    notify(
      res.syncedItemsCount && res.syncedItemsCount > 0
        ? `Saved supplier "${normalizedSupplier.name}" and synced ${res.syncedItemsCount} item(s).`
        : `Saved supplier "${normalizedSupplier.name}".`,
      'success',
    );
    return normalizedSupplier;
  };

  const deleteSupplier = async (id: string): Promise<void> => {
    const target = suppliers.find((s) => s.id === id);
    await apiRequest<{ ok: boolean; id: string }>(`/api/suppliers/${id}`, {
      method: 'DELETE',
    });
    const nextSuppliers = suppliers.filter((s) => s.id !== id);
    setSuppliers(nextSuppliers);

    const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
    if (cached) {
      await saveOfflineSnapshot('bootstrap', {
        ...cached,
        suppliers: nextSuppliers,
      });
    }
    notify(
      target ? `Removed supplier "${target.name}" from directory.` : 'Supplier removed.',
      'info',
    );
  };

  const uploadSupplierDocument = async (
    payload: SupplierDocumentUploadPayload,
  ): Promise<SupplierDocument> => {
    const res = await apiRequest<{ document: SupplierDocument }>(
      '/api/suppliers/documents',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    const nextDocs = [res.document, ...supplierDocuments];
    setSupplierDocuments(nextDocs);

    const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
    if (cached) {
      await saveOfflineSnapshot('bootstrap', {
        ...cached,
        supplierDocuments: nextDocs,
      });
    }
    notify(`Attached "${res.document.title}" to ${res.document.supplierName}.`, 'success');
    return res.document;
  };

  const deleteSupplierDocument = async (id: string): Promise<void> => {
    const target = supplierDocuments.find((d) => d.id === id);
    await apiRequest<{ ok: boolean; id: string }>(`/api/suppliers/documents/${id}`, {
      method: 'DELETE',
    });
    const nextDocs = supplierDocuments.filter((d) => d.id !== id);
    setSupplierDocuments(nextDocs);

    const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
    if (cached) {
      await saveOfflineSnapshot('bootstrap', {
        ...cached,
        supplierDocuments: nextDocs,
      });
    }
    notify(
      target ? `Removed document "${target.title}".` : 'Supplier document removed.',
      'info',
    );
  };

  const recordSupplierOrder = async (
    payload: RecordSupplierOrderPayload,
  ): Promise<StockMovement[]> => {
    const res = await apiRequest<{
      reference: string;
      supplierName: string;
      movements: StockMovement[];
      items: InventoryItem[];
    }>('/api/suppliers/record-order', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const normalizedMovements = (res.movements || []).map((m) => normalizeStockMovement(m));
    const updatedItemMap = new Map(
      (res.items || []).map((item) => {
        const norm = normalizeInventoryItem(item);
        return [norm.id, norm];
      }),
    );

    const nextItems = inventory.map((item) => updatedItemMap.get(item.id) ?? item);
    const nextMovements = [...normalizedMovements, ...stockMovements];
    setInventory(nextItems);
    setStockMovements(nextMovements);

    const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
    if (cached) {
      await saveOfflineSnapshot('bootstrap', {
        ...cached,
        inventory: nextItems,
        stockMovements: nextMovements,
      });
    }

    notify(
      `Logged PO ${res.reference} (${normalizedMovements.length} item(s)) from ${res.supplierName}.`,
      'success',
    );
    return normalizedMovements;
  };

  const deleteInventoryItem = async (id: string): Promise<void> => {
    const target = inventory.find((item) => item.id === id);
    await apiRequest<{ ok: boolean; id: string }>(`/api/inventory/${id}`, {
      method: 'DELETE',
    });

    const nextItems = inventory.filter((item) => item.id !== id);
    const nextMovements = stockMovements.filter((mov) => mov.inventoryItemId !== id);
    setInventory(nextItems);
    setStockMovements(nextMovements);

    const cached = await loadOfflineSnapshot<BootstrapPayload>('bootstrap');
    if (cached) {
      await saveOfflineSnapshot('bootstrap', {
        ...cached,
        inventory: nextItems,
        stockMovements: nextMovements,
      });
    }

    notify(
      target ? `Deleted "${target.name}" from inventory.` : 'Inventory item deleted.',
      'info',
    );
  };

  const trackStockChange = async (
    id: string,
    payload: StockAdjustmentPayload,
  ): Promise<StockMovement> => {
    const validation = validateStockMovementInput({
      movementType: payload.movementType,
      quantityDelta: payload.quantityDelta,
    });
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    const applyOptimisticOffline = async (): Promise<StockMovement> => {
      const target = inventory.find((item) => item.id === id);
      if (!target) {
        throw new Error('Inventory item not found.');
      }
      const signedDelta = computeSignedStockDelta(
        payload.movementType,
        payload.quantityDelta,
      );
      const qtyBefore = Number(target.quantityOnHand) || 0;
      const nextQty = Math.max(0, Number((qtyBefore + signedDelta).toFixed(2)));
      const now = new Date().toISOString();
      const occurredAt = payload.occurredAt || now;
      const restockedAt =
        signedDelta > 0 &&
        (payload.movementType === 'purchase' || payload.movementType === 'return')
          ? occurredAt
          : target.lastRestockedAt ?? null;

      const hasCustomUnitCost =
        payload.unitCost !== undefined &&
        Number.isFinite(Number(payload.unitCost)) &&
        Number(payload.unitCost) >= 0;
      const movementUnitCost = hasCustomUnitCost
        ? Number(Number(payload.unitCost).toFixed(2))
        : target.unitCost;
      const nextItemUnitCost =
        hasCustomUnitCost &&
        (payload.movementType === 'purchase' || payload.movementType === 'initial_stock')
          ? movementUnitCost
          : target.unitCost;

      const updatedItem = normalizeInventoryItem({
        ...target,
        quantityOnHand: nextQty,
        unitCost: nextItemUnitCost,
        lastRestockedAt: restockedAt,
        updatedAt: now,
      });
      const movement = normalizeStockMovement({
        id: `mov_off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        inventoryItemId: target.id,
        itemName: target.name,
        movementType: payload.movementType,
        quantityBefore: qtyBefore,
        quantityDelta: signedDelta,
        balanceAfter: nextQty,
        unitCostAtMovement: movementUnitCost,
        referenceType: payload.referenceType || inferReferenceType(payload.movementType),
        reference: payload.reference || '',
        performedById: session?.user.id || '',
        performedBy: session?.user.fullName || 'Offline Cashier',
        note: payload.note || '',
        occurredAt,
        createdAt: now,
      });

      const mut: OfflineMutation = {
        id: generateFreshMutationId('mut_inv'),
        clientMutationId: generateFreshMutationId('inv_adj'),
        type: 'ADJUST_INVENTORY',
        endpoint: `/api/inventory/${id}/adjust`,
        method: 'POST',
        payload: { inventoryItemId: id, ...payload },
        status: 'pending',
        retryCount: 0,
        createdAt: now,
      };
      await enqueueOfflineMutation(mut);
      setOutbox(await getOutboxMutations());
      setInventory((prev) => prev.map((item) => (item.id === id ? updatedItem : item)));
      setStockMovements((prev) => [movement, ...prev]);
      notify('Offline mode: stock adjustment queued for sync.', 'info');
      return movement;
    };

    if (!isOnline) {
      return applyOptimisticOffline();
    }

    try {
      const res = await apiRequest<{
        id: string;
        quantityOnHand: number;
        lastRestockedAt: string | null;
        updatedAt: string;
        item?: InventoryItem;
        movement: StockMovement;
      }>(`/api/inventory/${id}/adjust`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const normalizedMovement = normalizeStockMovement(res.movement);
      setInventory((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          if (res.item) return normalizeInventoryItem(res.item);
          return normalizeInventoryItem({
            ...item,
            quantityOnHand: res.quantityOnHand,
            lastRestockedAt: res.lastRestockedAt,
            updatedAt: res.updatedAt,
          });
        }),
      );
      setStockMovements((prev) => [normalizedMovement, ...prev]);
      notify('Stock level updated.', 'success');
      return normalizedMovement;
    } catch (err) {
      if (isNetworkError(err)) {
        return applyOptimisticOffline();
      }
      throw err;
    }
  };

  const adjustInventory = trackStockChange;

  const getInventoryItemById = useCallback(
    (id: string) => inventory.find((item) => item.id === id),
    [inventory],
  );

  const getItemStockMovements = useCallback(
    (inventoryItemId: string) =>
      stockMovements.filter((mov) => mov.inventoryItemId === inventoryItemId),
    [stockMovements],
  );

  const createCustomer = async (customer: Partial<Customer>) => {
    const created = await apiRequest<Customer>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(customer),
    });
    setCustomers((prev) => [...prev, created]);
    notify(`Customer "${created.name}" added.`, 'success');
    return created;
  };

  const collectCustomerBalance = async (id: string, amount: number) => {
    await apiRequest(`/api/customers/${id}/pay-balance`, {
      method: 'POST',
      body: JSON.stringify({ amount }),
    });
    await refreshBootstrap();
    notify('Customer balance payment recorded.', 'success');
  };

  const createExpense = async (expense: Partial<ExpenseRecord>) => {
    const created = await apiRequest<ExpenseRecord>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(expense),
    });
    setExpenses((prev) => [created, ...prev]);
    notify('Expense recorded.', 'success');
  };

  const deleteExpense = async (id: string) => {
    await apiRequest(`/api/expenses/${id}`, { method: 'DELETE' });
    setExpenses((prev) => prev.filter((e) => e.id !== id));
    notify('Expense removed.', 'info');
  };

  const startShift = async (openingCash: number) => {
    await apiRequest('/api/shifts/start', {
      method: 'POST',
      body: JSON.stringify({ openingCash }),
    });
    await refreshBootstrap();
    notify('Cashier shift started.', 'success');
  };

  const recordCashMovement = async (
    shiftId: string,
    type: 'cash_in' | 'cash_out',
    amount: number,
    reason: string,
  ) => {
    await apiRequest(`/api/shifts/${shiftId}/movement`, {
      method: 'POST',
      body: JSON.stringify({ type, amount, reason }),
    });
    await refreshBootstrap();
    notify(`Recorded ${type === 'cash_in' ? 'Cash In' : 'Cash Out'}.`, 'success');
  };

  const closeShift = async (shiftId: string, actualCash: number, reconciliationNote: string) => {
    await apiRequest(`/api/shifts/${shiftId}/close`, {
      method: 'POST',
      body: JSON.stringify({ actualCash, reconciliationNote }),
    });
    await refreshBootstrap();
    notify('Shift closed and reconciled.', 'success');
  };

  const seedDemo = async () => {
    await apiRequest('/api/demo/seed', { method: 'POST' });
    await refreshBootstrap();
    notify('Demonstration catalog and sample records loaded.', 'success');
  };

  const clearDemo = async () => {
    await apiRequest('/api/demo/clear', { method: 'POST' });
    await refreshBootstrap();
    notify('Demonstration records removed.', 'info');
  };

  const activeShift = useMemo(() => {
    if (!session) return null;
    return (
      shifts.find((s) => s.status === 'open' && s.cashierId === session.user.id) ||
      shifts.find((s) => s.status === 'open') ||
      null
    );
  }, [session, shifts]);

  const alertSnapshot = useMemo(
    () => buildInventoryAlertNotifications(inventory),
    [inventory],
  );

  useEffect(() => {
    if (inventory.length === 0) return;
    const activeSignatures = new Set(alertSnapshot.notifications.map((n) => n.signature));
    setAcknowledgedAlertSignatures((prev) => {
      const pruned = prev.filter((sig) => activeSignatures.has(sig));
      if (pruned.length === prev.length) return prev;
      try {
        localStorage.setItem('printshop_ack_alerts', JSON.stringify(pruned));
      } catch {
        // Ignore storage errors
      }
      return pruned;
    });
  }, [inventory.length, alertSnapshot.notifications]);

  useEffect(() => {
    if (inventory.length === 0) return;
    if (prevBreachSignatureRef.current === null) {
      prevBreachSignatureRef.current = alertSnapshot.breachSignature;
      return;
    }
    if (
      alertSnapshot.hasSimultaneousBreach &&
      alertSnapshot.breachSignature !== prevBreachSignatureRef.current
    ) {
      prevBreachSignatureRef.current = alertSnapshot.breachSignature;
      notify(
        `${alertSnapshot.belowMinimumItems.length} inventory items crossed below minimum threshold simultaneously.`,
        'error',
      );
      return;
    }
    if (!alertSnapshot.hasSimultaneousBreach && prevBreachSignatureRef.current !== '') {
      prevBreachSignatureRef.current = '';
    }
  }, [
    inventory.length,
    alertSnapshot.hasSimultaneousBreach,
    alertSnapshot.breachSignature,
    alertSnapshot.belowMinimumItems.length,
    notify,
  ]);

  const activeCriticalSystemAlerts = useMemo(
    () => criticalAlertEvents.filter((e) => e.systemAlertStatus === 'active'),
    [criticalAlertEvents],
  );

  const unreadNotificationCount = useMemo(
    () =>
      alertSnapshot.notifications.filter(
        (n) => !acknowledgedAlertSignatures.includes(n.signature),
      ).length + activeCriticalSystemAlerts.length,
    [alertSnapshot.notifications, acknowledgedAlertSignatures, activeCriticalSystemAlerts.length],
  );

  const markNotificationRead = useCallback((signature: string) => {
    setAcknowledgedAlertSignatures((prev) => {
      if (prev.includes(signature)) return prev;
      const next = [...prev, signature];
      try {
        localStorage.setItem('printshop_ack_alerts', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    const allSigs = alertSnapshot.notifications.map((n) => n.signature);
    setAcknowledgedAlertSignatures(allSigs);
    try {
      localStorage.setItem('printshop_ack_alerts', JSON.stringify(allSigs));
    } catch {
      // Ignore storage errors
    }
  }, [alertSnapshot.notifications]);

  const openReorderRequestModal = useCallback(
    (scope?: ReorderRequestScope) => {
      setReorderModalScope(
        scope ?? (alertSnapshot.belowMinimumItems.length > 0 ? 'below_minimum' : 'all_low_stock'),
      );
      setReorderModalOpen(true);
    },
    [alertSnapshot.belowMinimumItems.length],
  );

  const closeReorderRequestModal = useCallback(() => {
    setReorderModalOpen(false);
  }, []);

  const openAlertSettingsModal = useCallback(() => {
    setAlertSettingsModalOpen(true);
  }, []);

  const closeAlertSettingsModal = useCallback(() => {
    setAlertSettingsModalOpen(false);
  }, []);

  const refreshCriticalAlerts = useCallback(async () => {
    if (!session || !isOnline) return;
    try {
      const res = await apiRequest<{
        events: CriticalAlertEvent[];
        smtpConfigured: boolean;
      }>('/api/alerts/critical-events');
      setCriticalAlertEvents(res.events || []);
      setCriticalAlertSmtpConfigured(Boolean(res.smtpConfigured));
    } catch {
      // Ignore transient poll errors
    }
  }, [session, isOnline]);

  useEffect(() => {
    if (!session || !isOnline) return;
    const timer = window.setInterval(() => {
      void refreshCriticalAlerts();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [session, isOnline, refreshCriticalAlerts]);

  const supplyMonitorControllerRef = useRef<ReturnType<typeof createInventoryMonitorService> | null>(
    null,
  );

  useEffect(() => {
    const controller = createInventoryMonitorService({
      getInventory: () => inventoryRef.current,
      intervalMs: 30_000,
      onEvaluate: (evaluation) => {
        setSupplyMonitorEvaluation(evaluation);
      },
      onAlertTriggered: (newlyBreached) => {
        const preview = newlyBreached
          .slice(0, 2)
          .map((item) => `${item.name} (${item.quantityOnHand}/${item.reorderThreshold} ${item.unit})`)
          .join(', ');
        const extra = newlyBreached.length > 2 ? ` +${newlyBreached.length - 2} more` : '';
        const hasCritical = newlyBreached.some((item) => item.severity === 'critical');
        notify(
          `Reorder alert: ${preview}${extra} dropped below reorder threshold.`,
          hasCritical ? 'error' : 'info',
        );
      },
    });
    supplyMonitorControllerRef.current = controller;
    controller.start();
    return () => {
      controller.stop();
      supplyMonitorControllerRef.current = null;
    };
  }, [notify]);

  useEffect(() => {
    if (supplyMonitorControllerRef.current) {
      supplyMonitorControllerRef.current.checkNow();
    } else {
      setSupplyMonitorEvaluation(evaluateCriticalSupplyThresholds(inventory));
    }
  }, [inventory]);

  const runSupplyMonitorCheck = useCallback((): InventoryMonitorEvaluation => {
    if (supplyMonitorControllerRef.current) {
      return supplyMonitorControllerRef.current.checkNow();
    }
    const evaluation = evaluateCriticalSupplyThresholds(inventoryRef.current);
    setSupplyMonitorEvaluation(evaluation);
    return evaluation;
  }, []);

  const saveCriticalAlertConfig = useCallback(
    async (next: CriticalAlertScheduleConfig): Promise<CriticalAlertScheduleConfig> => {
      const res = await apiRequest<{
        config: CriticalAlertScheduleConfig;
        smtpConfigured: boolean;
      }>('/api/alerts/critical-config', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      const normalized = normalizeCriticalAlertConfig(res.config);
      setCriticalAlertConfig(normalized);
      setCriticalAlertSmtpConfigured(Boolean(res.smtpConfigured));
      notify('Off-hours & weekend alert schedule saved.', 'success');
      return normalized;
    },
    [notify],
  );

  const triggerCriticalAlertTest = useCallback(
    async (simulateOffHours = true) => {
      const res = await apiRequest<{
        triggeredEvents: CriticalAlertEvent[];
        skippedReason?: string;
        events: CriticalAlertEvent[];
        smtpConfigured: boolean;
      }>('/api/alerts/critical-events/test', {
        method: 'POST',
        body: JSON.stringify({ simulateOffHours }),
      });
      setCriticalAlertEvents(res.events || []);
      setCriticalAlertSmtpConfigured(Boolean(res.smtpConfigured));
      if (res.triggeredEvents.length > 0) {
        notify(
          `Dispatched ${res.triggeredEvents.length} critical stock alert(s).`,
          'info',
        );
      } else if (res.skippedReason) {
        notify(res.skippedReason, 'info');
      }
      return {
        triggeredEvents: res.triggeredEvents || [],
        skippedReason: res.skippedReason,
      };
    },
    [notify],
  );

  const acknowledgeCriticalAlert = useCallback(
    async (eventId: string) => {
      const res = await apiRequest<{ event: CriticalAlertEvent }>(
        `/api/alerts/critical-events/${eventId}/acknowledge`,
        { method: 'POST' },
      );
      setCriticalAlertEvents((prev) =>
        prev.map((e) => (e.id === eventId ? res.event : e)),
      );
    },
    [],
  );

  const acknowledgeAllCriticalAlerts = useCallback(async () => {
    const res = await apiRequest<{ events: CriticalAlertEvent[] }>(
      '/api/alerts/critical-events/acknowledge-all',
      { method: 'POST' },
    );
    setCriticalAlertEvents(res.events || []);
    notify('All off-hours critical system alerts acknowledged.', 'success');
  }, [notify]);

  const inventoryState = useMemo<InventoryStateSlice>(
    () => ({
      items: inventory,
      stockMovements,
      supplyCategories,
      lowStockItems: inventory.filter((item) => isLowStockItem(item)),
      totalValuation: calculateInventoryValuation(inventory),
      loading: inventoryLoading,
      error: inventoryError,
      lastLoadedAt: inventoryLastLoadedAt,
    }),
    [
      inventory,
      inventoryError,
      inventoryLastLoadedAt,
      inventoryLoading,
      stockMovements,
      supplyCategories,
    ],
  );

  const value: AppContextValue = {
    authChecked,
    needsSetup,
    quickUsers,
    session,
    isLocked,
    setIsLocked,
    activeModule,
    setActiveModule,
    platformPreview,
    setPlatformPreview,
    fullScreenCashier,
    setFullScreenCashier,
    helpToolkitOpen,
    setHelpToolkitOpen,
    toggleHelpToolkit,
    isOnline,
    isSyncing,
    pendingSyncCount: outbox.length,
    lastSyncedAt,
    outbox,
    offlineDbStatus,
    syncError,
    lastSyncEvent,
    dismissSyncEvent,
    refreshOfflineDbStatus,
    updateOutboxMutationPayload,
    retryOutboxMutation,
    dismissOutboxMutation,
    syncNow,
    loadingData,
    dataError,
    settings,
    categories,
    supplyCategories,
    services,
    inventory,
    suppliers,
    supplierDocuments,
    inventoryState,
    stockMovements,
    customers,
    transactions,
    printJobs,
    expenses,
    shifts,
    activeShift,
    users,
    auditLogs,
    toasts,
    notify,
    dismissToast,
    belowMinimumItems: alertSnapshot.belowMinimumItems,
    hasSimultaneousThresholdBreach: alertSnapshot.hasSimultaneousBreach,
    supplyReorderAlerts: supplyMonitorEvaluation.triggeredAlerts,
    supplyMonitorEvaluation,
    runSupplyMonitorCheck,
    inventoryNotifications: alertSnapshot.notifications,
    acknowledgedAlertSignatures,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
    reorderModalOpen,
    reorderModalScope,
    openReorderRequestModal,
    closeReorderRequestModal,
    criticalAlertConfig,
    criticalAlertEvents,
    activeCriticalSystemAlerts,
    criticalAlertSmtpConfigured,
    alertSettingsModalOpen,
    openAlertSettingsModal,
    closeAlertSettingsModal,
    refreshCriticalAlerts,
    saveCriticalAlertConfig,
    triggerCriticalAlertTest,
    acknowledgeCriticalAlert,
    acknowledgeAllCriticalAlerts,
    refreshAuthStatus,
    setupAdmin,
    loginWithPassword,
    loginWithPin,
    logout,
    hasPermission,
    canAccessModule,
    createStaffAccount,
    updateStaffAccount,
    changeOwnCredentials,
    resetAllCredentials,
    recoverAdminAccess,
    refreshBootstrap,
    saveSettings,
    setThemeMode,
    setDensity,
    setSidebarCollapsed,
    updateBranding,
    updateTokens,
    resetSettingsToDefaults,
    submitTransaction,
    deleteHeldOrder,
    voidTransaction,
    refundTransaction,
    createCategory,
    deleteCategory,
    saveService,
    duplicateService,
    deleteService,
    createPrintJob,
    updatePrintJob,
    loadInventory,
    createInventoryItem,
    updateInventoryItem,
    bulkUpdateInventoryItems,
    importSupplierMappings,
    saveSupplier,
    deleteSupplier,
    uploadSupplierDocument,
    deleteSupplierDocument,
    recordSupplierOrder,
    deleteInventoryItem,
    trackStockChange,
    adjustInventory,
    getInventoryItemById,
    getItemStockMovements,
    createCustomer,
    collectCustomerBalance,
    createExpense,
    deleteExpense,
    startShift,
    recordCashMovement,
    closeShift,
    seedDemo,
    clearDemo,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};
