import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  HelpCircle,
  Lightbulb,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { HELP_GUIDES, findGuideForModule } from '../../shared/helpGuides.ts';
import { MODULE_META } from '../layout/navigationMeta.ts';
import type { ModuleId } from '../../shared/types.ts';
import { Button, Input } from '../ui/Primitives.tsx';

export const HelpToolkitPanel: React.FC = () => {
  const {
    helpToolkitOpen,
    setHelpToolkitOpen,
    activeModule,
    setActiveModule,
    categories,
    services,
    inventory,
    customers,
    activeShift,
    session,
  } = useApp();

  const [selectedGuideId, setSelectedGuideId] = useState<string>(() =>
    findGuideForModule(activeModule).id,
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [checklistExpanded, setChecklistExpanded] = useState(true);

  const isManagerOrAdmin =
    session?.user.role === 'admin' || session?.user.role === 'manager';

  // Sync active guide with current module whenever toolkit opens or module changes
  useEffect(() => {
    if (!helpToolkitOpen) return;
    setSelectedGuideId(findGuideForModule(activeModule).id);
  }, [helpToolkitOpen, activeModule]);

  useEffect(() => {
    if (!helpToolkitOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHelpToolkitOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [helpToolkitOpen, setHelpToolkitOpen]);

  const filteredGuides = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return HELP_GUIDES;
    return HELP_GUIDES.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.shortTitle.toLowerCase().includes(q) ||
        g.summary.toLowerCase().includes(q) ||
        g.keywords.some((kw) => kw.includes(q)) ||
        g.steps.some(
          (s) => s.title.toLowerCase().includes(q) || s.detail.toLowerCase().includes(q),
        ),
    );
  }, [searchQuery]);

  const activeGuide = useMemo(() => {
    return (
      filteredGuides.find((g) => g.id === selectedGuideId) ||
      filteredGuides[0] ||
      HELP_GUIDES[0]
    );
  }, [filteredGuides, selectedGuideId]);

  const checklist = useMemo(
    () => [
      {
        id: 'chk-cat',
        label: 'Service categories set up',
        done: categories.length > 0,
        targetModule: 'services' as ModuleId,
      },
      {
        id: 'chk-srv',
        label: 'At least 1 active printing service',
        done: services.some((s) => !s.isArchived),
        targetModule: 'services' as ModuleId,
      },
      {
        id: 'chk-inv',
        label: 'Inventory supplies tracked',
        done: inventory.length > 0,
        targetModule: 'inventory' as ModuleId,
      },
      {
        id: 'chk-shift',
        label: 'Cashier shift open for sales',
        done: Boolean(activeShift),
        targetModule: 'shifts' as ModuleId,
      },
      {
        id: 'chk-cust',
        label: 'Customer accounts added',
        done: customers.length > 0,
        targetModule: 'customers' as ModuleId,
      },
    ],
    [categories.length, services, inventory.length, activeShift, customers.length],
  );

  if (!helpToolkitOpen) return null;

  const doneCount = checklist.filter((c) => c.done).length;
  const targetMeta = MODULE_META[activeGuide.moduleId];
  const isAlreadyOnModule = activeModule === activeGuide.moduleId;

  const jumpToModule = (modId: ModuleId) => {
    setActiveModule(modId);
    setSelectedGuideId(findGuideForModule(modId).id);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setHelpToolkitOpen(false);
        }
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Help Toolkit"
        className="w-full max-w-md h-full bg-[var(--pos-surface)] border-l border-[var(--pos-border)] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--pos-border)] flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-lg bg-[var(--pos-primary)]/12 text-[var(--pos-primary)] flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[var(--pos-text)] truncate">
                Help Toolkit
              </h2>
              <p className="text-xs text-[var(--pos-text-muted)] mt-0.5">
                Step-by-step guides for creating services, inventory & daily tasks
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Help Toolkit"
            onClick={() => setHelpToolkitOpen(false)}
            className="h-9 w-9 rounded-lg flex items-center justify-center text-[var(--pos-text-muted)] hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Quick Guide Switcher */}
        <div className="px-5 py-3 border-b border-[var(--pos-border)] space-y-2.5 bg-[var(--pos-bg)]/40">
          <Input
            leftIcon={<Search className="w-4 h-4" />}
            placeholder="Search help guides (e.g. service, inventory, sku, shift)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {filteredGuides.map((g) => {
              const selected = activeGuide.id === g.id;
              const isCurrentScreen = g.moduleId === activeModule;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGuideId(g.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--pos-primary)] text-white'
                      : 'bg-[var(--pos-surface)] border border-[var(--pos-border)] text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                  }`}
                >
                  {g.shortTitle}
                  {isCurrentScreen && !selected ? ' · Here' : ''}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Quick-Start Store Checklist */}
          <div className="border-b border-[var(--pos-border)] pb-4">
            <button
              type="button"
              onClick={() => setChecklistExpanded((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-[var(--pos-text-muted)]">
                  Store Quick-Start Checklist
                </div>
                <div className="text-xs text-[var(--pos-text)] mt-0.5 font-mono-num">
                  {doneCount}/{checklist.length} setup essentials ready
                </div>
              </div>
              <span className="text-xs font-medium text-[var(--pos-primary)]">
                {checklistExpanded ? 'Hide' : 'Show'}
              </span>
            </button>

            {checklistExpanded && (
              <div className="mt-3 divide-y divide-[var(--pos-border)]">
                {checklist.map((item) => (
                  <div
                    key={item.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span
                      className={`flex items-center gap-2 ${
                        item.done
                          ? 'text-[var(--pos-text-muted)] line-through'
                          : 'text-[var(--pos-text)] font-medium'
                      }`}
                    >
                      {item.done ? (
                        <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                      ) : (
                        <Circle className="w-4 h-4 text-[var(--pos-text-muted)] shrink-0" />
                      )}
                      <span>{item.label}</span>
                    </span>
                    {!item.done && (
                      <button
                        type="button"
                        onClick={() => jumpToModule(item.targetModule)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--pos-primary)] hover:underline shrink-0 cursor-pointer"
                      >
                        <span>Go</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Active Guide Details */}
          {filteredGuides.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--pos-text-muted)]">
              No help guides matched "{searchQuery}". Try searching for "service", "inventory", or
              "checkout".
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2 text-[11px] font-medium text-[var(--pos-primary)] uppercase tracking-wide">
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>{targetMeta.label}</span>
                </div>
                <h3 className="text-base font-bold text-[var(--pos-text)] mt-1">
                  {activeGuide.title}
                </h3>
                <p className="text-xs text-[var(--pos-text-muted)] leading-relaxed mt-1">
                  {activeGuide.summary}
                </p>
              </div>

              {activeGuide.requiresManager && !isManagerOrAdmin && (
                <div className="p-3 rounded-lg bg-[#D97706]/10 border border-[#D97706]/25 flex items-start gap-2.5 text-xs text-[var(--pos-text)]">
                  <ShieldAlert className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <span>
                    Creating or editing items here requires a <strong>Manager</strong> or{' '}
                    <strong>Admin</strong> account. Ask a manager if you need permission.
                  </span>
                </div>
              )}

              {/* Numbered Steps */}
              <div className="space-y-3 pt-1">
                <div className="text-xs font-semibold uppercase tracking-wide text-[var(--pos-text-muted)]">
                  Step-by-Step Instructions
                </div>
                <ol className="space-y-3">
                  {activeGuide.steps.map((step, index) => (
                    <li key={step.title} className="flex items-start gap-3">
                      <span className="h-6 w-6 rounded-md bg-[var(--pos-primary)]/12 text-[var(--pos-primary)] font-mono-num text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--pos-text)]">
                          {step.title}
                        </div>
                        <p className="text-xs text-[var(--pos-text-muted)] leading-relaxed mt-0.5">
                          {step.detail}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Plain-Language Field Tips */}
              {activeGuide.fieldTips.length > 0 && (
                <div className="pt-3 border-t border-[var(--pos-border)] space-y-2.5">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[var(--pos-text-muted)]">
                    What Key Fields Mean
                  </div>
                  <div className="divide-y divide-[var(--pos-border)]">
                    {activeGuide.fieldTips.map((tip) => (
                      <div key={tip.field} className="py-2 first:pt-0 last:pb-0">
                        <div className="text-xs font-semibold text-[var(--pos-text)]">
                          {tip.field}
                        </div>
                        <p className="text-xs text-[var(--pos-text-muted)] mt-0.5 leading-relaxed">
                          {tip.explanation}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Pro Tip */}
              <div className="p-3 rounded-lg bg-[var(--pos-primary)]/8 border border-[var(--pos-primary)]/20 flex items-start gap-2.5 text-xs text-[var(--pos-text)]">
                <Lightbulb className="w-4 h-4 text-[var(--pos-primary)] shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Quick Tip: </span>
                  <span className="text-[var(--pos-text-muted)]">{activeGuide.proTip}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--pos-border)] bg-slate-50/70 dark:bg-slate-900/50 flex items-center justify-between gap-2.5">
          {!isAlreadyOnModule ? (
            <Button
              size="sm"
              className="w-full"
              onClick={() => jumpToModule(activeGuide.moduleId)}
            >
              <span>Open {targetMeta.label}</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => setHelpToolkitOpen(false)}
            >
              Done Reading · Back to {targetMeta.shortLabel}
            </Button>
          )}
        </div>
      </aside>
    </div>
  );
};
