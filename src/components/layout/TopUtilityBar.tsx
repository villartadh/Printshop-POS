import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  HelpCircle,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Printer,
  Search,
  SlidersHorizontal,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext.tsx';
import { useApp } from '../../context/AppContext.tsx';
import { detectHardwareCapabilities } from '../../services/hardwareService.ts';
import type { InterfaceDensity, ModuleId, PlatformPreviewMode } from '../../shared/types.ts';
import { PWAInstallButton } from '../ui/PWAInstallButton.tsx';
import { ThemeSwitcher } from '../ui/ThemeSwitcher.tsx';
import { MODULE_META } from './navigationMeta.ts';
import { NotificationCenter } from './NotificationCenter.tsx';
import { SyncStatusIndicator } from './SyncStatusIndicator.tsx';

interface TopUtilityBarProps {
  layoutTier: 'desktop' | 'tablet' | 'mobile';
  windowWidth: number;
  activeModule: ModuleId;
  onOpenSearch: () => void;
  onOpenDevices: () => void;
}

const DENSITY_OPTIONS: Array<{ id: InterfaceDensity; label: string; title: string }> = [
  { id: 'compact', label: 'Compact', title: 'Compact UI density' },
  { id: 'comfortable', label: 'Standard', title: 'Comfortable standard UI density' },
  { id: 'touch', label: 'Touch', title: 'Touch-friendly large hit targets' },
];

export const TopUtilityBar: React.FC<TopUtilityBarProps> = ({
  layoutTier,
  windowWidth,
  activeModule,
  onOpenSearch,
  onOpenDevices,
}) => {
  const { settings, setDensity } = useAppState();
  const {
    platformPreview,
    setPlatformPreview,
    fullScreenCashier,
    setFullScreenCashier,
    helpToolkitOpen,
    toggleHelpToolkit,
    setIsLocked,
  } = useApp();

  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const workspacePopoverRef = useRef<HTMLDivElement>(null);

  const caps = useMemo(() => detectHardwareCapabilities(), []);
  const printerReady = caps.browserPrintSupported;
  const directHardwareCount =
    Number(caps.webUsbSupported) + Number(caps.webSerialSupported) + Number(caps.webBluetoothSupported);

  useEffect(() => {
    if (!workspaceMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (workspacePopoverRef.current && !workspacePopoverRef.current.contains(e.target as Node)) {
        setWorkspaceMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWorkspaceMenuOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [workspaceMenuOpen]);

  const moduleMeta = MODULE_META[activeModule];

  return (
    <header className="h-14 shrink-0 bg-[var(--pos-surface)] border-b border-[var(--pos-border)] px-3 sm:px-5 flex items-center justify-between gap-2.5 sm:gap-4">
      {/* Left Zone: Module Title & Mobile Brand */}
      <div className="flex items-center gap-2.5 min-w-0">
        {layoutTier === 'mobile' && (
          <div
            style={{
              backgroundColor: settings.tokens.primary,
              borderRadius: 'var(--pos-radius)',
            }}
            className="h-8 w-8 flex items-center justify-center text-white shrink-0 overflow-hidden"
          >
            {settings.branding.logoDataUrl ? (
              <img
                src={settings.branding.logoDataUrl}
                alt={settings.branding.appName || 'Printshop POS'}
                className="h-5 w-5 object-contain rounded"
                referrerPolicy="no-referrer"
              />
            ) : (
              <Printer className="w-4 h-4" />
            )}
          </div>
        )}
        <div className="min-w-0">
          <div className="flex items-baseline gap-2 min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-[var(--pos-text)] truncate">
              {moduleMeta.label}
            </h1>
            {layoutTier === 'desktop' && (
              <span className="hidden xl:inline text-xs text-[var(--pos-text-muted)] truncate">
                · {settings.branding.businessName}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Center Zone: Global Search Trigger (Desktop/Tablet) */}
      {layoutTier !== 'mobile' && (
        <button
          type="button"
          onClick={onOpenSearch}
          style={{ borderRadius: 'var(--pos-radius)' }}
          className="flex-1 max-w-sm h-9 px-3 border border-[var(--pos-border)] bg-[var(--pos-bg)] text-xs text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] hover:border-slate-300 dark:hover:border-slate-600 flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap min-w-[140px]"
          title="Global Search (Ctrl+K)"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Search services, customers, jobs…</span>
          </span>
          <kbd className="hidden sm:inline-block font-mono-num text-[10px] px-1.5 py-0.5 rounded border border-[var(--pos-border)] bg-[var(--pos-surface)] text-[var(--pos-text-muted)] shrink-0">
            ⌘K
          </kbd>
        </button>
      )}

      {/* Right Utility Zone — streamlined to essential status & quick controls */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {layoutTier === 'mobile' && (
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Search store records"
            title="Search"
            className="h-10 w-10 rounded-lg border border-[var(--pos-border)] flex items-center justify-center text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] cursor-pointer shrink-0"
          >
            <Search className="w-4 h-4" />
          </button>
        )}

        <SyncStatusIndicator />

        <NotificationCenter />

        <PWAInstallButton compact={layoutTier === 'mobile'} />

        <button
          type="button"
          onClick={toggleHelpToolkit}
          aria-pressed={helpToolkitOpen}
          title="Help Toolkit — guides for creating services, inventory & more"
          aria-label="Toggle Help Toolkit"
          className={`h-9 px-2.5 rounded-lg border flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
            helpToolkitOpen
              ? 'border-[var(--pos-primary)] bg-[var(--pos-primary)] text-white'
              : 'border-[var(--pos-border)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <HelpCircle className="w-4 h-4 shrink-0" />
          <span className="hidden lg:inline">Help</span>
        </button>

        <ThemeSwitcher
          variant={layoutTier === 'desktop' && windowWidth >= 1024 ? 'segmented' : 'toggle'}
          showLabels={windowWidth >= 1360}
        />

        {/* Combined Display & Hardware Options Popover (Desktop/Tablet) */}
        {layoutTier !== 'mobile' && (
          <div className="relative" ref={workspacePopoverRef}>
            <button
              type="button"
              onClick={() => setWorkspaceMenuOpen((v) => !v)}
              aria-expanded={workspaceMenuOpen}
              aria-label="Display and hardware options"
              title="Display & Hardware Options"
              className={`h-9 px-2.5 rounded-lg border flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                workspaceMenuOpen
                  ? 'border-[var(--pos-primary)] bg-[var(--pos-primary)]/10 text-[var(--pos-primary)]'
                  : 'border-[var(--pos-border)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">Display</span>
            </button>

            {workspaceMenuOpen && (
              <div
                role="dialog"
                aria-label="Display and hardware options"
                style={{ borderRadius: 'var(--pos-radius)' }}
                className="absolute right-0 mt-1.5 w-72 bg-[var(--pos-surface)] border border-[var(--pos-border)] shadow-lg p-3.5 z-40 space-y-3.5 text-xs"
              >
                {/* Interface Density */}
                <div className="space-y-1.5">
                  <div className="font-semibold text-[var(--pos-text)]">Spacing &amp; Touch Size</div>
                  <div
                    role="group"
                    aria-label="Interface density"
                    className="grid grid-cols-3 gap-1 border border-[var(--pos-border)] rounded-lg p-0.5 bg-[var(--pos-bg)]"
                  >
                    {DENSITY_OPTIONS.map((opt) => {
                      const active = settings.density === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setDensity(opt.id)}
                          title={opt.title}
                          aria-pressed={active}
                          className={`px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                              : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Full-Screen POS Cashier Toggle */}
                {layoutTier === 'desktop' && activeModule === 'pos' && (
                  <button
                    type="button"
                    onClick={() => {
                      setFullScreenCashier(!fullScreenCashier);
                      setWorkspaceMenuOpen(false);
                    }}
                    style={{ borderRadius: 'var(--pos-radius)' }}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--pos-border)] flex items-center justify-between text-xs font-medium text-[var(--pos-text)] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <span>
                      {fullScreenCashier ? 'Exit Full-Screen Cashier' : 'Full-Screen Cashier Mode'}
                    </span>
                    {fullScreenCashier ? (
                      <Minimize2 className="w-3.5 h-3.5 text-[var(--pos-text-muted)]" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5 text-[var(--pos-text-muted)]" />
                    )}
                  </button>
                )}

                {/* Hardware & Printer Readiness */}
                <div className="pt-2.5 border-t border-[var(--pos-border)] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--pos-text)]">Printer &amp; Scanner</span>
                    <span
                      className={
                        printerReady
                          ? 'text-[var(--pos-success)] font-medium'
                          : 'text-[var(--pos-warning)] font-medium'
                      }
                    >
                      {printerReady ? 'Ready' : 'Check Printer'}
                    </span>
                  </div>
                  <div className="space-y-1 text-[11px] text-[var(--pos-text-muted)]">
                    <div className="flex items-center justify-between">
                      <span>Receipt Paper</span>
                      <span className="font-mono-num text-[var(--pos-text)]">
                        {settings.receiptTemplate.defaultPaperSize}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>USB / Serial / BT</span>
                      <span className="font-mono-num text-[var(--pos-text)]">
                        {directHardwareCount}/3 APIs
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Barcode Scanner</span>
                      <span className="text-[var(--pos-text)]">
                        {caps.barcodeDetectorSupported ? 'Camera + Wedge' : 'Keyboard Wedge'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceMenuOpen(false);
                      onOpenDevices();
                    }}
                    style={{ borderRadius: 'var(--pos-radius)' }}
                    className="w-full h-8 border border-[var(--pos-border)] text-[var(--pos-text)] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Open Printers &amp; Devices
                  </button>
                </div>

                {/* Screen Size Preview (Advanced) */}
                {windowWidth >= 1200 && (
                  <div className="pt-2.5 border-t border-[var(--pos-border)] space-y-1.5">
                    <div className="text-[11px] font-medium text-[var(--pos-text-muted)]">
                      Preview Layout Size
                    </div>
                    <div className="grid grid-cols-4 gap-1 border border-[var(--pos-border)] rounded-lg p-0.5 bg-[var(--pos-bg)]">
                      {(
                        [
                          { id: 'auto', label: 'Auto', icon: Monitor },
                          { id: 'windows', label: 'Win', icon: Briefcase },
                          { id: 'tablet', label: 'Tab', icon: Tablet },
                          { id: 'mobile', label: 'Mob', icon: Smartphone },
                        ] as Array<{
                          id: PlatformPreviewMode;
                          label: string;
                          icon: React.FC<{ className?: string }>;
                        }>
                      ).map((mode) => {
                        const Icon = mode.icon;
                        const active = platformPreview === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => setPlatformPreview(mode.id)}
                            title={`Preview ${mode.label} layout`}
                            className={`px-1.5 py-1 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                                : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                            }`}
                          >
                            <Icon className="w-3 h-3 shrink-0" />
                            <span>{mode.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {layoutTier === 'mobile' && (
          <button
            type="button"
            onClick={() => setIsLocked(true)}
            title="Lock Terminal"
            aria-label="Lock Terminal"
            className="h-10 w-10 rounded-lg border border-[var(--pos-border)] flex items-center justify-center text-[var(--pos-text-muted)] cursor-pointer shrink-0"
          >
            <Lock className="w-4 h-4" />
          </button>
        )}
      </div>
    </header>
  );
};
