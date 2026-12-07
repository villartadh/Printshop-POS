import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, PanelLeftClose, PanelLeftOpen, Printer } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext.tsx';
import { useApp } from '../../context/AppContext.tsx';
import type { ModuleId } from '../../shared/types.ts';
import { MODULE_META } from './navigationMeta.ts';

interface DesktopSidebarProps {
  layoutTier: 'desktop' | 'tablet' | 'mobile';
  visibleModules: ModuleId[];
  activeModule: ModuleId;
  onSelectModule: (mod: ModuleId) => void;
  onLockTerminal: () => void;
}

const DAILY_GROUP = new Set<ModuleId>(['pos', 'jobs', 'customers', 'shifts']);
const CATALOG_GROUP = new Set<ModuleId>(['services', 'inventory', 'suppliers']);
const BUSINESS_GROUP = new Set<ModuleId>(['dashboard', 'finance', 'settings']);
const SYSTEM_GROUP = new Set<ModuleId>(['devices', 'sync-manager', 'api-docs']);

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  layoutTier,
  visibleModules,
  activeModule,
  onSelectModule,
  onLockTerminal,
}) => {
  const { settings, setSidebarCollapsed } = useAppState();
  const { session } = useApp();
  const [toolsExpanded, setToolsExpanded] = useState(false);

  const isCollapsedPref = Boolean(settings.shellPreferences?.sidebarCollapsed);
  const railOnly = layoutTier === 'tablet' || isCollapsedPref;
  const isCompactDensity = settings.density === 'compact';
  const isTouchDensity = settings.density === 'touch';

  const expandedWidth = Math.max(200, Math.min(280, settings.tokens.sidebarWidthPx || 232));

  const { primaryGroups, systemModules } = useMemo(() => {
    const daily = visibleModules.filter((m) => DAILY_GROUP.has(m));
    const catalog = visibleModules.filter((m) => CATALOG_GROUP.has(m));
    const business = visibleModules.filter((m) => BUSINESS_GROUP.has(m));
    const system = visibleModules.filter(
      (m) => SYSTEM_GROUP.has(m) || (!DAILY_GROUP.has(m) && !CATALOG_GROUP.has(m) && !BUSINESS_GROUP.has(m)),
    );

    const groups = [
      { id: 'daily', label: 'Daily Counter', items: daily },
      { id: 'catalog', label: 'Catalog & Stock', items: catalog },
      { id: 'business', label: 'Business', items: business },
    ].filter((g) => g.items.length > 0);

    return { primaryGroups: groups, systemModules: system };
  }, [visibleModules]);

  const showSystemTools = toolsExpanded || SYSTEM_GROUP.has(activeModule);

  const itemHeight = isTouchDensity
    ? 'min-h-[48px]'
    : isCompactDensity
      ? 'min-h-[36px]'
      : 'min-h-[40px]';

  const renderNavButton = (mod: ModuleId) => {
    const meta = MODULE_META[mod];
    const Icon = meta.icon;
    const active = activeModule === mod;

    return (
      <button
        key={mod}
        type="button"
        onClick={() => onSelectModule(mod)}
        title={meta.label}
        aria-label={meta.label}
        aria-current={active ? 'page' : undefined}
        style={{
          borderRadius: 'var(--pos-radius)',
          ...(active ? { backgroundColor: 'var(--pos-primary)' } : {}),
        }}
        className={`w-full ${itemHeight} px-3 flex items-center gap-3 text-sm transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-white ${
          railOnly ? 'justify-center px-0' : ''
        } ${
          active
            ? 'text-white font-semibold shadow-xs ring-1 ring-white/25'
            : 'text-white/80 font-medium hover:bg-white/10 hover:text-white'
        }`}
      >
        <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-white/75'}`} />
        {!railOnly && <span className="truncate">{meta.label}</span>}
      </button>
    );
  };

  return (
    <aside
      aria-label="Primary navigation"
      style={{
        backgroundColor: 'var(--pos-nav-bg)',
        width: railOnly ? '68px' : `${expandedWidth}px`,
      }}
      className="shrink-0 text-white flex flex-col justify-between border-r border-white/10 transition-[width] duration-150 select-none"
    >
      <div className="flex flex-col min-h-0 flex-1">
        {/* Brand Zone */}
        <div className="h-14 px-3.5 flex items-center justify-between gap-2 border-b border-white/10 shrink-0">
          <div className={`flex items-center gap-2.5 min-w-0 ${railOnly ? 'mx-auto' : ''}`}>
            <div
              style={{
                backgroundColor: 'var(--pos-primary)',
                borderRadius: 'var(--pos-radius)',
              }}
              className="h-9 w-9 flex items-center justify-center shrink-0 overflow-hidden"
            >
              {settings.branding.logoDataUrl ? (
                <img
                  src={settings.branding.logoDataUrl}
                  alt={settings.branding.appName || 'Printshop POS'}
                  className="h-6 w-6 object-contain rounded"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <Printer className="w-5 h-5 text-white" />
              )}
            </div>
            {!railOnly && (
              <div className="min-w-0">
                <div className="text-sm font-bold truncate leading-tight">
                  {settings.branding.appName}
                </div>
                <div className="text-[11px] text-white/75 truncate leading-tight mt-0.5">
                  {settings.branding.businessName}
                </div>
              </div>
            )}
          </div>

          {layoutTier === 'desktop' && !railOnly && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              className="p-1.5 rounded-md text-slate-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-white"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Desktop Collapsed Expand Button */}
        {layoutTier === 'desktop' && railOnly && (
          <div className="flex justify-center py-2 border-b border-white/10 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="h-9 w-9 rounded-md flex items-center justify-center text-slate-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
              title="Expand sidebar"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Navigation Links */}
        <nav className="p-2 space-y-3 overflow-y-auto flex-1">
          {primaryGroups.map((group) => (
            <div key={group.id} className="space-y-0.5">
              {!railOnly && (
                <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-300/65">
                  {group.label}
                </div>
              )}
              {group.items.map(renderNavButton)}
            </div>
          ))}

          {systemModules.length > 0 && (
            <div className="pt-1 border-t border-white/10 space-y-0.5">
              {!railOnly ? (
                <>
                  <button
                    type="button"
                    onClick={() => setToolsExpanded((v) => !v)}
                    aria-expanded={showSystemTools}
                    className="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-medium text-slate-300/80 hover:text-white rounded-md hover:bg-white/5 cursor-pointer transition-colors"
                  >
                    <span>More Tools</span>
                    {showSystemTools ? (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    )}
                  </button>
                  {showSystemTools && <div className="space-y-0.5">{systemModules.map(renderNavButton)}</div>}
                </>
              ) : (
                systemModules.map(renderNavButton)
              )}
            </div>
          )}
        </nav>
      </div>

      {/* Operator Footer */}
      <div className="p-2.5 border-t border-white/10 space-y-1.5 shrink-0">
        {!railOnly && session && (
          <div className="px-2 py-1">
            <div className="text-xs font-semibold text-white truncate">
              {session.user.fullName}
            </div>
            <div className="text-[11px] text-slate-300 truncate capitalize">
              {session.user.role} · {settings.branding.storeId}
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={onLockTerminal}
          title="Lock Terminal / Switch User"
          aria-label="Lock Terminal / Switch User"
          style={{ borderRadius: 'var(--pos-radius)' }}
          className={`w-full ${
            isTouchDensity ? 'min-h-[44px]' : 'min-h-[38px]'
          } px-3 flex items-center gap-2.5 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-white ${
            railOnly ? 'justify-center px-0' : ''
          }`}
        >
          <Lock className="w-4 h-4 shrink-0" />
          {!railOnly && <span className="truncate">Lock / Switch User</span>}
        </button>
      </div>
    </aside>
  );
};
