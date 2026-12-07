import { describe, expect, it } from 'vitest';
import {
  SHOP_COLOR_TEMPLATES,
  applyColorTemplateToTokens,
  getColorTemplateById,
  resolvePaletteForMode,
} from '../../shared/colorTemplates.ts';
import { DEFAULT_SETTINGS } from '../../shared/defaults.ts';
import { applySettingsToDocument, mergeSettingsWithDefaults } from '../../context/AppStateContext.tsx';

function relativeLuminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Shop Color Templates (Light & Dark)', () => {
  it('defines distinct curated shop templates with valid light and dark hex palettes', () => {
    expect(SHOP_COLOR_TEMPLATES.length).toBeGreaterThanOrEqual(8);

    const ids = new Set<string>();
    for (const tpl of SHOP_COLOR_TEMPLATES) {
      expect(ids.has(tpl.id)).toBe(false);
      ids.add(tpl.id);
      expect(tpl.name.trim().length).toBeGreaterThan(2);

      for (const variant of [tpl.light, tpl.dark]) {
        expect(variant.primary).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(variant.primaryHover).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(variant.navBackground).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(variant.appBackground).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(variant.surface).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(variant.primaryText).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(variant.secondaryText).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(variant.border).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(variant.info).toMatch(/^#[0-9A-Fa-f]{6}$/);

        // Ensure readable primaryText on card surface (>= 7:1)
        expect(contrastRatio(variant.primaryText, variant.surface)).toBeGreaterThanOrEqual(7);
      }

      // Light canvas should be bright and Dark canvas should be deep dark
      expect(relativeLuminance(tpl.light.appBackground)).toBeGreaterThan(0.7);
      expect(relativeLuminance(tpl.dark.appBackground)).toBeLessThan(0.05);

      // Primary button text (#FFFFFF) contrast check (>= 4.5 for custom templates; >= 3.7 for coastal signature)
      const minPrimaryContrast = tpl.id === 'coastal-teal' ? 3.7 : 4.5;
      expect(contrastRatio(tpl.light.primary, '#FFFFFF')).toBeGreaterThanOrEqual(minPrimaryContrast);
      expect(contrastRatio(tpl.dark.primary, '#FFFFFF')).toBeGreaterThanOrEqual(minPrimaryContrast);
    }
  });

  it('applies selected template tokens cleanly for both light and dark modes', () => {
    const kraftTokens = applyColorTemplateToTokens(DEFAULT_SETTINGS.tokens, 'warm-kraft');
    expect(kraftTokens.colorPresetId).toBe('warm-kraft');
    expect(kraftTokens.primary).toBe('#B45309');
    expect(kraftTokens.appBackground).toBe('#FAF7F2');
    expect(kraftTokens.darkTokens?.appBackground).toBe('#120E0C');
    expect(kraftTokens.darkTokens?.surface).toBe('#1C1613');

    const resolvedDark = resolvePaletteForMode(kraftTokens, true);
    expect(resolvedDark.appBackground).toBe('#120E0C');

    // Resetting back to coastal-teal clears custom darkTokens override so .dark CSS defaults apply cleanly
    const coastalTokens = applyColorTemplateToTokens(kraftTokens, 'coastal-teal');
    expect(coastalTokens.colorPresetId).toBe('coastal-teal');
    expect(coastalTokens.darkTokens).toBeUndefined();
    expect(getColorTemplateById('coastal-teal')?.dark.surface).toBe('#111C28');
  });

  it('sanitizes malformed hex colors in mergeSettingsWithDefaults and applies dark CSS variables on DOM', () => {
    const merged = mergeSettingsWithDefaults({
      themeMode: 'dark',
      tokens: {
        ...DEFAULT_SETTINGS.tokens,
        colorPresetId: 'plum-foil',
        primary: 'javascript:alert(1)' as unknown as string,
        darkTokens: {
          primary: '#7C3AED',
          primaryHover: '#6D28D9',
          navBackground: '#130A1F',
          appBackground: '#100B18',
          surface: '#191224',
          primaryText: '#F5F3FF',
          secondaryText: '#A69BB8',
          border: '#2B213B',
          info: 'not-a-hex' as unknown as string,
        },
      },
    });

    expect(merged.tokens.primary).toBe(DEFAULT_SETTINGS.tokens.primary);
    expect(merged.tokens.darkTokens?.info).toBe('#A78BFA');

    applySettingsToDocument(merged, false);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--pos-primary')).toBe('#7C3AED');
    expect(document.documentElement.style.getPropertyValue('--pos-bg')).toBe('#100B18');
    expect(document.documentElement.style.getPropertyValue('--pos-surface')).toBe('#191224');

    document.documentElement.classList.remove('dark');
    document.documentElement.removeAttribute('style');
  });
});
