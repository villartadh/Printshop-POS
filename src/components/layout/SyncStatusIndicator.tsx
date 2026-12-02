import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Database,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import type { OfflineMutation } from '../../shared/types.ts';
import { Button, StatusIndicator } from '../ui/Primitives.tsx';

export type PwaSyncVisualState = 'online' | 'offline' | 'syncing' | 'pending' | 'error';

const MUTATION_LABELS: Record<OfflineMutation['type'], string> = {
  CREATE_TRANSACTION: 'POS Sale Checkout',
  ADJUST_INVENTORY: 'Inventory Stock Adjustment',
  UPDATE_JOB_STATUS: 'Print Job Update',
  CREATE_EXPENSE: 'Expense Entry',
};

function formatShortTime(iso: string | null): string {
  if (!iso) return 'Not yet synced';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not yet synced';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getPwaRuntimeLabel(): string {
  if (typeof window === 'undefined') return 'Browser Storage';
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isStandalone) return 'Installed PWA · Service Worker';
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    return navigator.serviceWorker.controller ? 'PWA Service Worker Active' : 'PWA Ready · IndexedDB';
  }
  return 'Browser IndexedDB Cache';
}

export const SyncStatusIndicator: React.FC = () => {
  const {
    isOnline,
    isSyncing,
    outbox,
    lastSyncedAt,
    offlineDbStatus,
    syncError,
    lastSyncEvent,
    dismissSyncEvent,
    refreshOfflineDbStatus,
    dismissOutboxMutation,
    syncNow,
    setActiveModule,
  } = useApp();

  const [open, setOpen] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastAnnouncedSyncRef = useRef<string | null>(null);

  const pwaRuntimeLabel = useMemo(() => getPwaRuntimeLabel(), []);

  const outboxPendingCount = outbox.filter(
    (m) => m.status === 'pending' || m.status === 'syncing',
  ).length;
  const outboxConflictCount = outbox.filter(
    (m) => m.status === 'conflict' || m.status === 'failed',
  ).length;

  const pendingCount = Math.max(outboxPendingCount, offlineDbStatus.pendingCount);
  const conflictCount = Math.max(outboxConflictCount, offlineDbStatus.conflictCount);
  const totalQueuedCount = Math.max(outbox.length, offlineDbStatus.outboxCount);

  const hasDbError =
    offlineDbStatus.availability === 'unavailable' && Boolean(offlineDbStatus.errorMessage);
  const hasIssue = conflictCount > 0 || Boolean(syncError) || hasDbError;

  const pwaSyncState: PwaSyncVisualState = isSyncing
    ? 'syncing'
    : !isOnline
      ? 'offline'
      : hasIssue
        ? 'error'
        : pendingCount > 0
          ? 'pending'
          : 'online';

  // Show an anchored header confirmation notice whenever pending local changes finish syncing
  useEffect(() => {
    if (!lastSyncEvent) {
      setBannerVisible(false);
      return;
    }
    const eventKey = `${lastSyncEvent.syncedAt}::${lastSyncEvent.count}`;
    if (lastAnnouncedSyncRef.current === eventKey) return;
    lastAnnouncedSyncRef.current = eventKey;
    setBannerVisible(true);

    const timer = window.setTimeout(() => {
      setBannerVisible(false);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [lastSyncEvent]);

  // Close popover on outside click or Escape key
  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const handleTogglePopover = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setBannerVisible(false);
        void refreshOfflineDbStatus();
      }
      return next;
    });
  };

  // Determine header button tone & concise label
  let buttonClasses =
    'border-[var(--pos-border)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] hover:bg-slate-50 dark:hover:bg-slate-800';
  let labelText = 'Online · Synced';
  let IconEl: React.ReactNode =
    offlineDbStatus.availability === 'ready' ? (
      <Wifi className="w-3.5 h-3.5 shrink-0 text-[var(--pos-success)]" />
    ) : (
      <Database className="w-3.5 h-3.5 shrink-0 text-[var(--pos-warning)]" />
    );

  if (pwaSyncState === 'syncing') {
    buttonClasses =
      'border-[var(--pos-primary)]/40 bg-[var(--pos-primary)]/10 text-[var(--pos-primary)]';
    labelText = totalQueuedCount > 0 ? `Syncing (${totalQueuedCount})` : 'Syncing…';
    IconEl = <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />;
  } else if (pwaSyncState === 'offline') {
    buttonClasses = 'border-[#D97706]/35 bg-[#D97706]/10 text-[#D97706]';
    labelText = totalQueuedCount > 0 ? `Offline (${totalQueuedCount})` : 'Offline';
    IconEl = <WifiOff className="w-3.5 h-3.5 shrink-0" />;
  } else if (pwaSyncState === 'error') {
    buttonClasses =
      'border-[var(--pos-error)]/40 bg-[var(--pos-error)]/10 text-[var(--pos-error)]';
    labelText =
      conflictCount > 0 ? `Sync Issue (${conflictCount})` : hasDbError ? 'DB Error' : 'Sync Issue';
    IconEl = <AlertTriangle className="w-3.5 h-3.5 shrink-0" />;
  } else if (pwaSyncState === 'pending') {
    buttonClasses =
      'border-[var(--pos-primary)]/40 bg-[var(--pos-primary)]/12 text-[var(--pos-primary)]';
    labelText = `Pending (${pendingCount})`;
    IconEl = <CloudUpload className="w-3.5 h-3.5 shrink-0" />;
  } else if (bannerVisible && lastSyncEvent) {
    buttonClasses =
      'border-[var(--pos-success)]/40 bg-[var(--pos-success)]/12 text-[var(--pos-success)]';
    labelText = `Online · Synced +${lastSyncEvent.count}`;
    IconEl = <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
  }

  const dbStatusTone =
    offlineDbStatus.availability === 'ready'
      ? 'success'
      : hasDbError
        ? 'error'
        : 'warning';
  const dbStatusLabel =
    offlineDbStatus.availability === 'ready'
      ? 'IndexedDB Ready'
      : hasDbError
        ? 'IndexedDB Error'
        : 'Unavailable';

  const ariaSummary = !isOnline
    ? `Offline mode, ${totalQueuedCount} pending changes, offline database ${dbStatusLabel}`
    : isSyncing
      ? `Synchronizing ${totalQueuedCount} local changes with server`
      : hasIssue
        ? `Sync status requires attention, ${conflictCount} conflicts`
        : pendingCount > 0
          ? `${pendingCount} local changes pending sync`
          : `Online and synced, offline database ${dbStatusLabel}`;

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={handleTogglePopover}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Offline database and sync status: ${ariaSummary}`}
        title={`PWA Sync & IndexedDB Monitor (${dbStatusLabel})`}
        data-db-status={offlineDbStatus.availability}
        data-sync-state={pwaSyncState}
        className={`h-9 px-2.5 rounded-lg border flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${buttonClasses}`}
      >
        {IconEl}
        <span className="hidden sm:inline font-mono-num">{labelText}</span>
        {totalQueuedCount > 0 && (
          <span className="sm:hidden font-mono-num font-semibold">{totalQueuedCount}</span>
        )}
      </button>

      {/* Non-blocking header sync completion notice when pending changes synchronize */}
      {bannerVisible && lastSyncEvent && !open && (
        <div
          role="status"
          aria-live="polite"
          style={{ borderRadius: 'calc(var(--pos-radius) + 2px)' }}
          className="absolute right-0 mt-1.5 w-[min(90vw,20rem)] bg-[var(--pos-surface)] border border-[var(--pos-success)]/35 shadow-lg px-3.5 py-2.5 z-50 flex items-start justify-between gap-2.5 text-xs"
        >
          <div className="flex items-start gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-[var(--pos-success)] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold text-[var(--pos-text)]">
                Pending changes synchronized
              </div>
              <p className="text-[11px] text-[var(--pos-text-muted)] mt-0.5">
                Synced {lastSyncEvent.summary} with the server at{' '}
                <span className="font-mono-num">{formatShortTime(lastSyncEvent.syncedAt)}</span>.
              </p>
              <button
                type="button"
                onClick={() => {
                  setBannerVisible(false);
                  setOpen(true);
                  void refreshOfflineDbStatus();
                }}
                className="text-[11px] font-medium text-[var(--pos-primary)] hover:underline mt-1 cursor-pointer"
              >
                View database &amp; sync status
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setBannerVisible(false);
              dismissSyncEvent();
            }}
            aria-label="Dismiss sync notification"
            className="p-1 rounded text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Offline Database & Sync Monitor Popover */}
      {open && (
        <div
          role="dialog"
          aria-label="Offline database and sync monitor"
          style={{ borderRadius: 'calc(var(--pos-radius) + 2px)' }}
          className="absolute right-0 mt-1.5 w-[min(92vw,23rem)] max-h-[75dvh] flex flex-col bg-[var(--pos-surface)] border border-[var(--pos-border)] shadow-xl z-50 overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-[var(--pos-border)] flex items-center justify-between gap-2 shrink-0">
            <div>
              <h2 className="text-sm font-semibold text-[var(--pos-text)]">
                PWA Sync &amp; Offline Database
              </h2>
              <p className="text-[11px] text-[var(--pos-text-muted)] font-mono-num">
                {offlineDbStatus.dbName}
              </p>
            </div>
            <StatusIndicator
              tone={
                isSyncing
                  ? 'info'
                  : !isOnline
                    ? 'warning'
                    : hasIssue
                      ? 'error'
                      : 'success'
              }
              label={
                isSyncing
                  ? 'Syncing'
                  : !isOnline
                    ? 'Offline'
                    : hasIssue
                      ? 'Attention'
                      : 'Online'
              }
            />
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--pos-border)]">
            {lastSyncEvent && (
              <div className="px-4 py-2.5 bg-[var(--pos-success)]/[0.08] flex items-start justify-between gap-2 text-xs">
                <div className="flex items-start gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-[var(--pos-success)] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--pos-text)]">
                      Last upload completed
                    </div>
                    <div className="text-[11px] text-[var(--pos-text-muted)] font-mono-num">
                      {lastSyncEvent.summary} · {formatShortTime(lastSyncEvent.syncedAt)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={dismissSyncEvent}
                  aria-label="Clear recent sync notice"
                  className="p-1 rounded text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Offline DB Telemetry Rows */}
            <div className="px-4 py-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--pos-text-muted)]">PWA Mode</span>
                <span className="font-mono-num text-[var(--pos-text)] font-medium">
                  {pwaRuntimeLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--pos-text-muted)]">Offline DB Engine</span>
                <StatusIndicator tone={dbStatusTone} label={dbStatusLabel} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--pos-text-muted)]">Cached Store Snapshot</span>
                <span className="font-mono-num text-[var(--pos-text)] font-medium">
                  {offlineDbStatus.hasCachedSnapshot
                    ? `Cached (${formatShortTime(offlineDbStatus.snapshotSavedAt)})`
                    : 'Not cached yet'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--pos-text-muted)]">Pending Local Changes</span>
                <span className="font-mono-num font-semibold text-[var(--pos-text)]">
                  {pendingCount} pending · {conflictCount} conflict{conflictCount === 1 ? '' : 's'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--pos-text-muted)]">Last Server Sync</span>
                <span className="font-mono-num text-[var(--pos-text)]">
                  {formatShortTime(lastSyncedAt)}
                </span>
              </div>
            </div>

            {(syncError || offlineDbStatus.errorMessage) && (
              <div className="px-4 py-2.5 bg-[var(--pos-error)]/[0.08] text-xs text-[var(--pos-error)]">
                <div className="font-semibold">Sync / Storage Notice</div>
                <p className="text-[11px] mt-0.5">
                  {syncError || offlineDbStatus.errorMessage}
                </p>
              </div>
            )}

            {/* Pending / Conflict Outbox List */}
            {outbox.length > 0 ? (
              <div className="px-4 py-3 space-y-2">
                <div className="text-[11px] font-semibold text-[var(--pos-text)]">
                  Queued Local Mutations ({outbox.length})
                </div>
                <div className="divide-y divide-[var(--pos-border)] border border-[var(--pos-border)] rounded-lg overflow-hidden">
                  {outbox.slice(0, 6).map((mut) => {
                    const isConflict = mut.status === 'conflict' || mut.status === 'failed';
                    return (
                      <div
                        key={mut.id}
                        className="px-3 py-2 flex items-start justify-between gap-2 text-[11px] bg-[var(--pos-bg)]/50"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--pos-text)] truncate">
                            {MUTATION_LABELS[mut.type] || mut.type}
                          </div>
                          <div className="text-[var(--pos-text-muted)] font-mono-num">
                            {isConflict ? 'Conflict' : 'Queued'} · {formatShortTime(mut.createdAt)}
                          </div>
                          {mut.errorMessage && (
                            <div className="text-[var(--pos-error)] mt-0.5 truncate">
                              {mut.errorMessage}
                            </div>
                          )}
                        </div>
                        {isConflict && (
                          <button
                            type="button"
                            onClick={() => void dismissOutboxMutation(mut.id)}
                            title="Discard failed local change"
                            aria-label={`Remove failed ${MUTATION_LABELS[mut.type] || mut.type}`}
                            className="p-1 rounded text-[var(--pos-text-muted)] hover:text-[var(--pos-error)] cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="px-4 py-4 text-center text-xs text-[var(--pos-text-muted)]">
                No un-synced local changes in the offline outbox.
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-2.5 border-t border-[var(--pos-border)] bg-[var(--pos-bg)] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                loading={isSyncing}
                disabled={!isOnline}
                onClick={() => void syncNow({ includeConflicts: true })}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {outbox.length > 0 ? `Sync Now (${outbox.length})` : 'Sync Now'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refreshOfflineDbStatus()}
              >
                Check DB
              </Button>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setActiveModule('sync-manager');
                }}
                className="text-xs font-semibold text-[var(--pos-primary)] hover:underline cursor-pointer"
              >
                Sync Manager
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setActiveModule('settings');
                }}
                className="text-xs font-medium text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] hover:underline cursor-pointer"
              >
                Sync Settings →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
