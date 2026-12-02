import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Database,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { getDiagnosticLogs } from '../../services/offlineDb.ts';
import { formatCurrency } from '../../shared/pricingEngine.ts';
import {
  buildEditedMutationPayload,
  computeOfflineSyncCounts,
  filterOfflineMutations,
  summarizeOfflineMutation,
  type MutationEditDraft,
  type OfflineMutationSummary,
  type OfflineSyncFilter,
} from '../../shared/offlineSyncModel.ts';
import type {
  DiagnosticLogEntry,
  OfflineMutation,
  Transaction,
  TransactionPaymentStatus,
} from '../../shared/types.ts';
import type { StockMovementType } from '../../types/inventory.ts';
import { Button, Card, Input, Select, StatusIndicator } from '../../components/ui/Primitives.tsx';
import { EmptyState, Modal } from '../../components/ui/Overlays.tsx';

export interface OfflineSyncManagerProps {
  embedded?: boolean;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not yet synced';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not yet synced';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const OfflineSyncManager: React.FC<OfflineSyncManagerProps> = ({
  embedded = false,
}) => {
  const {
    isOnline,
    isSyncing,
    outbox,
    inventory,
    settings,
    lastSyncedAt,
    offlineDbStatus,
    syncError,
    refreshOfflineDbStatus,
    retryOutboxMutation,
    updateOutboxMutationPayload,
    dismissOutboxMutation,
    syncNow,
    notify,
  } = useApp();

  const taxCurr = settings.taxAndCurrency;

  const [filter, setFilter] = useState<OfflineSyncFilter>('all');
  const [search, setSearch] = useState('');
  const [diagnostics, setDiagnostics] = useState<DiagnosticLogEntry[]>([]);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [discardingId, setDiscardingId] = useState<string | null>(null);

  // Conflict resolution / payload edit modal state
  const [resolvingMutation, setResolvingMutation] = useState<OfflineMutation | null>(null);
  const [editDraft, setEditDraft] = useState<MutationEditDraft>({});
  const [regenerateId, setRegenerateId] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [submittingResolve, setSubmittingResolve] = useState(false);

  const loadDiagnostics = useCallback(async () => {
    const entries = await getDiagnosticLogs();
    setDiagnostics(entries);
  }, []);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics, outbox.length, lastSyncedAt]);

  const counts = useMemo(() => computeOfflineSyncCounts(outbox), [outbox]);

  const summaries = useMemo(
    () => outbox.map((mut) => summarizeOfflineMutation(mut, inventory)),
    [outbox, inventory],
  );

  const visibleSummaries = useMemo(
    () => filterOfflineMutations(summaries, { filter, query: search }),
    [summaries, filter, search],
  );

  const mutationById = useMemo(
    () => new Map(outbox.map((m) => [m.id, m])),
    [outbox],
  );

  const openResolveModal = (mut: OfflineMutation) => {
    setResolveError(null);
    setRegenerateId(false);
    setShowRawJson(false);

    if (mut.type === 'CREATE_TRANSACTION' && mut.payload && typeof mut.payload === 'object') {
      const txn = mut.payload as Partial<Transaction>;
      setEditDraft({
        receiptNumber: txn.receiptNumber || '',
        useWalkInCustomer: !txn.customerId,
        resetLoyaltyRedemption: false,
        paymentStatus: txn.paymentStatus || 'paid',
        totalAmount: Number(txn.totalAmount ?? 0),
        amountPaid: Number(txn.amountPaid ?? 0),
        notes: txn.notes || '',
        rawPayloadJson: JSON.stringify(mut.payload, null, 2),
      });
    } else if (mut.type === 'ADJUST_INVENTORY' && mut.payload && typeof mut.payload === 'object') {
      const adj = mut.payload as {
        movementType?: StockMovementType;
        quantityDelta?: number;
        reference?: string;
        note?: string;
      };
      setEditDraft({
        movementType: adj.movementType || 'adjustment',
        quantityDelta: Number(adj.quantityDelta ?? 0),
        reference: adj.reference || '',
        note: adj.note || '',
        rawPayloadJson: JSON.stringify(mut.payload, null, 2),
      });
    } else {
      setEditDraft({
        rawPayloadJson: JSON.stringify(mut.payload ?? {}, null, 2),
      });
    }

    setResolvingMutation(mut);
  };

  const handleRetrySingle = async (id: string) => {
    setRetryingId(id);
    try {
      await retryOutboxMutation(id);
      await loadDiagnostics();
    } finally {
      setRetryingId(null);
    }
  };

  const handleDiscardSingle = async (id: string) => {
    setDiscardingId(id);
    try {
      await dismissOutboxMutation(id);
      notify('Discarded local queued change and kept server state.', 'info');
      await loadDiagnostics();
    } finally {
      setDiscardingId(null);
    }
  };

  const handleSaveAndRetryResolution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingMutation) return;

    const draftToApply: MutationEditDraft = showRawJson
      ? { rawPayloadJson: editDraft.rawPayloadJson }
      : {
          ...editDraft,
          rawPayloadJson: undefined,
        };

    const built = buildEditedMutationPayload(resolvingMutation, draftToApply);
    if (built.error) {
      setResolveError(built.error);
      return;
    }

    setSubmittingResolve(true);
    setResolveError(null);
    try {
      if (isOnline) {
        await retryOutboxMutation(resolvingMutation.id, {
          editedPayload: built.payload,
          regenerateMutationId: regenerateId,
        });
      } else {
        await updateOutboxMutationPayload(resolvingMutation.id, built.payload, {
          regenerateMutationId: regenerateId,
        });
        notify('Saved updated payload locally. Will sync once back online.', 'info');
      }
      setResolvingMutation(null);
      await loadDiagnostics();
    } catch (err) {
      setResolveError(err instanceof Error ? err.message : 'Unable to save resolution.');
    } finally {
      setSubmittingResolve(false);
    }
  };

  const resolvingSummary: OfflineMutationSummary | null = resolvingMutation
    ? summarizeOfflineMutation(resolvingMutation, inventory)
    : null;

  return (
    <div className="space-y-4">
      {!embedded && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[var(--pos-text)]">
              Offline Sync Manager
            </h1>
            <p className="text-xs text-[var(--pos-text-muted)] mt-0.5">
              Inspect queued IndexedDB transactions, retry uploads after reconnection, and manually resolve server sync conflicts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void refreshOfflineDbStatus();
                void loadDiagnostics();
              }}
            >
              <Database className="w-3.5 h-3.5" />
              Refresh Queue
            </Button>
            <Button
              type="button"
              size="sm"
              loading={isSyncing}
              disabled={!isOnline || counts.total === 0}
              onClick={() => void syncNow({ includeConflicts: true })}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {counts.total > 0 ? `Retry All Sync (${counts.total})` : 'All Synced'}
            </Button>
          </div>
        </div>
      )}

      {/* Telemetry Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="space-y-1.5">
          <div className="text-xs font-medium text-[var(--pos-text-muted)] flex items-center justify-between">
            <span>Network &amp; IndexedDB</span>
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-[var(--pos-success)]" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[var(--pos-warning)]" />
            )}
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <StatusIndicator
              tone={
                isSyncing
                  ? 'info'
                  : !isOnline
                    ? 'warning'
                    : counts.conflicts > 0
                      ? 'error'
                      : 'success'
              }
              label={
                isSyncing
                  ? 'Syncing'
                  : !isOnline
                    ? 'Offline Mode'
                    : counts.conflicts > 0
                      ? 'Conflicts Found'
                      : 'Online & Connected'
              }
            />
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] font-mono-num">
            {offlineDbStatus.dbName} ·{' '}
            {offlineDbStatus.availability === 'ready' ? 'DB Ready' : 'DB Unavailable'}
          </div>
        </Card>

        <Card className="space-y-1">
          <div className="text-xs font-medium text-[var(--pos-text-muted)]">
            Pending Queued Changes
          </div>
          <div className="text-2xl font-bold font-mono-num text-[var(--pos-text)]">
            {counts.pending}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)]">
            Waiting for upload when online
          </div>
        </Card>

        <Card className="space-y-1">
          <div className="text-xs font-medium text-[var(--pos-text-muted)]">
            Conflicts &amp; Failed Syncs
          </div>
          <div
            className={`text-2xl font-bold font-mono-num ${
              counts.conflicts > 0 ? 'text-[var(--pos-error)]' : 'text-[var(--pos-success)]'
            }`}
          >
            {counts.conflicts}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)]">
            {counts.conflicts > 0
              ? 'Requires manual review or retry'
              : 'No conflicting mutations'}
          </div>
        </Card>

        <Card className="space-y-1">
          <div className="text-xs font-medium text-[var(--pos-text-muted)]">
            Last Server Sync
          </div>
          <div className="text-sm font-semibold font-mono-num text-[var(--pos-text)] pt-1">
            {formatDateTime(lastSyncedAt)}
          </div>
          <div className="text-[11px] text-[var(--pos-text-muted)] font-mono-num">
            {offlineDbStatus.hasCachedSnapshot
              ? `Snapshot cached`
              : 'Snapshot not cached'}
          </div>
        </Card>
      </div>

      {/* Conflict / Sync Notice Banner */}
      {(counts.conflicts > 0 || syncError) && (
        <div
          role="alert"
          style={{ borderRadius: 'var(--pos-radius)' }}
          className="px-4 py-3 border border-[var(--pos-error)]/35 bg-[var(--pos-error)]/[0.08] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[var(--pos-error)] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--pos-text)]">
                {counts.conflicts > 0
                  ? `${counts.conflicts} offline ${
                      counts.conflicts === 1 ? 'change failed' : 'changes failed'
                    } during synchronization`
                  : 'Synchronization Warning'}
              </div>
              <p className="text-[11px] text-[var(--pos-text-muted)] mt-0.5">
                {syncError ||
                  'Use Resolve Conflict to inspect the server rejection reason, adjust conflicting fields, retry upload, or discard local changes.'}
              </p>
            </div>
          </div>
          {isOnline && counts.conflicts > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={isSyncing}
              onClick={() => void syncNow({ includeConflicts: true })}
              className="whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Conflicts
            </Button>
          )}
        </div>
      )}

      {/* Filter Toolbar & Outbox Queue */}
      <Card className="p-0 overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--pos-border)] flex flex-wrap items-center justify-between gap-3 bg-[var(--pos-bg)]">
          <div
            role="tablist"
            aria-label="Filter offline queue"
            style={{ borderRadius: 'var(--pos-radius)' }}
            className="inline-flex items-center gap-1 p-1 bg-[var(--pos-surface)] border border-[var(--pos-border)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              onClick={() => setFilter('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap transition-colors ${
                filter === 'all'
                  ? 'bg-[var(--pos-primary)] text-white'
                  : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
              }`}
            >
              All ({counts.total})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'conflicts'}
              onClick={() => setFilter('conflicts')}
              className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap transition-colors ${
                filter === 'conflicts'
                  ? 'bg-[var(--pos-error)] text-white'
                  : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
              }`}
            >
              Conflicts ({counts.conflicts})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'pending'}
              onClick={() => setFilter('pending')}
              className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap transition-colors ${
                filter === 'pending'
                  ? 'bg-[var(--pos-primary)] text-white'
                  : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
              }`}
            >
              Pending ({counts.pending})
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Input
              aria-label="Search queued sync mutations"
              leftIcon={<Search className="w-3.5 h-3.5" />}
              placeholder="Search receipt #, customer, error..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={search ? 'pr-8' : ''}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear queue search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] cursor-pointer p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {visibleSummaries.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={
                counts.total === 0 ? (
                  <CheckCircle2 className="w-5 h-5 text-[var(--pos-success)]" />
                ) : (
                  <CloudUpload className="w-5 h-5" />
                )
              }
              title={
                counts.total === 0
                  ? 'All local transactions & stock updates are synchronized'
                  : 'No matching queued mutations'
              }
              description={
                counts.total === 0
                  ? 'When offline mode queues a checkout or stock adjustment in IndexedDB, it will appear here for live monitoring and conflict resolution.'
                  : 'Clear the search box or switch tabs to view queued items.'
              }
              actionLabel={counts.total > 0 ? 'Show All Queued Items' : undefined}
              onAction={
                counts.total > 0
                  ? () => {
                      setFilter('all');
                      setSearch('');
                    }
                  : undefined
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-[var(--pos-border)]">
            {visibleSummaries.map((item) => {
              const rawMut = mutationById.get(item.id);
              const isBusy =
                isSyncing || retryingId === item.id || discardingId === item.id;
              return (
                <div
                  key={item.id}
                  data-testid={`sync-queue-item-${item.id}`}
                  className={`p-4 flex flex-col gap-3 ${
                    item.isConflict ? 'bg-[var(--pos-error)]/[0.03]' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusIndicator
                          tone={
                            item.isConflict
                              ? 'error'
                              : item.status === 'syncing'
                                ? 'info'
                                : 'warning'
                          }
                          label={
                            item.isConflict
                              ? 'Conflict'
                              : item.status === 'syncing'
                                ? 'Syncing'
                                : 'Pending Sync'
                          }
                        />
                        <span className="text-xs font-medium text-[var(--pos-text-muted)]">
                          {item.typeLabel}
                        </span>
                        <span className="text-[11px] text-[var(--pos-text-muted)] font-mono-num">
                          · {formatDateTime(item.createdAt)}
                        </span>
                        {item.retryCount > 0 && (
                          <span className="text-[11px] text-[var(--pos-text-muted)] font-mono-num">
                            · {item.retryCount} {item.retryCount === 1 ? 'retry' : 'retries'}
                          </span>
                        )}
                      </div>

                      <div className="text-sm font-semibold text-[var(--pos-text)]">
                        {item.title}
                      </div>

                      <div className="text-xs text-[var(--pos-text-muted)] font-mono-num flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{item.subtitle}</span>
                        {item.amount !== null && (
                          <span>
                            · Total {formatCurrency(item.amount, taxCurr)}
                          </span>
                        )}
                        <span>· ID {item.clientMutationId}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant={item.isConflict ? 'outline' : 'primary'}
                        loading={retryingId === item.id}
                        disabled={!isOnline || isBusy}
                        onClick={() => void handleRetrySingle(item.id)}
                        aria-label={`Retry sync for ${item.title}`}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retry
                      </Button>
                      {rawMut && (
                        <Button
                          type="button"
                          size="sm"
                          variant={item.isConflict ? 'primary' : 'outline'}
                          disabled={isBusy}
                          onClick={() => openResolveModal(rawMut)}
                          aria-label={`Resolve conflict for ${item.title}`}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          {item.isConflict ? 'Resolve Conflict' : 'Inspect / Edit'}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        loading={discardingId === item.id}
                        disabled={isBusy}
                        onClick={() => void handleDiscardSingle(item.id)}
                        aria-label={`Discard local change ${item.title}`}
                        className="text-[var(--pos-error)] hover:bg-[var(--pos-error)]/10 hover:text-[var(--pos-error)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Discard
                      </Button>
                    </div>
                  </div>

                  {item.errorMessage && (
                    <div
                      style={{ borderRadius: 'var(--pos-radius)' }}
                      className="px-3 py-2 border border-[var(--pos-error)]/30 bg-[var(--pos-error)]/[0.06] text-xs space-y-1"
                    >
                      <div className="font-semibold text-[var(--pos-error)]">
                        Server Rejection: {item.errorMessage}
                      </div>
                      <div className="text-[11px] text-[var(--pos-text-muted)]">
                        Resolution hint: {item.diagnosisHint}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Diagnostic Logs Drawer / Toggle */}
      <Card className="p-0 overflow-hidden">
        <button
          type="button"
          onClick={() => {
            setShowDiagnostics((v) => !v);
            void loadDiagnostics();
          }}
          aria-expanded={showDiagnostics}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-[var(--pos-text)] hover:bg-[var(--pos-bg)] transition-colors cursor-pointer"
        >
          <span>Sync &amp; IndexedDB Event Log ({diagnostics.length})</span>
          <span className="text-[var(--pos-primary)]">
            {showDiagnostics ? 'Hide Log' : 'Show Log'}
          </span>
        </button>

        {showDiagnostics && (
          <div className="border-t border-[var(--pos-border)] max-h-60 overflow-y-auto divide-y divide-[var(--pos-border)]">
            {diagnostics.length === 0 ? (
              <div className="p-4 text-xs text-[var(--pos-text-muted)] text-center">
                No sync diagnostic events recorded yet.
              </div>
            ) : (
              diagnostics.map((entry) => (
                <div
                  key={entry.id}
                  className="px-4 py-2 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <span
                      className={`font-semibold uppercase text-[10px] mr-2 ${
                        entry.level === 'error'
                          ? 'text-[var(--pos-error)]'
                          : entry.level === 'warn'
                            ? 'text-[var(--pos-warning)]'
                            : 'text-[var(--pos-text-muted)]'
                      }`}
                    >
                      {entry.level}
                    </span>
                    <span className="text-[var(--pos-text)]">{entry.message}</span>
                  </div>
                  <span className="text-[11px] font-mono-num text-[var(--pos-text-muted)] shrink-0">
                    {formatDateTime(entry.timestamp)}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </Card>

      {/* Conflict Resolution Modal */}
      <Modal
        open={Boolean(resolvingMutation)}
        onClose={() => {
          if (!submittingResolve) setResolvingMutation(null);
        }}
        title={
          resolvingSummary?.isConflict
            ? 'Resolve Offline Sync Conflict'
            : 'Inspect & Edit Queued Mutation'
        }
        subtitle={
          resolvingSummary
            ? `${resolvingSummary.typeLabel} · ${resolvingSummary.title}`
            : undefined
        }
        maxWidth="lg"
        footer={
          resolvingMutation ? (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={submittingResolve}
                onClick={async () => {
                  const id = resolvingMutation.id;
                  setResolvingMutation(null);
                  await handleDiscardSingle(id);
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Keep Server State (Discard Local)
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={submittingResolve}
                  onClick={() => setResolvingMutation(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  form="resolve-sync-conflict-form"
                  size="sm"
                  loading={submittingResolve}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {isOnline ? 'Apply Fix & Retry Sync' : 'Save Local Fix'}
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {resolvingMutation && resolvingSummary && (
          <form
            id="resolve-sync-conflict-form"
            onSubmit={(e) => void handleSaveAndRetryResolution(e)}
            className="space-y-4"
          >
            {resolvingSummary.errorMessage && (
              <div
                style={{ borderRadius: 'var(--pos-radius)' }}
                className="p-3 border border-[var(--pos-error)]/30 bg-[var(--pos-error)]/[0.08] text-xs space-y-1"
              >
                <div className="font-semibold text-[var(--pos-error)]">
                  Server Error: {resolvingSummary.errorMessage}
                </div>
                <div className="text-[var(--pos-text-muted)]">
                  {resolvingSummary.diagnosisHint}
                </div>
              </div>
            )}

            {resolveError && (
              <div
                style={{ borderRadius: 'var(--pos-radius)' }}
                className="p-2.5 border border-[var(--pos-error)]/40 bg-[var(--pos-error)]/10 text-xs text-[var(--pos-error)]"
              >
                {resolveError}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono-num text-[var(--pos-text-muted)]">
                Mutation ID: {resolvingMutation.clientMutationId}
              </span>
              <button
                type="button"
                onClick={() => setShowRawJson((v) => !v)}
                className="font-medium text-[var(--pos-primary)] hover:underline cursor-pointer"
              >
                {showRawJson ? 'Switch to Guided Fields' : 'Edit Raw JSON Payload'}
              </button>
            </div>

            {showRawJson ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="raw-sync-payload-json"
                  className="block text-xs font-medium text-[var(--pos-text)]"
                >
                  Queued Payload JSON
                </label>
                <textarea
                  id="raw-sync-payload-json"
                  rows={10}
                  value={editDraft.rawPayloadJson ?? ''}
                  onChange={(e) =>
                    setEditDraft((prev) => ({ ...prev, rawPayloadJson: e.target.value }))
                  }
                  style={{ borderRadius: 'var(--pos-radius)' }}
                  className="w-full p-2.5 text-xs font-mono bg-[var(--pos-surface)] border border-[var(--pos-border)] text-[var(--pos-text)] focus:outline-none focus:border-[var(--pos-primary)]"
                />
              </div>
            ) : resolvingMutation.type === 'CREATE_TRANSACTION' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Receipt Number"
                    value={editDraft.receiptNumber ?? ''}
                    onChange={(e) =>
                      setEditDraft((prev) => ({ ...prev, receiptNumber: e.target.value }))
                    }
                  />
                  <Select
                    label="Payment Status"
                    value={editDraft.paymentStatus ?? 'paid'}
                    onChange={(e) =>
                      setEditDraft((prev) => ({
                        ...prev,
                        paymentStatus: e.target.value as TransactionPaymentStatus,
                      }))
                    }
                    options={[
                      { value: 'paid', label: 'Paid' },
                      { value: 'partial', label: 'Partial' },
                      { value: 'unpaid', label: 'Unpaid' },
                    ]}
                  />
                  <Input
                    label={`Total Amount (${taxCurr.currencySymbol})`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={editDraft.totalAmount ?? 0}
                    onChange={(e) =>
                      setEditDraft((prev) => ({
                        ...prev,
                        totalAmount: Number(e.target.value),
                      }))
                    }
                  />
                  <Input
                    label={`Amount Paid (${taxCurr.currencySymbol})`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={editDraft.amountPaid ?? 0}
                    onChange={(e) =>
                      setEditDraft((prev) => ({
                        ...prev,
                        amountPaid: Number(e.target.value),
                      }))
                    }
                  />
                </div>

                <Input
                  label="Order / Resolution Note"
                  value={editDraft.notes ?? ''}
                  onChange={(e) =>
                    setEditDraft((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  placeholder="Optional resolution note on receipt"
                />

                <div
                  style={{ borderRadius: 'var(--pos-radius)' }}
                  className="p-3 border border-[var(--pos-border)] bg-[var(--pos-bg)] space-y-2 text-xs"
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editDraft.useWalkInCustomer)}
                      onChange={(e) =>
                        setEditDraft((prev) => ({
                          ...prev,
                          useWalkInCustomer: e.target.checked,
                        }))
                      }
                      className="h-3.5 w-3.5 accent-[var(--pos-primary)] cursor-pointer"
                    />
                    <span>Re-assign to Walk-in Customer (clears missing customer reference)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editDraft.resetLoyaltyRedemption)}
                      onChange={(e) =>
                        setEditDraft((prev) => ({
                          ...prev,
                          resetLoyaltyRedemption: e.target.checked,
                        }))
                      }
                      className="h-3.5 w-3.5 accent-[var(--pos-primary)] cursor-pointer"
                    />
                    <span>Reset redeemed loyalty points to 0 (fixes stale point balance conflict)</span>
                  </label>
                </div>
              </div>
            ) : resolvingMutation.type === 'ADJUST_INVENTORY' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  label="Movement Type"
                  value={editDraft.movementType ?? 'adjustment'}
                  onChange={(e) =>
                    setEditDraft((prev) => ({
                      ...prev,
                      movementType: e.target.value as StockMovementType,
                    }))
                  }
                  options={[
                    { value: 'purchase', label: 'Purchase / Restock' },
                    { value: 'adjustment', label: 'Adjustment' },
                    { value: 'usage', label: 'Production Usage' },
                    { value: 'damage', label: 'Damaged / Spoilage' },
                    { value: 'return', label: 'Customer Return' },
                  ]}
                />
                <Input
                  label="Quantity"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={editDraft.quantityDelta ?? 0}
                  onChange={(e) =>
                    setEditDraft((prev) => ({
                      ...prev,
                      quantityDelta: Number(e.target.value),
                    }))
                  }
                />
                <Input
                  label="Reference"
                  value={editDraft.reference ?? ''}
                  onChange={(e) =>
                    setEditDraft((prev) => ({ ...prev, reference: e.target.value }))
                  }
                />
                <Input
                  label="Note"
                  value={editDraft.note ?? ''}
                  onChange={(e) =>
                    setEditDraft((prev) => ({ ...prev, note: e.target.value }))
                  }
                />
              </div>
            ) : null}

            <label className="flex items-center gap-2 text-xs text-[var(--pos-text)] cursor-pointer">
              <input
                type="checkbox"
                checked={regenerateId}
                onChange={(e) => setRegenerateId(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--pos-primary)] cursor-pointer"
              />
              <span>Generate fresh client mutation ID for retry</span>
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
};
