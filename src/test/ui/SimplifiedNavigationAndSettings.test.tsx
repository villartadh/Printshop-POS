import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { DesktopSidebar } from '../../components/layout/DesktopSidebar.tsx';
import { TopUtilityBar } from '../../components/layout/TopUtilityBar.tsx';
import { SettingsModule } from '../../modules/settings/SettingsModule.tsx';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';

describe('Simplified Navigation, Top Bar & Settings Disclosures', () => {
  it('groups DesktopSidebar into workflow sections and tucks system tools under More Tools', async () => {
    const onSelectModule = vi.fn();
    const { user } = renderWithProviders(
      <DesktopSidebar
        layoutTier="desktop"
        visibleModules={DEFAULT_SETTINGS.moduleOrder}
        activeModule="pos"
        onSelectModule={onSelectModule}
        onLockTerminal={vi.fn()}
      />,
    );

    expect(screen.getByText('Daily Counter')).toBeInTheDocument();
    expect(screen.getByText('Catalog & Stock')).toBeInTheDocument();
    expect(screen.getByText('Business')).toBeInTheDocument();

    // Primary counter & business modules are immediately accessible
    expect(screen.getByRole('button', { name: 'POS Terminal' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Inventory Management' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();

    // Low-frequency system tools are collapsed by default under More Tools
    expect(screen.queryByRole('button', { name: 'API Docs' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Printers & Devices' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /More Tools/i }));

    expect(screen.getByRole('button', { name: 'Printers & Devices' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'API Docs' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Printers & Devices' }));
    expect(onSelectModule).toHaveBeenCalledWith('devices');
  });

  it('consolidates density, printer readiness, and screen preview inside the TopUtilityBar Display popover', async () => {
    const onOpenDevices = vi.fn();
    const { user } = renderWithProviders(
      <TopUtilityBar
        layoutTier="desktop"
        windowWidth={1440}
        activeModule="pos"
        onOpenSearch={vi.fn()}
        onOpenDevices={onOpenDevices}
      />,
    );

    expect(screen.queryByRole('dialog', { name: /Display and hardware options/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Display and hardware options' }));

    expect(
      await screen.findByRole('dialog', { name: /Display and hardware options/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Interface density' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Compact' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Touch' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Open Printers & Devices/i }));
    expect(onOpenDevices).toHaveBeenCalledTimes(1);
  });

  it('keeps advanced theme tokens, menu order, and tax override editors collapsed until requested in SettingsModule', async () => {
    const { user } = renderWithProviders(<SettingsModule />);

    // Theme & Navigation tab
    await user.click(screen.getByRole('button', { name: 'Theme & Navigation' }));
    expect(screen.getByText('Display & Startup Preferences')).toBeInTheDocument();
    expect(screen.queryByText('Export Config JSON')).not.toBeInTheDocument();
    expect(screen.queryByText('API Docs', { selector: 'span' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Advanced Colors, Fonts & JSON Config/i }));
    expect(screen.getByText('Export Config JSON')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Customize Menu/i }));
    expect(screen.getByText('API Docs', { selector: 'span' })).toBeInTheDocument();

    // POS, Tax & Receipts tab
    await user.click(screen.getByRole('button', { name: 'POS, Tax & Receipts' }));
    expect(screen.queryByText('Product Category Tax Overrides')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Configure Tax Rules/i }));
    expect(screen.getByText('Regional Tax Rates')).toBeInTheDocument();
    expect(screen.getByText('Product Category Tax Overrides')).toBeInTheDocument();
  });
});
