import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEFAULT_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_CUSTOMERS,
  DEMO_INVENTORY,
  DEMO_SERVICES,
} from '../../shared/defaults.ts';

const mockNotify = vi.fn();

vi.mock('../../context/AppContext.tsx', () => ({
  useApp: () => ({
    settings: DEFAULT_SETTINGS,
    categories: DEMO_CATEGORIES,
    services: DEMO_SERVICES,
    inventory: DEMO_INVENTORY,
    customers: DEMO_CUSTOMERS,
    transactions: [],
    session: {
      token: 'tok-calc',
      user: { id: 'usr-1', username: 'cashier', fullName: 'Cashier One', role: 'admin' },
    },
    activeShift: null,
    submitTransaction: vi.fn(),
    deleteHeldOrder: vi.fn(),
    createCustomer: vi.fn(),
    hasPermission: () => true,
    notify: mockNotify,
  }),
}));

import { PosModule } from '../../modules/pos/PosModule.tsx';
import { PrintPricingCalculator } from '../../components/pos/PrintPricingCalculator.tsx';

describe('Standalone PrintPricingCalculator & POS workspace integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('recalculates quote live when dimensions, paper type, quantity, and rush change', async () => {
    const user = userEvent.setup();
    render(<PrintPricingCalculator />);

    const totalEl = screen.getByTestId('calculator-quote-total');
    // Default: 3x2 ft (6 sq ft) * 25/sq ft (13oz Outdoor Tarpaulin) * qty 1 = $150.00
    expect(totalEl).toHaveTextContent('150.00');

    // Change dimensions to 4 x 3 ft = 12 sq ft * 25 = 300.00
    const widthInput = screen.getByLabelText('Calculator width');
    const heightInput = screen.getByLabelText('Calculator height');
    fireEvent.change(widthInput, { target: { value: '4' } });
    fireEvent.change(heightInput, { target: { value: '3' } });
    expect(totalEl).toHaveTextContent('300.00');

    // Switch paper type to 120gsm Matte Coated ($12/sq ft) -> 12 * 12 = 144.00
    await user.selectOptions(screen.getByLabelText('Paper type'), 'matte_120gsm');
    expect(totalEl).toHaveTextContent('144.00');

    // Click quick quantity ×25 (10% bulk discount -> 144 * 25 * 0.90 = 3,240.00)
    await user.click(screen.getByRole('button', { name: '×25' }));
    expect(totalEl).toHaveTextContent('3,240.00');
  });

  it('mounts inside the POS workspace as a standalone tool and adds calculated quotes to the active order', async () => {
    const user = userEvent.setup();
    render(<PosModule layoutTier="desktop" />);

    const calcToggle = screen.getByRole('button', { name: /Price Calculator/i });
    expect(calcToggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(calcToggle);
    expect(calcToggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('print-pricing-calculator')).toBeInTheDocument();

    // Configure 2x2 ft on Adhesive Vinyl Decal (35/sq ft * 4 = 140.00) with Qty 1
    fireEvent.change(screen.getByLabelText('Calculator width'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Calculator height'), { target: { value: '2' } });
    await user.selectOptions(screen.getByLabelText('Paper type'), 'vinyl_sticker');
    expect(screen.getByTestId('calculator-quote-total')).toHaveTextContent('140.00');

    await user.click(screen.getByRole('button', { name: /Add Quote to Order/i }));

    expect(screen.getByText('Current order (1)')).toBeInTheDocument();
    expect(screen.getByText('Custom Print · Adhesive Vinyl Decal')).toBeInTheDocument();
    expect(mockNotify).toHaveBeenCalledWith(
      expect.stringContaining('Added calculated print quote'),
      'success',
    );

    // Return to service catalog inside POS workspace
    await user.click(screen.getByRole('button', { name: /Back to Catalog/i }));
    expect(screen.queryByTestId('print-pricing-calculator')).not.toBeInTheDocument();
    expect(screen.getByText('Current order (1)')).toBeInTheDocument();
  });
});
