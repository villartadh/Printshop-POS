import { describe, expect, it } from 'vitest';
import {
  getCategoryVisualTheme,
  getServiceVisualTheme,
} from '../../components/ui/ServiceIcon.tsx';
import {
  SHOP_COLOR_TEMPLATES,
  resolveReadableAccentText,
} from '../../shared/colorTemplates.ts';
import { DEMO_CATEGORIES, DEMO_SERVICES } from '../../shared/defaults.ts';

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

describe('Service Visual Themes & Dark Accent Contrast', () => {
  it('assigns distinct high-contrast themes across print, copy, photo, finishing, signage, and merch services', () => {
    const themesByServiceId = new Map<string, string>();
    for (const srv of DEMO_SERVICES) {
      const catName = DEMO_CATEGORIES.find((c) => c.id === srv.categoryId)?.name;
      const visual = getServiceVisualTheme({
        iconName: srv.iconName,
        categoryName: catName,
        categoryId: srv.categoryId,
      });
      themesByServiceId.set(srv.id, visual.id);
      expect(visual.badgeBgClass).toBeTruthy();
      expect(visual.badgeTextClass).toBeTruthy();
      expect(visual.dotClass).toBeTruthy();
    }

    expect(themesByServiceId.get('srv-bw-print')).toBe('slate');
    expect(themesByServiceId.get('srv-color-print')).toBe('cyan');
    expect(themesByServiceId.get('srv-photocopy')).toBe('blue');
    expect(themesByServiceId.get('srv-rush-id')).toBe('amber');
    expect(themesByServiceId.get('srv-photo-print')).toBe('amber');
    expect(themesByServiceId.get('srv-lamination')).toBe('emerald');
    expect(themesByServiceId.get('srv-soft-binding')).toBe('emerald');
    expect(themesByServiceId.get('srv-tarpaulin')).toBe('violet');
    expect(themesByServiceId.get('srv-id-lace')).toBe('rose');
  });

  it('maps each shop category to a distinct category icon and color theme', () => {
    const categoryThemeIds = DEMO_CATEGORIES.map((cat) => {
      const visual = getCategoryVisualTheme(cat.name, cat.id);
      expect(visual.iconName).toBeTruthy();
      return visual.theme.id;
    });

    expect(categoryThemeIds).toEqual(['blue', 'amber', 'emerald', 'violet', 'rose']);
  });

  it('resolves readable >= 4.5:1 --pos-accent-text colors for every dark shop color template', () => {
    for (const tpl of SHOP_COLOR_TEMPLATES) {
      const darkAccent = resolveReadableAccentText(tpl.dark, true);
      expect(darkAccent).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(contrastRatio(darkAccent, tpl.dark.surface)).toBeGreaterThanOrEqual(4.5);

      // Light mode retains primary brand hue directly
      expect(resolveReadableAccentText(tpl.light, false)).toBe(tpl.light.primary);
    }

    // Monochrome Ink has dark primary #3F3F46 which must be lifted for dark-surface text links
    const monochrome = SHOP_COLOR_TEMPLATES.find((tpl) => tpl.id === 'monochrome-ink')!;
    expect(resolveReadableAccentText(monochrome.dark, true)).not.toBe(monochrome.dark.primary);
  });
});
