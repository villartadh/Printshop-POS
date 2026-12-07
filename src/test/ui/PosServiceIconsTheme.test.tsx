import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEFAULT_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_CUSTOMERS,
  DEMO_INVENTORY,
  DEMO_SERVICES,
} from '../../shared/defaults.ts';
import { applyColorTemplateToTokens } from '../../shared/colorTemplates.ts';
import { applySettingsToDocument } from '../../context/AppStateContext.tsx';

const darkMonochromeSettings = {
  ...DEFAULT_SETTINGS,
  themeMode: 'dark' as const,
  tokens: applyColorTemplateToTokens(DEFAULT_SETTINGS.tokens, 'monochrome-ink'),
};

vi.mock('../../context/AppContext.tsx', () => ({
  useApp: () => ({
    settings: darkMonochromeSettings,
    categories: DEMO_CATEGORIES,
    services: DEMO_SERVICES,
    inventory: DEMO_INVENTORY,
    customers: DEMO_CUSTOMERS,
    transactions: [],
    session: {
      token: 'tok-pos-theme',
      user: {
        id: 'usr-cashier',
        username: 'cashier',
        fullName: 'Cashier One',
        role: 'cashier' as const,
      },
    },
    activeShift: null,
    submitTransaction: vi.fn(),
    deleteHeldOrder: vi.fn(),
    createCustomer: vi.fn(),
    hasPermission: () => true,
    notify: vi.fn(),
    supplyReorderAlerts: [],
    belowMinimumItems: [],
    hasSimultaneousThresholdBreach: false,
    runSupplyMonitorCheck: vi.fn(),
    openReorderRequestModal: vi.fn(),
  }),
}));

import { PosModule } from '../../modules/pos/PosModule.tsx';

describe('PosModule — Distinct Service Icons & Dark/Light Legibility', () => {
  afterEach(() => {
    document.documentElement.classList.remove('dark');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('style');
  });

  it('renders color-coded service cards, category strip cues, and light high-contrast cards in dark mode', async () => {
    applySettingsToDocument(darkMonochromeSettings, false);

    // Ensure dark mode applies a high-contrast readable --pos-accent-text variable even on monochrome-ink
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--pos-accent-text')).toBe('#60A5FA');

    const user = userEvent.setup();
    const { container } = render(<PosModule layoutTier="desktop" />);

    // Category strip buttons display category names
    for (const cat of DEMO_CATEGORIES) {
      expect(screen.getByRole('button', { name: cat.name })).toBeInTheDocument();
    }

    // Service cards in Grid view expose distinct data-service-theme cues and light dark-mode card surfaces
    const bwCard = screen.getByRole('button', { name: /B&W Print/i });
    const colorCard = screen.getByRole('button', { name: /Color Print/i });
    const copyCard = screen.getByRole('button', { name: /Photocopy/i });
    const rushIdCard = screen.getByRole('button', { name: /Rush ID/i });
    const lamCard = screen.getByRole('button', { name: /Lamination/i });
    const tarpCard = screen.getByRole('button', { name: /Tarpaulin/i });
    const laceCard = screen.getByRole('button', { name: /ID Lace/i });

    expect(bwCard).toHaveAttribute('data-service-theme', 'slate');
    expect(colorCard).toHaveAttribute('data-service-theme', 'cyan');
    expect(copyCard).toHaveAttribute('data-service-theme', 'blue');
    expect(rushIdCard).toHaveAttribute('data-service-theme', 'amber');
    expect(lamCard).toHaveAttribute('data-service-theme', 'emerald');
    expect(tarpCard).toHaveAttribute('data-service-theme', 'violet');
    expect(laceCard).toHaveAttribute('data-service-theme', 'rose');

    // Dark mode keeps POS service cards light for rapid icon & label scanning
    expect(bwCard.className).toContain('dark:bg-[#F8FAFC]');
    expect(colorCard.className).toContain('dark:bg-[#F8FAFC]');

    // Switch to List view and verify visual themes remain attached
    await user.click(screen.getByRole('button', { name: 'List view' }));
    expect(screen.getByRole('button', { name: /Color Print/i })).toHaveAttribute(
      'data-service-theme',
      'cyan',
    );
    expect(screen.getByRole('button', { name: /Lamination/i })).toHaveAttribute(
      'data-service-theme',
      'emerald',
    );
    expect(container.querySelectorAll('[data-service-theme]').length).toBeGreaterThanOrEqual(8);
  });
});
