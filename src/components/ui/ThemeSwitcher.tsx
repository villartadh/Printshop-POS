import React, { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext.tsx';
import type { ThemeMode } from '../../shared/types.ts';

export interface ThemeSwitcherProps {
  /** 'segmented' exposes Light, Dark, and System options; 'toggle' renders a compact quick toggle button. */
  variant?: 'segmented' | 'toggle';
  /** Show text labels next to icons in 'segmented' mode. */
  showLabels?: boolean;
  /** Stretch segmented options evenly across available width (ideal for mobile sheets). */
  fullWidth?: boolean;
  /** Control vertical density. */
  size?: 'sm' | 'md';
  className?: string;
}

const THEME_OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  ariaLabel: string;
  title: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'light', label: 'Light', ariaLabel: 'Light theme', title: 'Light theme', icon: Sun },
  { id: 'dark', label: 'Dark', ariaLabel: 'Dark theme', title: 'Dark theme', icon: Moon },
  {
    id: 'system',
    label: 'System',
    ariaLabel: 'System theme',
    title: 'Match system appearance',
    icon: Monitor,
  },
];

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  variant = 'segmented',
  showLabels = true,
  fullWidth = false,
  size = 'sm',
  className = '',
}) => {
  const { settings, setThemeMode } = useAppState();
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches),
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  const isDarkResolved =
    settings.themeMode === 'dark' || (settings.themeMode === 'system' && systemPrefersDark);

  if (variant === 'toggle') {
    const label = isDarkResolved ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    return (
      <button
        type="button"
        onClick={() => setThemeMode(isDarkResolved ? 'light' : 'dark')}
        aria-pressed={isDarkResolved}
        aria-label={label}
        title={label}
        className={`h-9 w-9 rounded-lg border border-[var(--pos-border)] flex items-center justify-center text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 ${className}`.trim()}
      >
        {isDarkResolved ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>
    );
  }

  const heightClass = size === 'md' ? 'min-h-[38px]' : 'h-7';

  return (
    <div
      role="radiogroup"
      aria-label="Color theme"
      className={`border border-[var(--pos-border)] rounded-lg p-0.5 bg-[var(--pos-bg)] shrink-0 ${
        fullWidth ? 'grid grid-cols-3 gap-1 w-full p-1' : 'inline-flex items-center gap-0.5'
      } ${className}`.trim()}
    >
      {THEME_OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = settings.themeMode === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={option.ariaLabel}
            title={option.title}
            onClick={() => setThemeMode(option.id)}
            className={`${heightClass} ${
              fullWidth ? 'px-2.5 justify-center' : showLabels ? 'px-2' : 'px-2'
            } rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              active
                ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            {showLabels && <span>{option.label}</span>}
          </button>
        );
      })}
    </div>
  );
};
