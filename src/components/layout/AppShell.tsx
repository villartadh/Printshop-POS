import React, { useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { ErrorState, LoadingState } from '../ui/Overlays.tsx';
import { DesktopSidebar } from './DesktopSidebar.tsx';
import { TopUtilityBar } from './TopUtilityBar.tsx';
import { MobileBottomNav } from './MobileBottomNav.tsx';
import { GlobalSearchModal } from './GlobalSearchModal.tsx';
import { ReorderRequestModal } from '../inventory/ReorderRequestModal.tsx';
import { OffHoursAlertSettingsModal } from '../inventory/OffHoursAlertSettingsModal.tsx';
import { HelpToolkitPanel } from '../help/HelpToolkitPanel.tsx';
import { DashboardModule } from '../../modules/dashboard/DashboardModule.tsx';
import { PosModule } from '../../modules/pos/PosModule.tsx';
import { PrintJobsModule } from '../../modules/jobs/PrintJobsModule.tsx';
import { ServicesModule } from '../../modules/services/ServicesModule.tsx';
import { InventoryModule } from '../../modules/inventory/InventoryModule.tsx';
import { SuppliersModule } from '../../modules/suppliers/SuppliersModule.tsx';
import { CustomersModule } from '../../modules/customers/CustomersModule.tsx';
import { ExpensesReportsModule } from '../../modules/finance/ExpensesReportsModule.tsx';
import { ShiftsModule } from '../../modules/shifts/ShiftsModule.tsx';
import { DevicesModule } from '../../modules/devices/DevicesModule.tsx';
import { OfflineSyncManager } from '../../modules/sync/OfflineSyncManager.tsx';
import { SettingsModule } from '../../modules/settings/SettingsModule.tsx';
import { ApiDocsPage } from '../../modules/docs/ApiDocsPage.tsx';

export const AppShell: React.FC = () => {
  const { settings } = useAppState();
  const {
    activeModule,
    setActiveModule,
    platformPreview,
    fullScreenCashier,
    setIsLocked,
    loadingData,
    dataError,
    categories,
    services,
    refreshBootstrap,
    toasts,
    dismissToast,
    reorderModalOpen,
    reorderModalScope,
    closeReorderRequestModal,
    alertSettingsModalOpen,
    closeAlertSettingsModal,
    canAccessModule,
    hasPermission,
    isOnline,
    isSyncing,
    outbox,
    offlineDbStatus,
    syncNow,
  } = useApp();

  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [windowWidth, setWindowWidth] = useState(
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const layoutTier: 'desktop' | 'tablet' | 'mobile' =
    platformPreview === 'mobile'
      ? 'mobile'
      : platformPreview === 'tablet'
        ? 'tablet'
        : platformPreview === 'windows' || platformPreview === 'web'
          ? 'desktop'
          : windowWidth < 768
            ? 'mobile'
            : windowWidth < 1024
              ? 'tablet'
              : 'desktop';

  const visibleModules = settings.moduleOrder.filter(
    (m) => !settings.hiddenModules.includes(m) && canAccessModule(m),
  );

  const renderModule = () => {
    if (loadingData && categories.length === 0 && services.length === 0) {
      return <LoadingState rows={6} />;
    }
    if (dataError) {
      return <ErrorState message={dataError} onRetry={() => void refreshBootstrap()} />;
    }
    if (!canAccessModule(activeModule)) {
      return <PosModule layoutTier={layoutTier} />;
    }
    switch (activeModule) {
      case 'dashboard':
        return hasPermission('view_analytics') ? <DashboardModule /> : <PosModule layoutTier={layoutTier} />;
      case 'pos':
        return <PosModule layoutTier={layoutTier} />;
      case 'jobs':
        return <PrintJobsModule />;
      case 'services':
        return <ServicesModule />;
      case 'inventory':
        return <InventoryModule />;
      case 'suppliers':
        return <SuppliersModule />;
      case 'customers':
        return <CustomersModule />;
      case 'finance':
        return hasPermission('view_analytics') ? <ExpensesReportsModule /> : <PosModule layoutTier={layoutTier} />;
      case 'shifts':
        return <ShiftsModule />;
      case 'devices':
        return <DevicesModule />;
      case 'sync-manager':
        return <OfflineSyncManager />;
      case 'settings':
        return <SettingsModule />;
      case 'api-docs':
        return <ApiDocsPage />;
      default:
        return <PosModule layoutTier={layoutTier} />;
    }
  };

  const previewFrameStyle: React.CSSProperties =
    platformPreview === 'mobile'
      ? {
          maxWidth: '412px',
          margin: '0 auto',
          borderLeft: '1px solid var(--pos-border)',
          borderRight: '1px solid var(--pos-border)',
        }
      : platformPreview === 'tablet'
        ? {
            maxWidth: '900px',
            margin: '0 auto',
            borderLeft: '1px solid var(--pos-border)',
            borderRight: '1px solid var(--pos-border)',
          }
        : {};

  const showSidebar = !fullScreenCashier && layoutTier !== 'mobile';

  return (
    <div
      style={previewFrameStyle}
      className="min-h-dvh h-dvh flex bg-[var(--pos-bg)] text-[var(--pos-text)] overflow-hidden relative"
    >
      {showSidebar && (
        <DesktopSidebar
          layoutTier={layoutTier}
          visibleModules={visibleModules}
          activeModule={activeModule}
          onSelectModule={setActiveModule}
          onLockTerminal={() => setIsLocked(true)}
        />
      )}

      <div className="flex-1 min-w-0 flex flex-col h-full">
        <TopUtilityBar
          layoutTier={layoutTier}
          windowWidth={windowWidth}
          activeModule={activeModule}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenDevices={() => setActiveModule('devices')}
        />

        {(!isOnline ||
          isSyncing ||
          outbox.length > 0 ||
          offlineDbStatus.outboxCount > 0) && (
          <div
            data-testid="pwa-sync-status-strip"
            className={`px-3 sm:px-5 py-1.5 border-b border-[var(--pos-border)] text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 ${
              isSyncing
                ? 'bg-[var(--pos-primary)]/10 text-[var(--pos-primary)]'
                : !isOnline
                  ? 'bg-[#D97706]/10 text-[#B45309] dark:text-[#FBBF24]'
                  : 'bg-[var(--pos-surface)] text-[var(--pos-text-muted)]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isSyncing ? (
                <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate font-medium">
                {isSyncing
                  ? `Syncing ${Math.max(outbox.length, offlineDbStatus.outboxCount)} queued change(s) from IndexedDB…`
                  : !isOnline
                    ? `Offline Mode · IndexedDB (${Math.max(outbox.length, offlineDbStatus.outboxCount)} queued locally)`
                    : `Online · ${Math.max(outbox.length, offlineDbStatus.outboxCount)} local IndexedDB change(s) pending sync`}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {isOnline && !isSyncing && Math.max(outbox.length, offlineDbStatus.outboxCount) > 0 && (
                <button
                  type="button"
                  onClick={() => void syncNow({ includeConflicts: true })}
                  className="text-xs font-semibold text-[var(--pos-accent-text)] hover:underline cursor-pointer shrink-0"
                >
                  Sync Now
                </button>
              )}
              {activeModule !== 'sync-manager' && (
                <button
                  type="button"
                  onClick={() => setActiveModule('sync-manager')}
                  className="text-xs font-semibold text-[var(--pos-text)] hover:text-[var(--pos-accent-text)] hover:underline cursor-pointer shrink-0"
                >
                  {outbox.some((m) => m.status === 'conflict' || m.status === 'failed')
                    ? 'Resolve Conflicts →'
                    : 'Sync Manager →'}
                </button>
              )}
            </div>
          </div>
        )}

        <main
          className={`flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 ${
            layoutTier === 'mobile' ? 'pb-24' : ''
          }`}
        >
          {renderModule()}
        </main>
      </div>

      {layoutTier === 'mobile' && !fullScreenCashier && (
        <MobileBottomNav
          visibleModules={visibleModules}
          activeModule={activeModule}
          moreSheetOpen={moreSheetOpen}
          onSetMoreSheetOpen={setMoreSheetOpen}
          onSelectModule={setActiveModule}
          onLockTerminal={() => setIsLocked(true)}
        />
      )}

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={setActiveModule}
      />

      <ReorderRequestModal
        open={reorderModalOpen}
        initialScope={reorderModalScope}
        onClose={closeReorderRequestModal}
      />

      <OffHoursAlertSettingsModal
        open={alertSettingsModalOpen}
        onClose={closeAlertSettingsModal}
      />

      <HelpToolkitPanel />

      {toasts.length > 0 && (
        <div className="fixed top-16 right-4 z-50 space-y-2 max-w-xs w-full pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              onClick={() => dismissToast(t.id)}
              style={{ borderRadius: 'var(--pos-radius)' }}
              className={`pointer-events-auto px-3.5 py-2.5 shadow-lg border text-xs font-medium cursor-pointer ${
                t.tone === 'error'
                  ? 'bg-[#DC2626] text-white border-[#B91C1C]'
                  : t.tone === 'success'
                    ? 'bg-[#16A34A] text-white border-[#15803D]'
                    : 'bg-[var(--pos-nav-bg)] text-white border-white/15'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
