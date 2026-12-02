import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { TopUtilityBar } from '../../components/layout/TopUtilityBar.tsx';
import { HelpToolkitPanel } from '../../components/help/HelpToolkitPanel.tsx';
import { useApp } from '../../context/AppContext.tsx';
import type { ModuleId } from '../../shared/types.ts';

const HelpToolkitHarness: React.FC<{ initialModule?: ModuleId }> = ({ initialModule }) => {
  const { activeModule, setActiveModule } = useApp();

  React.useEffect(() => {
    if (initialModule) {
      setActiveModule(initialModule);
    }
  }, [initialModule, setActiveModule]);

  return (
    <div>
      <div data-testid="active-module-indicator">{activeModule}</div>
      <TopUtilityBar
        layoutTier="desktop"
        windowWidth={1280}
        activeModule={activeModule}
        onOpenSearch={vi.fn()}
        onOpenDevices={vi.fn()}
      />
      <HelpToolkitPanel />
    </div>
  );
};

describe('Help Icon & Help Toolkit UI', () => {
  it('opens the Help Toolkit when clicking the Help icon and toggles closed on Escape or Close button', async () => {
    const { user } = renderWithProviders(<HelpToolkitHarness />);

    const helpBtn = screen.getByRole('button', { name: 'Toggle Help Toolkit' });
    expect(helpBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('dialog', { name: 'Help Toolkit' })).not.toBeInTheDocument();

    await user.click(helpBtn);

    expect(helpBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('dialog', { name: 'Help Toolkit' })).toBeInTheDocument();
    expect(screen.getByText('Store Quick-Start Checklist')).toBeInTheDocument();
    expect(screen.getByText('How to Ring Up an Order at POS')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close Help Toolkit' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Help Toolkit' })).not.toBeInTheDocument();
    });
    expect(helpBtn).toHaveAttribute('aria-pressed', 'false');
  });

  it('switches between Create Service and Add Inventory guides, filters by search, and navigates to target modules', async () => {
    const { user } = renderWithProviders(<HelpToolkitHarness initialModule="inventory" />);

    await user.click(screen.getByRole('button', { name: 'Toggle Help Toolkit' }));

    // Context-aware: initialModule="inventory" auto-selects Add Inventory guide
    expect(screen.getByText('How to Add Inventory & Track Stock')).toBeInTheDocument();

    // Switch to Create Service guide via chip button
    await user.click(screen.getByRole('button', { name: /Create Service/i }));
    expect(screen.getByText('How to Create a Printing Service')).toBeInTheDocument();
    expect(screen.getByText(/Start from a Blueprint or click Add Service/i)).toBeInTheDocument();

    // Navigate directly to Services & Pricing using the footer CTA
    await user.click(screen.getByRole('button', { name: /Open Services & Pricing/i }));
    expect(screen.getByTestId('active-module-indicator')).toHaveTextContent('services');

    // Filter guides by search query
    const searchInput = screen.getByPlaceholderText(/Search help guides/i);
    await user.type(searchInput, 'threshold');
    expect(screen.getByRole('button', { name: /Add Inventory/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cash Shifts/i })).not.toBeInTheDocument();

    // Select filtered Add Inventory guide and navigate via footer CTA
    await user.click(screen.getByRole('button', { name: /Add Inventory/i }));
    expect(screen.getByText('How to Add Inventory & Track Stock')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Open Inventory Management/i }));
    expect(screen.getByTestId('active-module-indicator')).toHaveTextContent('inventory');
  });

  it('works cleanly in mobile layout and allows jumping via Store Quick-Start Checklist', async () => {
    const { user } = renderWithProviders(
      <div>
        <TopUtilityBar
          layoutTier="mobile"
          windowWidth={390}
          activeModule="pos"
          onOpenSearch={vi.fn()}
          onOpenDevices={vi.fn()}
        />
        <HelpToolkitPanel />
      </div>,
    );

    const helpBtn = screen.getByRole('button', { name: 'Toggle Help Toolkit' });
    await user.click(helpBtn);

    expect(screen.getByRole('dialog', { name: 'Help Toolkit' })).toBeInTheDocument();
    expect(screen.getByText(/0\/5 setup essentials ready/i)).toBeInTheDocument();

    // Checklist items include Go buttons for incomplete items
    const goButtons = screen.getAllByRole('button', { name: /^Go$/i });
    expect(goButtons.length).toBe(5);
    await user.click(goButtons[0]);

    // Clicking the first checklist Go button jumps to Services & auto-selects Create Service guide
    expect(screen.getByText('How to Create a Printing Service')).toBeInTheDocument();
  });
});
