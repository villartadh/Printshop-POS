import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import {
  APP_STATE_STORAGE_KEY,
  applySettingsToDocument,
  loadPersistedAppSettings,
} from '../../context/AppStateContext.tsx';
import { ThemeSwitcher } from '../../components/ui/ThemeSwitcher.tsx';
import { TopUtilityBar } from '../../components/layout/TopUtilityBar.tsx';
import { AuthScreen } from '../../modules/auth/AuthScreen.tsx';

function extractRootAndDarkCssVariables(): string {
  const indexCssPath = path.resolve(process.cwd(), 'src/index.css');
  const css = fs.readFileSync(indexCssPath, 'utf8');
  const rootMatch = css.match(/:root\s*\{[\s\S]*?\}/);
  const darkMatch = css.match(/\.dark\s*\{[\s\S]*?\}/);
  return [rootMatch?.[0] ?? '', darkMatch?.[0] ?? ''].join('\n');
}

function createControllableMatchMedia(initialMatches = false) {
  let matches = initialMatches;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  const mql = {
    get matches() {
      return matches;
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null as ((event: MediaQueryListEvent) => void) | null,
    addListener: vi.fn((cb: (event: MediaQueryListEvent) => void) => listeners.add(cb)),
    removeListener: vi.fn((cb: (event: MediaQueryListEvent) => void) => listeners.delete(cb)),
    addEventListener: vi.fn((_type: string, cb: (event: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    }),
    removeEventListener: vi.fn((_type: string, cb: (event: MediaQueryListEvent) => void) => {
      listeners.delete(cb);
    }),
    dispatchEvent: vi.fn(() => true),
  };

  const matchMediaMock = vi.fn(() => mql as unknown as MediaQueryList);
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: matchMediaMock,
  });

  return {
    setMatches(next: boolean) {
      matches = next;
      const event = { matches: next, media: mql.media } as MediaQueryListEvent;
      listeners.forEach((listener) => listener(event));
    },
  };
}

describe('ThemeSwitcher & CSS Dark Mode Variables', () => {
  let styleEl: HTMLStyleElement | null = null;
  let themeColorMeta: HTMLMetaElement | null = null;
  let originalMatchMedia: typeof window.matchMedia;

  beforeEach(() => {
    originalMatchMedia = window.matchMedia;
    document.documentElement.classList.remove('dark');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('style');

    styleEl = document.createElement('style');
    styleEl.textContent = extractRootAndDarkCssVariables();
    document.head.appendChild(styleEl);

    themeColorMeta = document.createElement('meta');
    themeColorMeta.setAttribute('name', 'theme-color');
    themeColorMeta.setAttribute('content', '#0D9488');
    document.head.appendChild(themeColorMeta);
  });

  afterEach(() => {
    styleEl?.remove();
    styleEl = null;
    themeColorMeta?.remove();
    themeColorMeta = null;
    document.documentElement.classList.remove('dark');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('style');
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
  });

  it('toggles the .dark root class and updates all index.css variables without inline shadowing', async () => {
    const { user } = renderWithProviders(<ThemeSwitcher variant="segmented" />);
    const root = document.documentElement;

    // Initial light theme state
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.getAttribute('data-theme')).toBe('light');
    expect(root.style.colorScheme).toBe('light');
    expect(getComputedStyle(root).getPropertyValue('--pos-bg').trim()).toBe('#F8FAFC');
    expect(getComputedStyle(root).getPropertyValue('--pos-surface').trim()).toBe('#FFFFFF');
    expect(getComputedStyle(root).getPropertyValue('--pos-text').trim()).toBe('#0F172A');
    expect(getComputedStyle(root).getPropertyValue('--pos-text-muted').trim()).toBe('#64748B');
    expect(getComputedStyle(root).getPropertyValue('--pos-border').trim()).toBe('#E2E8F0');
    expect(getComputedStyle(root).getPropertyValue('--pos-info').trim()).toBe('#2563EB');
    expect(themeColorMeta?.getAttribute('content')).toBe('#0D9488');

    // Switch to Dark theme
    const darkRadio = screen.getByRole('radio', { name: 'Dark theme' });
    await user.click(darkRadio);

    expect(darkRadio).toHaveAttribute('aria-checked', 'true');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');

    // Light inline overrides must be cleared so `.dark` rules from src/index.css take effect
    expect(root.style.getPropertyValue('--pos-bg')).toBe('');
    expect(root.style.getPropertyValue('--pos-surface')).toBe('');
    expect(root.style.getPropertyValue('--pos-text')).toBe('');
    expect(root.style.getPropertyValue('--pos-text-muted')).toBe('');
    expect(root.style.getPropertyValue('--pos-border')).toBe('');
    expect(root.style.getPropertyValue('--pos-info')).toBe('');

    const darkComputed = getComputedStyle(root);
    expect(darkComputed.getPropertyValue('--pos-bg').trim()).toBe('#09111A');
    expect(darkComputed.getPropertyValue('--pos-surface').trim()).toBe('#111C28');
    expect(darkComputed.getPropertyValue('--pos-text').trim()).toBe('#F1F5F9');
    expect(darkComputed.getPropertyValue('--pos-text-muted').trim()).toBe('#94A3B8');
    expect(darkComputed.getPropertyValue('--pos-border').trim()).toBe('#1E2D3D');
    expect(darkComputed.getPropertyValue('--pos-info').trim()).toBe('#60A5FA');
    expect(themeColorMeta?.getAttribute('content')).toBe('#111C28');

    // Persisted in localStorage and restored cleanly on startup helper
    const savedRaw = window.localStorage.getItem(APP_STATE_STORAGE_KEY);
    expect(savedRaw).toBeTruthy();
    expect(JSON.parse(savedRaw!).themeMode).toBe('dark');

    // Simulate reload pre-render application
    root.classList.remove('dark');
    applySettingsToDocument(loadPersistedAppSettings(), false);
    expect(root.classList.contains('dark')).toBe(true);

    // Switch back to Light theme
    const lightRadio = screen.getByRole('radio', { name: 'Light theme' });
    await user.click(lightRadio);

    expect(lightRadio).toHaveAttribute('aria-checked', 'true');
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.getAttribute('data-theme')).toBe('light');
    expect(root.style.colorScheme).toBe('light');
    expect(getComputedStyle(root).getPropertyValue('--pos-bg').trim()).toBe('#F8FAFC');
    expect(getComputedStyle(root).getPropertyValue('--pos-surface').trim()).toBe('#FFFFFF');
    expect(getComputedStyle(root).getPropertyValue('--pos-info').trim()).toBe('#2563EB');
    expect(themeColorMeta?.getAttribute('content')).toBe('#0D9488');
  });

  it('reacts dynamically to OS color-scheme changes when set to System', async () => {
    const media = createControllableMatchMedia(false);
    const { user } = renderWithProviders(<ThemeSwitcher variant="segmented" />);
    const root = document.documentElement;

    await user.click(screen.getByRole('radio', { name: 'System theme' }));
    expect(root.classList.contains('dark')).toBe(false);
    expect(getComputedStyle(root).getPropertyValue('--pos-bg').trim()).toBe('#F8FAFC');

    act(() => {
      media.setMatches(true);
    });
    expect(root.classList.contains('dark')).toBe(true);
    expect(getComputedStyle(root).getPropertyValue('--pos-bg').trim()).toBe('#09111A');
    expect(getComputedStyle(root).getPropertyValue('--pos-surface').trim()).toBe('#111C28');

    act(() => {
      media.setMatches(false);
    });
    expect(root.classList.contains('dark')).toBe(false);
    expect(getComputedStyle(root).getPropertyValue('--pos-bg').trim()).toBe('#F8FAFC');
  });

  it('supports compact toggle variant and updates root dark state', async () => {
    const { user } = renderWithProviders(<ThemeSwitcher variant="toggle" />);
    const root = document.documentElement;

    const btn = screen.getByRole('button', { name: 'Switch to Dark Mode' });
    expect(btn).toHaveAttribute('aria-pressed', 'false');

    await user.click(btn);
    expect(root.classList.contains('dark')).toBe(true);
    expect(screen.getByRole('button', { name: 'Switch to Light Mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Switch to Light Mode' }));
    expect(root.classList.contains('dark')).toBe(false);
  });

  it('renders responsive ThemeSwitcher in TopUtilityBar on desktop and mobile', async () => {
    const { user, rerender } = renderWithProviders(
      <TopUtilityBar
        layoutTier="desktop"
        windowWidth={1440}
        activeModule="pos"
        onOpenSearch={vi.fn()}
        onOpenDevices={vi.fn()}
      />,
    );

    expect(screen.getByRole('radiogroup', { name: 'Color theme' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Dark theme' }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    rerender(
      <TopUtilityBar
        layoutTier="mobile"
        windowWidth={390}
        activeModule="pos"
        onOpenSearch={vi.fn()}
        onOpenDevices={vi.fn()}
      />,
    );

    const mobileToggle = screen.getByRole('button', { name: 'Switch to Light Mode' });
    expect(mobileToggle).toBeInTheDocument();
    await user.click(mobileToggle);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('exposes ThemeSwitcher on AuthScreen before signing in', async () => {
    const { user } = renderWithProviders(<AuthScreen />);
    const darkRadio = screen.getByRole('radio', { name: 'Dark theme' });
    await user.click(darkRadio);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(getComputedStyle(document.documentElement).getPropertyValue('--pos-surface').trim()).toBe(
      '#111C28',
    );
  });
});
