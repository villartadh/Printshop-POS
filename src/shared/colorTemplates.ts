import type { DesignTokens, ThemePaletteColors } from './types.ts';
import { sanitizeHexColor } from './security.ts';

export interface ShopColorTemplate {
  id: string;
  name: string;
  shopStyle: string;
  light: ThemePaletteColors;
  dark: ThemePaletteColors;
}

export const DEFAULT_DARK_PALETTE: ThemePaletteColors = {
  primary: '#0D9488',
  primaryHover: '#0F766E',
  navBackground: '#0B3445',
  appBackground: '#09111A',
  surface: '#111C28',
  primaryText: '#F1F5F9',
  secondaryText: '#94A3B8',
  border: '#1E2D3D',
  info: '#60A5FA',
};

export const SHOP_COLOR_TEMPLATES: ShopColorTemplate[] = [
  {
    id: 'coastal-teal',
    name: 'Coastal Print Studio',
    shopStyle: 'Everyday copy counter · Slate & oceanic teal',
    light: {
      primary: '#0D9488',
      primaryHover: '#0F766E',
      navBackground: '#0B3445',
      appBackground: '#F8FAFC',
      surface: '#FFFFFF',
      primaryText: '#0F172A',
      secondaryText: '#64748B',
      border: '#E2E8F0',
      info: '#2563EB',
    },
    dark: {
      ...DEFAULT_DARK_PALETTE,
    },
  },
  {
    id: 'blueprint-indigo',
    name: 'Blueprint Indigo',
    shopStyle: 'Wide-format CAD, plans & architectural prints',
    light: {
      primary: '#2563EB',
      primaryHover: '#1D4ED8',
      navBackground: '#101B3B',
      appBackground: '#F4F7FB',
      surface: '#FFFFFF',
      primaryText: '#0F172A',
      secondaryText: '#475569',
      border: '#DBE4F0',
      info: '#0369A1',
    },
    dark: {
      primary: '#2563EB',
      primaryHover: '#1D4ED8',
      navBackground: '#0A1226',
      appBackground: '#080E1A',
      surface: '#0F172A',
      primaryText: '#F1F5F9',
      secondaryText: '#94A3B8',
      border: '#1E293B',
      info: '#60A5FA',
    },
  },
  {
    id: 'cmyk-press',
    name: 'CMYK Press Studio',
    shopStyle: 'Commercial offset & high-volume pressroom',
    light: {
      primary: '#0369A1',
      primaryHover: '#075985',
      navBackground: '#18181B',
      appBackground: '#F7F7F9',
      surface: '#FFFFFF',
      primaryText: '#18181B',
      secondaryText: '#52525B',
      border: '#E4E4E7',
      info: '#0284C7',
    },
    dark: {
      primary: '#0369A1',
      primaryHover: '#0284C7',
      navBackground: '#0A0B0E',
      appBackground: '#0C0D10',
      surface: '#15171C',
      primaryText: '#F4F4F5',
      secondaryText: '#A1A1AA',
      border: '#27272A',
      info: '#38BDF8',
    },
  },
  {
    id: 'warm-kraft',
    name: 'Warm Paperie & Kraft',
    shopStyle: 'Boutique stationery, labels & kraft packaging',
    light: {
      primary: '#B45309',
      primaryHover: '#92400E',
      navBackground: '#2C221E',
      appBackground: '#FAF7F2',
      surface: '#FFFFFF',
      primaryText: '#1F1815',
      secondaryText: '#6E6259',
      border: '#E7DFD3',
      info: '#0F766E',
    },
    dark: {
      primary: '#B45309',
      primaryHover: '#92400E',
      navBackground: '#15100D',
      appBackground: '#120E0C',
      surface: '#1C1613',
      primaryText: '#F5EFE8',
      secondaryText: '#A89B90',
      border: '#2E2520',
      info: '#38BDF8',
    },
  },
  {
    id: 'emerald-offset',
    name: 'Emerald Offset',
    shopStyle: 'Eco-certified print & recycled board studio',
    light: {
      primary: '#047857',
      primaryHover: '#065F46',
      navBackground: '#092B21',
      appBackground: '#F4F8F6',
      surface: '#FFFFFF',
      primaryText: '#0F241D',
      secondaryText: '#4B6359',
      border: '#D5E4DC',
      info: '#0369A1',
    },
    dark: {
      primary: '#047857',
      primaryHover: '#065F46',
      navBackground: '#071A14',
      appBackground: '#07130F',
      surface: '#0F201A',
      primaryText: '#ECFDF5',
      secondaryText: '#86A699',
      border: '#1B352C',
      info: '#34D399',
    },
  },
  {
    id: 'crimson-proof',
    name: 'Crimson Proofing',
    shopStyle: 'Editorial prepress, photo lab & custom signs',
    light: {
      primary: '#B91C1C',
      primaryHover: '#991B1B',
      navBackground: '#2B1116',
      appBackground: '#FAF7F7',
      surface: '#FFFFFF',
      primaryText: '#1C1012',
      secondaryText: '#6B585B',
      border: '#EADDDD',
      info: '#2563EB',
    },
    dark: {
      primary: '#DC2626',
      primaryHover: '#B91C1C',
      navBackground: '#180A0D',
      appBackground: '#140B0D',
      surface: '#1F1215',
      primaryText: '#FDF2F2',
      secondaryText: '#B89EA2',
      border: '#362025',
      info: '#60A5FA',
    },
  },
  {
    id: 'plum-foil',
    name: 'Plum Foil Studio',
    shopStyle: 'Luxury invitations, foil stamping & specialty print',
    light: {
      primary: '#6D28D9',
      primaryHover: '#5B21B6',
      navBackground: '#26133B',
      appBackground: '#F9F7FB',
      surface: '#FFFFFF',
      primaryText: '#1A1026',
      secondaryText: '#645875',
      border: '#E5DDF0',
      info: '#0369A1',
    },
    dark: {
      primary: '#7C3AED',
      primaryHover: '#6D28D9',
      navBackground: '#130A1F',
      appBackground: '#100B18',
      surface: '#191224',
      primaryText: '#F5F3FF',
      secondaryText: '#A69BB8',
      border: '#2B213B',
      info: '#A78BFA',
    },
  },
  {
    id: 'monochrome-ink',
    name: 'Monochrome Ink',
    shopStyle: 'Minimalist laser printing & document center',
    light: {
      primary: '#27272A',
      primaryHover: '#18181B',
      navBackground: '#111315',
      appBackground: '#F5F5F6',
      surface: '#FFFFFF',
      primaryText: '#111315',
      secondaryText: '#52525B',
      border: '#E0E0E4',
      info: '#2563EB',
    },
    dark: {
      primary: '#3F3F46',
      primaryHover: '#52525B',
      navBackground: '#0D0E10',
      appBackground: '#0A0B0C',
      surface: '#141619',
      primaryText: '#F4F4F5',
      secondaryText: '#A1A1AA',
      border: '#27272A',
      info: '#60A5FA',
    },
  },
];

export function getColorTemplateById(id: string | undefined | null): ShopColorTemplate | undefined {
  if (!id) return undefined;
  return SHOP_COLOR_TEMPLATES.find((tpl) => tpl.id === id);
}

export function sanitizeThemePaletteColors(
  raw: unknown,
  fallback: ThemePaletteColors,
): ThemePaletteColors {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    primary: sanitizeHexColor(obj.primary, fallback.primary),
    primaryHover: sanitizeHexColor(obj.primaryHover, fallback.primaryHover),
    navBackground: sanitizeHexColor(obj.navBackground, fallback.navBackground),
    appBackground: sanitizeHexColor(obj.appBackground, fallback.appBackground),
    surface: sanitizeHexColor(obj.surface, fallback.surface),
    primaryText: sanitizeHexColor(obj.primaryText, fallback.primaryText),
    secondaryText: sanitizeHexColor(obj.secondaryText, fallback.secondaryText),
    border: sanitizeHexColor(obj.border, fallback.border),
    info: sanitizeHexColor(obj.info, fallback.info),
  };
}

export function applyColorTemplateToTokens(
  currentTokens: DesignTokens,
  templateId: string,
): DesignTokens {
  const template = getColorTemplateById(templateId);
  if (!template) return currentTokens;

  return {
    ...currentTokens,
    ...template.light,
    colorPresetId: template.id,
    // Coastal Teal matches `.dark` rules in index.css when omitted so default dark behavior remains uniform.
    darkTokens: template.id === 'coastal-teal' ? undefined : { ...template.dark },
  };
}

export function resolvePaletteForMode(
  tokens: DesignTokens,
  shouldBeDark: boolean,
): ThemePaletteColors {
  if (!shouldBeDark) {
    return {
      primary: tokens.primary,
      primaryHover: tokens.primaryHover,
      navBackground: tokens.navBackground,
      appBackground: tokens.appBackground,
      surface: tokens.surface,
      primaryText: tokens.primaryText,
      secondaryText: tokens.secondaryText,
      border: tokens.border,
      info: tokens.info,
    };
  }
  if (tokens.darkTokens) {
    return tokens.darkTokens;
  }
  const preset = getColorTemplateById(tokens.colorPresetId);
  if (preset) {
    return preset.dark;
  }
  return {
    ...DEFAULT_DARK_PALETTE,
    primary: tokens.primary || DEFAULT_DARK_PALETTE.primary,
    primaryHover: tokens.primaryHover || DEFAULT_DARK_PALETTE.primaryHover,
    navBackground: tokens.navBackground || DEFAULT_DARK_PALETTE.navBackground,
  };
}

function hexLuminance(hex: string): number {
  const normalized = sanitizeHexColor(hex, '#000000');
  const num = Number.parseInt(normalized.slice(1), 16);
  const channels = [(num >> 16) & 255, (num >> 8) & 255, num & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function hexContrastRatio(hexA: string, hexB: string): number {
  const lumA = hexLuminance(hexA);
  const lumB = hexLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Ensures accent text/links displayed directly on dark surfaces stay bright and
 * readable (>= 4.5:1 contrast), even when primary button fills are intentionally dark.
 */
export function resolveReadableAccentText(
  palette: ThemePaletteColors,
  isDarkMode: boolean,
): string {
  if (!isDarkMode) {
    return palette.primary;
  }
  if (hexContrastRatio(palette.primary, palette.surface) >= 4.5) {
    return palette.primary;
  }
  if (hexContrastRatio(palette.info, palette.surface) >= 4.5) {
    return palette.info;
  }
  return '#5EEAD4';
}

