import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BellRing, MoreHorizontal, Plus, QrCode, RefreshCw, ScanBarcode, Search, Trash2, Truck, Upload, X } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import {
  filterInventoryItems,
  getInventoryStockStatus,
  getSuggestedRestockQuantity,
  isBelowMinimumThreshold,
  STOCK_MOVEMENT_LABELS,
} from '../../shared/inventoryModel.ts';
import { computePredictiveReorderForecasts } from '../../shared/predictiveReorderEngine.ts';
import type {
  InventoryItem,
  InventoryItemType,
  InventorySortDirection,
  InventorySortField,
  StockMovementType,
  StockStatus,
} from '../../types/inventory.ts';
import { Button, Card, Input, Select } from '../../components/ui/Primitives.tsx';
import { DataTable } from '../../components/ui/DataTable.tsx';
import { LoadingState, Modal } from '../../components/ui/Overlays.tsx';
import {
  InventoryItemDialog,
  type InventoryItemFormValues,
} from '../../components/inventory/InventoryItemDialog.tsx';
import { InventoryLabelPrintModal } from '../../components/inventory/InventoryLabelPrintModal.tsx';
import { InventoryTable } from '../../components/inventory/InventoryTable.tsx';
import { PredictiveReorderPanel } from '../../components/inventory/PredictiveReorderPanel.tsx';
import { StockMovementModal } from '../../components/inventory/StockMovementModal.tsx';
import { StockAdjustmentModal } from '../../components/inventory/StockAdjustmentModal.tsx';
import { SupplierCsvImportModal } from '../../components/inventory/SupplierCsvImportModal.tsx';
import { BarcodeReceivingScannerModal } from '../../components/inventory/BarcodeReceivingScannerModal.tsx';

type InventoryTab = 'items' | 'low_stock' | 'forecast' | 'movements';
type InventorySortKey = Extract<
  InventorySortField,
  'name' | 'quantityOnHand' | 'reorderLevel' | 'unitCost' | 'status'
>;

const STOCK_STATUS_RANK: Record<StockStatus, number> = {
  out_of_stock: 0,
  low_stock: 1,
  in_stock: 2,
};

export const InventoryModule: React.FC = () => {
  const {
    session,
    settings,
    inventoryState,
    transactions,
    services,
    loadInventory,
    createInventoryItem,
    updateInventoryItem,
    bulkUpdateInventoryItems,
    importSupplierMappings,
    deleteInventoryItem,
    trackStockChange,
    getInventoryItemById,
    getItemStockMovements,
    setActiveModule,
    openAlertSettingsModal,
    activeCriticalSystemAlerts,
    hasPermission,
    notify,
  } = useApp();

  const {
    items: inventory,
    stockMovements,
    supplyCategories,
    lowStockItems: lowStock,
    totalValuation,
    loading: loadingInventory,
    error: inventoryError,
    lastLoadedAt,
  } = inventoryState;

  const taxCurr = settings.taxAndCurrency;
  const canEditCatalog = hasPermission ? hasPermission('modify_inventory') : false;
  const canConfigureAlerts = hasPermission ? hasPermission('manage_settings') : false;

  // View & Filter state
  const [tab, setTab] = useState<InventoryTab>('items');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StockStatus | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<InventoryItemType | 'all'>('all');
  const [sortKey, setSortKey] = useState<InventorySortKey>('name');
  const [sortDir, setSortDir] = useState<InventorySortDirection>('asc');

  // Modals
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<InventoryItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);
  const [detailItemId, setDetailItemId] = useState<string | null>(null);
  const [labelPrintTargets, setLabelPrintTargets] = useState<InventoryItem[] | null>(null);
  const [labelPrintSymbol, setLabelPrintSymbol] = useState<'code128' | 'qr'>('code128');
  const [supplierCsvOpen, setSupplierCsvOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const [prefillBarcode, setPrefillBarcode] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [moreMenuOpen]);

  // Stock adjustment form
  const [movementType, setMovementType] = useState<StockMovementType>('purchase');
  const [delta, setDelta] = useState('50');
  const [adjustUnitCost, setAdjustUnitCost] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');

  const outOfStockCount = useMemo(
    () => inventory.filter((i) => getInventoryStockStatus(i) === 'out_of_stock').length,
    [inventory],
  );
  const belowMinCount = useMemo(
    () => inventory.filter((i) => isBelowMinimumThreshold(i)).length,
    [inventory],
  );
  const consumableCount = useMemo(
    () => inventory.filter((i) => i.itemType === 'consumable').length,
    [inventory],
  );
  const finishedCount = inventory.length - consumableCount;
  const nearingThresholdCount = useMemo(
    () =>
      computePredictiveReorderForecasts({
        inventory,
        transactions,
        services,
        stockMovements,
      }).filter((f) => f.isNearingThreshold).length,
    [inventory, transactions, services, stockMovements],
  );

  const hasActiveFilters =
    search.trim().length > 0 ||
    categoryFilter !== 'all' ||
    statusFilter !== 'all' ||
    typeFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setCategoryFilter('all');
    setStatusFilter('all');
    setTypeFilter('all');
  };

  const handleSortChange = (key: string) => {
    const typedKey = key as InventorySortKey;
    if (sortKey === typedKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(typedKey);
      setSortDir(typedKey === 'quantityOnHand' || typedKey === 'unitCost' ? 'desc' : 'asc');
    }
  };

  const visibleItems = useMemo(() => {
    const base = tab === 'low_stock' ? lowStock : inventory;
    const filtered = filterInventoryItems(
      base,
      {
        search,
        categoryId: categoryFilter,
        stockStatus: tab === 'low_stock' ? 'all' : statusFilter,
        itemType: typeFilter,
      },
      supplyCategories,
    );

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'quantityOnHand':
          return (a.quantityOnHand - b.quantityOnHand) * dir;
        case 'reorderLevel':
          return (a.reorderLevel - b.reorderLevel) * dir;
        case 'unitCost':
          return (a.unitCost - b.unitCost) * dir;
        case 'status': {
          const sa = STOCK_STATUS_RANK[getInventoryStockStatus(a)];
          const sb = STOCK_STATUS_RANK[getInventoryStockStatus(b)];
          if (sa !== sb) return (sa - sb) * dir;
          return a.name.localeCompare(b.name) * dir;
        }
        case 'name':
        default:
          return a.name.localeCompare(b.name) * dir;
      }
    });
  }, [
    tab,
    lowStock,
    inventory,
    search,
    categoryFilter,
    statusFilter,
    typeFilter,
    supplyCategories,
    sortKey,
    sortDir,
  ]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stockMovements;
    return stockMovements.filter(
      (m) =>
        m.itemName.toLowerCase().includes(q) ||
        m.performedBy.toLowerCase().includes(q) ||
        (m.reference || '').toLowerCase().includes(q) ||
        (m.note || '').toLowerCase().includes(q),
    );
  }, [stockMovements, search]);

  const detailItem = detailItemId ? getInventoryItemById(detailItemId) : undefined;
  const detailMovements = useMemo(
    () => (detailItemId ? getItemStockMovements(detailItemId) : []),
    [detailItemId, getItemStockMovements],
  );

  const openNewItemModal = () => {
    setEditingItem(null);
    setPrefillBarcode(undefined);
    setItemModalOpen(true);
  };

  const openLabelPrintModal = (
    targets: InventoryItem[],
    symbol: 'code128' | 'qr' = 'code128',
  ) => {
    setLabelPrintSymbol(symbol);
    setLabelPrintTargets(targets);
  };

  const openEditItemModal = (item: InventoryItem) => {
    setEditingItem(item);
    setPrefillBarcode(undefined);
    setItemModalOpen(true);
  };

  const openAdjustModal = (item: InventoryItem) => {
    const suggested = getSuggestedRestockQuantity(item);
    setAdjustTarget(item);
    setMovementType('purchase');
    setDelta(String(suggested > 0 ? suggested : 50));
    setAdjustUnitCost(String(item.unitCost ?? 0));
    setReference('');
    setNote('');
  };

  const handleSaveItem = async (
    values: InventoryItemFormValues,
    existing?: InventoryItem | null,
  ) => {
    if (existing) {
      await updateInventoryItem(existing.id, {
        name: values.name,
        sku: values.sku,
        barcode: values.barcode,
        categoryId: values.categoryId,
        category: values.category,
        itemType: values.itemType,
        unit: values.unit,
        reorderLevel: values.reorderLevel,
        minimumThreshold: values.minimumThreshold,
        reorderQuantity: values.reorderQuantity,
        unitCost: values.unitCost,
        supplier: values.supplier,
        supplierContact: values.supplierContact,
        supplierSku: values.supplierSku,
        leadTimeDays: values.leadTimeDays,
        supplierInfo: values.supplierInfo,
        storageLocation: values.storageLocation,
      });

      const stockDiff = Number((values.quantityOnHand - existing.quantityOnHand).toFixed(2));
      if (stockDiff !== 0) {
        await trackStockChange(existing.id, {
          movementType: 'adjustment',
          quantityDelta: stockDiff,
          reference: 'ITEM-EDIT',
          note: 'Stock count updated via Inventory Item editor',
        });
      }
    } else {
      await createInventoryItem(values);
    }
    setEditingItem(null);
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setSubmitting(true);
    try {
      const parsedCost = Number(adjustUnitCost);
      await trackStockChange(adjustTarget.id, {
        movementType,
        quantityDelta: Number(delta) || 0,
        unitCost:
          adjustUnitCost.trim() !== '' && Number.isFinite(parsedCost) && parsedCost >= 0
            ? parsedCost
            : undefined,
        reference,
        note,
      });
      setAdjustTarget(null);
      setAdjustUnitCost('');
      setReference('');
      setNote('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update stock level.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const removedId = deleteTarget.id;
      await deleteInventoryItem(removedId);
      if (detailItemId === removedId) {
        setDetailItemId(null);
      }
      setDeleteTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete inventory item.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Zone */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--pos-text)] tracking-tight">
            Inventory Management
          </h2>
          <p className="text-xs text-[var(--pos-text-muted)] mt-0.5">
            Track stock counts, reorder levels, and supply movements
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative" ref={moreMenuRef}>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={moreMenuOpen}
              aria-label="More inventory actions"
              className="whitespace-nowrap shrink-0"
              onClick={() => setMoreMenuOpen((v) => !v)}
            >
              <MoreHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">More</span>
              {canConfigureAlerts && activeCriticalSystemAlerts.length > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 text-[10px] font-mono-num font-bold rounded bg-[var(--pos-error)] text-white leading-none">
                  {activeCriticalSystemAlerts.length}
                </span>
              )}
            </Button>

            {moreMenuOpen && (
              <div
                style={{ borderRadius: 'var(--pos-radius)' }}
                className="absolute right-0 mt-1.5 w-56 bg-[var(--pos-surface)] border border-[var(--pos-border)] shadow-lg p-1.5 z-30 space-y-0.5 text-xs"
              >
                <button
                  type="button"
                  disabled={loadingInventory}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    void loadInventory();
                  }}
                  className="w-full px-2.5 py-2 rounded-md flex items-center gap-2 text-left text-[var(--pos-text)] hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[var(--pos-text-muted)] ${loadingInventory ? 'animate-spin' : ''}`} />
                  <span>{loadingInventory ? 'Refreshing...' : 'Refresh Stock'}</span>
                </button>
                {canConfigureAlerts && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      openAlertSettingsModal();
                    }}
                    className="w-full px-2.5 py-2 rounded-md flex items-center justify-between gap-2 text-left text-[var(--pos-text)] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <BellRing className="w-3.5 h-3.5 text-[var(--pos-text-muted)]" />
                      <span>Off-Hours Alerts</span>
                    </span>
                    {activeCriticalSystemAlerts.length > 0 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono-num font-bold rounded bg-[var(--pos-error)] text-white leading-none">
                        {activeCriticalSystemAlerts.length}
                      </span>
                    )}
                  </button>
                )}
                {canEditCatalog && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setActiveModule('suppliers');
                      }}
                      className="w-full px-2.5 py-2 rounded-md flex items-center gap-2 text-left text-[var(--pos-text)] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Truck className="w-3.5 h-3.5 text-[var(--pos-text-muted)]" />
                      <span>Open Suppliers</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setSupplierCsvOpen(true);
                      }}
                      className="w-full px-2.5 py-2 rounded-md flex items-center gap-2 text-left text-[var(--pos-text)] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[var(--pos-text-muted)]" />
                      <span>Import Suppliers CSV</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <Button
            variant="outline"
            size="sm"
            className="whitespace-nowrap shrink-0"
            disabled={inventory.length === 0}
            onClick={() =>
              openLabelPrintModal(visibleItems.length > 0 ? visibleItems : inventory, 'qr')
            }
          >
            <QrCode className="w-3.5 h-3.5" />
            QR Labels
          </Button>

          {canEditCatalog && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="whitespace-nowrap shrink-0"
                onClick={() => setScannerOpen(true)}
              >
                <ScanBarcode className="w-3.5 h-3.5" />
                Scan &amp; Receive
              </Button>
              <Button size="sm" className="whitespace-nowrap shrink-0" onClick={openNewItemModal}>
                <Plus className="w-4 h-4" />
                Add Material / Product
              </Button>
            </>
          )}
        </div>
      </div>

      {!canEditCatalog && (
        <div
          style={{ borderRadius: 'var(--pos-radius)' }}
          className="px-3.5 py-2 text-xs text-[var(--pos-text-muted)] bg-[var(--pos-bg)] border border-[var(--pos-border)]"
        >
          Read-only view · Your current role ({session?.user.role || 'staff'}) cannot modify stock levels or inventory records.
        </div>
      )}

      {inventoryError && (
        <div
          style={{ borderRadius: 'var(--pos-radius)' }}
          className="px-3.5 py-2.5 text-xs font-medium text-[var(--pos-error)] bg-[var(--pos-error)]/10 border border-[var(--pos-error)]/25 flex items-center justify-between gap-3"
        >
          <span>{inventoryError}</span>
          <Button variant="outline" size="sm" onClick={() => void loadInventory()}>
            Retry
          </Button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card>
          <div className="text-xs font-medium text-[var(--pos-text-muted)]">Total Tracked SKUs</div>
          <div className="text-2xl font-bold font-mono-num text-[var(--pos-text)] mt-1">
            {inventory.length}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] mt-1 font-mono-num">
            {consumableCount} consumables · {finishedCount} finished
          </div>
        </Card>
        <Card>
          <div className="text-xs font-medium text-[var(--pos-text-muted)]">
            Low & Out-of-Stock Alerts
          </div>
          <div
            className={`text-2xl font-bold font-mono-num mt-1 ${
              outOfStockCount > 0 || belowMinCount > 0
                ? 'text-[var(--pos-error)]'
                : lowStock.length > 0
                  ? 'text-[var(--pos-warning)]'
                  : 'text-[var(--pos-success)]'
            }`}
          >
            {lowStock.length}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] mt-1 font-mono-num">
            {outOfStockCount} out of stock · {belowMinCount} below min ·{' '}
            {Math.max(0, lowStock.length - outOfStockCount)} at reorder
          </div>
        </Card>
        <Card>
          <div className="text-xs font-medium text-[var(--pos-text-muted)]">Inventory Valuation</div>
          <div className="text-2xl font-bold font-mono-num text-[var(--pos-text)] mt-1">
            {formatCurrency(totalValuation, taxCurr)}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] mt-1">
            {lastLoadedAt
              ? `Synced ${new Date(lastLoadedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : 'Cost basis across on-hand stock'}
          </div>
        </Card>
      </div>

      {/* View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Inventory views"
          style={{ borderRadius: 'var(--pos-radius)' }}
          className="inline-flex items-center gap-1 p-1 bg-[var(--pos-bg)] border border-[var(--pos-border)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'items'}
            onClick={() => setTab('items')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              tab === 'items'
                ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs border border-[var(--pos-border)]'
                : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            All Inventory ({inventory.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'low_stock'}
            onClick={() => setTab('low_stock')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              tab === 'low_stock'
                ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs border border-[var(--pos-border)]'
                : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            Reorder Alerts ({lowStock.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'forecast'}
            onClick={() => setTab('forecast')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              tab === 'forecast'
                ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs border border-[var(--pos-border)]'
                : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            Predictive Reorder ({nearingThresholdCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'movements'}
            onClick={() => setTab('movements')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              tab === 'movements'
                ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs border border-[var(--pos-border)]'
                : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            Stock Movements ({stockMovements.length})
          </button>
        </div>

        {tab === 'movements' ? (
          <div className="relative w-full sm:w-64">
            <Input
              aria-label="Search stock movements"
              leftIcon={<Search className="w-3.5 h-3.5" />}
              placeholder="Search material, ref, staff..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={search ? 'pr-8' : ''}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] cursor-pointer p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : tab === 'forecast' ? (
          <span className="text-xs text-[var(--pos-text-muted)]">
            Sales velocity-backed reorder recommendations
          </span>
        ) : (
          <span className="text-xs text-[var(--pos-text-muted)]">
            Click any row to inspect supplier details &amp; movement history
          </span>
        )}
      </div>

      {/* Main Content Area */}
      {loadingInventory && inventory.length === 0 ? (
        <LoadingState rows={6} />
      ) : tab === 'forecast' ? (
        <PredictiveReorderPanel
          onAdjustStock={openAdjustModal}
          onInspectItem={(item) => setDetailItemId(item.id)}
        />
      ) : tab === 'movements' ? (
        <DataTable
          rows={filteredMovements}
          rowKey={(m) => m.id}
          emptyTitle={search ? 'No matching stock movements' : 'No stock movements logged yet'}
          emptyDescription={
            search
              ? 'Try clearing your search query to view all stock history.'
              : 'Restocks, print job deductions, and manual stock adjustments appear here.'
          }
          emptyActionLabel={search ? 'Clear Search' : undefined}
          onEmptyAction={search ? () => setSearch('') : undefined}
          columns={[
            {
              key: 'item',
              label: 'Material & Reference',
              render: (m) => (
                <div>
                  <div className="text-sm font-medium text-[var(--pos-text)]">{m.itemName}</div>
                  <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5">
                    {m.performedBy}
                    {m.reference ? ` · Ref: ${m.reference}` : ''}
                    {m.note ? ` · ${m.note}` : ''}
                  </div>
                </div>
              ),
            },
            {
              key: 'type',
              label: 'Movement Type',
              render: (m) => (
                <div>
                  <div className="text-xs font-medium text-[var(--pos-text)]">
                    {STOCK_MOVEMENT_LABELS[m.movementType] || m.movementType}
                  </div>
                  <div className="text-[11px] text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
                    {new Date(m.occurredAt || m.createdAt).toLocaleString()}
                  </div>
                </div>
              ),
            },
            {
              key: 'delta',
              label: 'Quantity Change',
              align: 'right',
              render: (m) => (
                <span
                  className={`font-mono-num font-semibold ${
                    m.quantityDelta >= 0
                      ? 'text-[var(--pos-success)]'
                      : 'text-[var(--pos-error)]'
                  }`}
                >
                  {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                </span>
              ),
            },
            {
              key: 'after',
              label: 'Before → After',
              align: 'right',
              render: (m) => (
                <span className="font-mono-num text-xs text-[var(--pos-text-muted)]">
                  {m.quantityBefore !== undefined ? `${m.quantityBefore} → ` : ''}
                  <strong className="font-semibold text-[var(--pos-text)]">{m.balanceAfter}</strong>
                </span>
              ),
            },
          ]}
        />
      ) : (
        <InventoryTable
          items={visibleItems}
          supplyCategories={supplyCategories}
          taxAndCurrency={taxCurr}
          canEdit={canEditCatalog}
          onEdit={openEditItemModal}
          onDelete={(item) => setDeleteTarget(item)}
          onAdjustStock={openAdjustModal}
          onViewMovements={(item) => setDetailItemId(item.id)}
          onUpdateMinimumThreshold={
            canEditCatalog
              ? async (item, minimumThreshold) => {
                  await updateInventoryItem(item.id, { minimumThreshold });
                }
              : undefined
          }
          onBulkUpdate={bulkUpdateInventoryItems}
          onPrintLabels={(targets) => openLabelPrintModal(targets, 'code128')}
          onPrintQrLabels={(targets) => openLabelPrintModal(targets, 'qr')}
          onRowClick={(item) => setDetailItemId(item.id)}
          sortKey={sortKey}
          sortDir={sortDir}
          onSortChange={handleSortChange}
          searchQuery={search}
          onSearchChange={setSearch}
          categoryFilter={categoryFilter}
          onCategoryChange={setCategoryFilter}
          totalCount={tab === 'low_stock' ? lowStock.length : inventory.length}
          toolbarExtras={
            <>
              {tab === 'items' && (
                <div className="w-1/2 sm:w-36 flex-1 sm:flex-initial">
                  <Select
                    aria-label="Filter by stock status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as StockStatus | 'all')}
                    options={[
                      { value: 'all', label: 'All Statuses' },
                      { value: 'in_stock', label: 'In Stock' },
                      { value: 'low_stock', label: 'Low Stock' },
                      { value: 'out_of_stock', label: 'Out of Stock' },
                    ]}
                  />
                </div>
              )}
              <div className="w-1/2 sm:w-36 flex-1 sm:flex-initial">
                <Select
                  aria-label="Filter by item type"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as InventoryItemType | 'all')}
                  options={[
                    { value: 'all', label: 'All Types' },
                    { value: 'consumable', label: 'Consumables' },
                    { value: 'finished_product', label: 'Finished Goods' },
                  ]}
                />
              </div>
              {hasActiveFilters && (
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  Reset
                </Button>
              )}
            </>
          }
          emptyTitle={
            hasActiveFilters
              ? 'No inventory items match your search'
              : tab === 'low_stock'
                ? 'All stock levels are above reorder thresholds'
                : 'No inventory items recorded yet'
          }
          emptyDescription={
            hasActiveFilters
              ? 'Adjust your search terms or reset category and status filters.'
              : tab === 'low_stock'
                ? 'Items that drop to or below their reorder level will automatically appear here.'
                : 'Add paper stock, inks, tarpaulin rolls, or finished supplies to start tracking counts.'
          }
          emptyActionLabel={
            hasActiveFilters
              ? 'Clear Filters'
              : tab === 'items' && canEditCatalog
                ? 'Add First Inventory Item'
                : undefined
          }
          onEmptyAction={
            hasActiveFilters
              ? clearFilters
              : tab === 'items' && canEditCatalog
                ? openNewItemModal
                : undefined
          }
        />
      )}

      {/* Item Stock Details, Cost History Sparkline & Movement History Modal */}
      <StockMovementModal
        open={Boolean(detailItem)}
        onClose={() => setDetailItemId(null)}
        item={detailItem ?? null}
        movements={detailMovements}
        taxCurrency={taxCurr}
        canEdit={canEditCatalog}
        onEditItem={openEditItemModal}
        onAdjustStock={openAdjustModal}
        onPrintQrLabel={(target) => openLabelPrintModal([target], 'qr')}
      />

      {/* Reusable Add / Edit InventoryItem Dialog */}
      <InventoryItemDialog
        open={itemModalOpen}
        onClose={() => {
          setItemModalOpen(false);
          setEditingItem(null);
          setPrefillBarcode(undefined);
        }}
        item={editingItem}
        initialBarcode={prefillBarcode}
        existingItems={inventory}
        supplyCategories={supplyCategories}
        currencySymbol={taxCurr.currencySymbol}
        onSave={handleSaveItem}
      />

      {/* Printable QR & Barcode Label Sheet Modal */}
      <InventoryLabelPrintModal
        open={Boolean(labelPrintTargets)}
        onClose={() => setLabelPrintTargets(null)}
        items={labelPrintTargets ?? []}
        allInventory={inventory}
        taxAndCurrency={taxCurr}
        businessName={settings.branding.businessName}
        initialSymbol={labelPrintSymbol}
      />

      {/* Supplier CSV Upload & Auto-Mapping Modal */}
      <SupplierCsvImportModal
        open={supplierCsvOpen}
        onClose={() => setSupplierCsvOpen(false)}
        inventory={inventory}
        taxAndCurrency={taxCurr}
        onApplyMappings={importSupplierMappings}
      />

      {/* Barcode / QR Camera Scanner Receiving Modal */}
      <BarcodeReceivingScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        inventory={inventory}
        taxAndCurrency={taxCurr}
        canEditCatalog={canEditCatalog}
        onAdjustStock={trackStockChange}
        onAssignBarcode={(itemId, barcode) => updateInventoryItem(itemId, { barcode })}
        onCreateItemWithBarcode={(barcode) => {
          setScannerOpen(false);
          setEditingItem(null);
          setPrefillBarcode(barcode);
          setItemModalOpen(true);
        }}
        onNotify={notify}
      />

      <StockAdjustmentModal
        target={adjustTarget}
        currencySymbol={taxCurr.currencySymbol}
        movementType={movementType}
        delta={delta}
        unitCost={adjustUnitCost}
        reference={reference}
        note={note}
        submitting={submitting}
        onChangeMovementType={setMovementType}
        onChangeDelta={setDelta}
        onChangeUnitCost={setAdjustUnitCost}
        onChangeReference={setReference}
        onChangeNote={setNote}
        onClose={() => setAdjustTarget(null)}
        onSubmit={handleAdjust}
      />

      {/* Delete Confirmation Dialog */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title="Delete Inventory Item"
        subtitle={
          deleteTarget ? `${deleteTarget.name} · ${deleteTarget.sku}` : ''
        }
        maxWidth="sm"
        footer={
          <>
            <Button
              variant="secondary"
              type="button"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              type="button"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Item
            </Button>
          </>
        }
      >
        {deleteTarget && (
          <div className="space-y-3 text-sm text-[var(--pos-text)]">
            <p>
              Are you sure you want to permanently remove{' '}
              <strong className="font-semibold">{deleteTarget.name}</strong> from inventory?
            </p>
            {(deleteTarget.currentStock ?? deleteTarget.quantityOnHand) > 0 && (
              <div
                style={{ borderRadius: 'var(--pos-radius)' }}
                className="flex items-start gap-2.5 p-3 text-xs border border-[var(--pos-warning)]/35 bg-[var(--pos-warning)]/10 text-[var(--pos-text)]"
              >
                <AlertTriangle className="w-4 h-4 text-[var(--pos-warning)] shrink-0 mt-0.5" />
                <span>
                  This item currently has{' '}
                  <strong className="font-mono-num">
                    {deleteTarget.currentStock ?? deleteTarget.quantityOnHand} {deleteTarget.unit}
                  </strong>{' '}
                  on hand. Deleting it will also remove its associated stock movement history.
                </span>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
