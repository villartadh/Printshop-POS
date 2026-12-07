import { afterEach, describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { SettingsModule } from '../../modules/settings/SettingsModule.tsx';
import { SHOP_COLOR_TEMPLATES } from '../../shared/colorTemplates.ts';

describe('SettingsModule — Shop Color Templates UI', () => {
  afterEach(() => {
    document.documentElement.classList.remove('dark');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('style');
  });

  it('lets users browse pre-built shop templates and apply both Light and Dark variants live', async () => {
    const { user } = renderWithProviders(<SettingsModule />);

    await user.click(screen.getByRole('button', { name: 'Theme & Navigation' }));

    expect(screen.getByText(/Shop Color Templates/i)).toBeInTheDocument();
    for (const tpl of SHOP_COLOR_TEMPLATES) {
      expect(screen.getByTestId(`color-template-${tpl.id}`)).toBeInTheDocument();
    }

    // Apply Blueprint Indigo in Dark option
    await user.click(screen.getByRole('button', { name: 'Apply Blueprint Indigo Dark' }));

    const root = document.documentElement;
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.style.getPropertyValue('--pos-primary')).toBe('#2563EB');
    expect(root.style.getPropertyValue('--pos-nav-bg')).toBe('#0A1226');
    expect(root.style.getPropertyValue('--pos-bg')).toBe('#080E1A');
    expect(root.style.getPropertyValue('--pos-surface')).toBe('#0F172A');

    // Switch to Warm Paperie & Kraft in Light option
    await user.click(screen.getByRole('button', { name: 'Apply Warm Paperie & Kraft Light' }));

    expect(root.classList.contains('dark')).toBe(false);
    expect(root.getAttribute('data-theme')).toBe('light');
    expect(root.style.getPropertyValue('--pos-primary')).toBe('#B45309');
    expect(root.style.getPropertyValue('--pos-nav-bg')).toBe('#2C221E');
    expect(root.style.getPropertyValue('--pos-bg')).toBe('#FAF7F2');
    expect(root.style.getPropertyValue('--pos-surface')).toBe('#FFFFFF');

    // Apply Coastal Print Studio back in Dark option — leaves CSS .dark rules in charge cleanly
    await user.click(screen.getByRole('button', { name: 'Apply Coastal Print Studio Dark' }));
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.getPropertyValue('--pos-bg')).toBe('');
    expect(root.style.getPropertyValue('--pos-primary')).toBe('#0D9488');
  });
});
