import React, { useMemo } from 'react';
import { ClipboardList, PackageCheck } from 'lucide-react';
import { getItemsBelowReorderThreshold } from '../../shared/inventoryModel.ts';
import type { InventoryItem } from '../../types/inventory.ts';
import { Button, Card, StatusIndicator } from '../ui/Primitives.tsx';

export interface BelowReorderInventoryWidgetProps {
  items: InventoryItem[];
  canModifyInventory?: boolean;
  maxVisibleItems?: number;
  onInspectStock?: () => void;
  onGenerateReorder?: (scope: 'below_minimum' | 'all_low_stock') => void;
  className?: string;
}

export const BelowReorderInventoryWidget: React.FC<BelowReorderInventoryWidgetProps> = ({
  items,
  canModifyInventory = false,
  maxVisibleItems = 6,
  onInspectStock,
  onGenerateReorder,
  className = '',
}) => {
  const entries = useMemo(() => getItemsBelowReorderThreshold(items), [items]);

  const outOfStockCount = useMemo(
    () => entries.filter((e) => e.severity === 'out_of_stock').length,
    [entries],
  );
  const criticalCount = useMemo(
    () => entries.filter((e) => e.severity === 'critical_below_min').length,
    [entries],
  );

  const visibleEntries = entries.slice(0, Math.max(1, maxVisibleItems));
  const hiddenCount = Math.max(0, entries.length - visibleEntries.length);

  return (
    <Card
      data-testid="dashboard-below-reorder-widget"
      className={`flex flex-col justify-between space-y-3 ${className}`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--pos-text)]">
            Below Reorder Threshold
          </h2>
          <p className="text-xs text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
            {entries.length === 0
              ? `${items.length} tracked ${items.length === 1 ? 'item' : 'items'} healthy`
              : `${entries.length} ${entries.length === 1 ? 'item' : 'items'} need restock${
                  outOfStockCount > 0 ? ` · ${outOfStockCount} out of stock` : ''
                }${criticalCount > 0 ? ` · ${criticalCount} critical` : ''}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {canModifyInventory && entries.length > 0 && onGenerateReorder && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onGenerateReorder(
                  outOfStockCount > 0 || criticalCount > 0
                    ? 'below_minimum'
                    : 'all_low_stock',
                )
              }
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Reorder List
            </Button>
          )}
          {onInspectStock && (
            <Button variant="ghost" size="sm" onClick={onInspectStock}>
              Inspect Stock
            </Button>
          )}
        </div>
      </div>

      {/* Body */}
      {entries.length === 0 ? (
        <div
          data-testid="below-reorder-empty"
          className="flex-1 flex flex-col items-center justify-center py-8 px-3 text-center space-y-2 border-t border-[var(--pos-border)]"
        >
          <PackageCheck className="w-6 h-6 text-[#16A34A]" />
          <p className="text-sm font-medium text-[var(--pos-text)]">
            All inventory items are above their reorder threshold
          </p>
          <p className="text-xs text-[var(--pos-text-muted)] max-w-xs">
            Supplies and products drop into this watchlist immediately when stock reaches or falls
            below reorder level.
          </p>
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-between border-t border-[var(--pos-border)]">
          <div className="divide-y divide-[var(--pos-border)]">
            {visibleEntries.map((entry) => {
              const barColorClass =
                entry.severity === 'out_of_stock' || entry.severity === 'critical_below_min'
                  ? 'bg-[#DC2626]'
                  : 'bg-[#D97706]';

              const statusTone =
                entry.severity === 'out_of_stock' || entry.severity === 'critical_below_min'
                  ? 'error'
                  : 'warning';

              const statusLabel =
                entry.severity === 'out_of_stock'
                  ? 'Out of stock'
                  : entry.severity === 'critical_below_min'
                    ? 'Below min'
                    : 'Below reorder';

              return (
                <div
                  key={entry.inventoryItemId}
                  data-testid={`below-reorder-row-${entry.inventoryItemId}`}
                  className="py-2.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--pos-text)] truncate">
                        {entry.name}
                      </div>
                      <div className="text-[11px] text-[var(--pos-text-muted)] font-mono-num truncate">
                        {entry.sku ? `${entry.sku} · ` : ''}
                        {entry.category}
                        {entry.supplierName !== 'Unassigned Supplier'
                          ? ` · ${entry.supplierName}`
                          : ''}
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-0.5">
                      <StatusIndicator tone={statusTone} label={statusLabel} />
                      <div className="text-xs font-mono-num text-[var(--pos-text-muted)]">
                        <strong className="text-[var(--pos-text)]">
                          {entry.currentStock}
                        </strong>{' '}
                        / {entry.reorderThreshold} {entry.unit}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <div
                      aria-hidden="true"
                      className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${barColorClass}`}
                        style={{ width: `${entry.stockRatioPercent}%` }}
                      />
                    </div>
                    <span className="text-[11px] font-mono-num text-[var(--pos-text-muted)] shrink-0">
                      {entry.deficit > 0
                        ? `Short ${entry.deficit} ${entry.unit}`
                        : `At threshold · Order +${entry.suggestedOrderQty}`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {hiddenCount > 0 && onInspectStock && (
            <div className="pt-2.5 mt-1 border-t border-[var(--pos-border)] flex items-center justify-between text-xs">
              <span className="text-[var(--pos-text-muted)] font-mono-num">
                +{hiddenCount} more {hiddenCount === 1 ? 'item' : 'items'} below threshold
              </span>
              <button
                type="button"
                onClick={onInspectStock}
                className="font-medium text-[var(--pos-accent-text)] hover:underline cursor-pointer"
              >
                View all in Inventory
              </button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
};
