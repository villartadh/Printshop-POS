import React from 'react';
import {
  BookOpen,
  Camera,
  Contact,
  Copy,
  FileText,
  Image,
  Layers,
  Palette,
  Printer,
  Ribbon,
  ScanLine,
  Scissors,
  Sparkles,
  Tag,
} from 'lucide-react';

export const AVAILABLE_SERVICE_ICONS = [
  'FileText',
  'Palette',
  'Copy',
  'Contact',
  'Layers',
  'BookOpen',
  'Ribbon',
  'Image',
  'Camera',
  'Printer',
  'ScanLine',
  'Scissors',
  'Tag',
] as const;

export interface ServiceVisualTheme {
  id: 'slate' | 'blue' | 'cyan' | 'amber' | 'emerald' | 'violet' | 'rose';
  headerBgClass: string;
  badgeBgClass: string;
  badgeBorderClass: string;
  badgeTextClass: string;
  dotClass: string;
  hoverBorderClass: string;
}

const VISUAL_THEMES: Record<ServiceVisualTheme['id'], ServiceVisualTheme> = {
  slate: {
    id: 'slate',
    headerBgClass: 'bg-slate-100',
    badgeBgClass: 'bg-white',
    badgeBorderClass: 'border-slate-300',
    badgeTextClass: 'text-slate-800',
    dotClass: 'bg-slate-700',
    hoverBorderClass: 'hover:border-slate-500 dark:hover:border-slate-600',
  },
  blue: {
    id: 'blue',
    headerBgClass: 'bg-blue-50',
    badgeBgClass: 'bg-blue-100',
    badgeBorderClass: 'border-blue-200',
    badgeTextClass: 'text-blue-700',
    dotClass: 'bg-blue-600',
    hoverBorderClass: 'hover:border-blue-500 dark:hover:border-blue-500',
  },
  cyan: {
    id: 'cyan',
    headerBgClass: 'bg-cyan-50',
    badgeBgClass: 'bg-cyan-100',
    badgeBorderClass: 'border-cyan-200',
    badgeTextClass: 'text-cyan-700',
    dotClass: 'bg-cyan-600',
    hoverBorderClass: 'hover:border-cyan-500 dark:hover:border-cyan-500',
  },
  amber: {
    id: 'amber',
    headerBgClass: 'bg-amber-50',
    badgeBgClass: 'bg-amber-100',
    badgeBorderClass: 'border-amber-200',
    badgeTextClass: 'text-amber-800',
    dotClass: 'bg-amber-600',
    hoverBorderClass: 'hover:border-amber-500 dark:hover:border-amber-500',
  },
  emerald: {
    id: 'emerald',
    headerBgClass: 'bg-emerald-50',
    badgeBgClass: 'bg-emerald-100',
    badgeBorderClass: 'border-emerald-200',
    badgeTextClass: 'text-emerald-700',
    dotClass: 'bg-emerald-600',
    hoverBorderClass: 'hover:border-emerald-500 dark:hover:border-emerald-500',
  },
  violet: {
    id: 'violet',
    headerBgClass: 'bg-violet-50',
    badgeBgClass: 'bg-violet-100',
    badgeBorderClass: 'border-violet-200',
    badgeTextClass: 'text-violet-700',
    dotClass: 'bg-violet-600',
    hoverBorderClass: 'hover:border-violet-500 dark:hover:border-violet-500',
  },
  rose: {
    id: 'rose',
    headerBgClass: 'bg-rose-50',
    badgeBgClass: 'bg-rose-100',
    badgeBorderClass: 'border-rose-200',
    badgeTextClass: 'text-rose-700',
    dotClass: 'bg-rose-600',
    hoverBorderClass: 'hover:border-rose-500 dark:hover:border-rose-500',
  },
};

export interface CategoryVisualInfo {
  iconName: string;
  theme: ServiceVisualTheme;
}

export function getCategoryVisualTheme(
  categoryName?: string,
  categoryId?: string,
): CategoryVisualInfo {
  const key = `${categoryId || ''} ${categoryName || ''}`.toLowerCase();
  if (key.includes('photo')) {
    return { iconName: 'Camera', theme: VISUAL_THEMES.amber };
  }
  if (key.includes('finish') || key.includes('bind') || key.includes('laminat')) {
    return { iconName: 'Layers', theme: VISUAL_THEMES.emerald };
  }
  if (key.includes('sign') || key.includes('large') || key.includes('banner') || key.includes('tarp')) {
    return { iconName: 'Image', theme: VISUAL_THEMES.violet };
  }
  if (key.includes('merch') || key.includes('id') || key.includes('lanyard')) {
    return { iconName: 'Ribbon', theme: VISUAL_THEMES.rose };
  }
  if (key.includes('print') || key.includes('copy') || key.includes('doc')) {
    return { iconName: 'Printer', theme: VISUAL_THEMES.blue };
  }
  return { iconName: 'Tag', theme: VISUAL_THEMES.cyan };
}

/**
 * Resolves a distinct, high-contrast visual style for a print service so cashiers
 * can immediately identify and point to services by both icon shape and color family.
 */
export function getServiceVisualTheme(params: {
  iconName?: string;
  categoryName?: string;
  categoryId?: string;
}): ServiceVisualTheme {
  const icon = (params.iconName || '').trim();
  switch (icon) {
    case 'Palette':
      return VISUAL_THEMES.cyan;
    case 'Copy':
      return VISUAL_THEMES.blue;
    case 'FileText':
      return VISUAL_THEMES.slate;
    case 'Camera':
    case 'Contact':
      return VISUAL_THEMES.amber;
    case 'Layers':
    case 'BookOpen':
    case 'Scissors':
      return VISUAL_THEMES.emerald;
    case 'Image':
    case 'ScanLine':
      return VISUAL_THEMES.violet;
    case 'Ribbon':
    case 'Tag':
    case 'Sparkles':
      return VISUAL_THEMES.rose;
    default:
      return getCategoryVisualTheme(params.categoryName, params.categoryId).theme;
  }
}

export const ServiceIcon: React.FC<{ name?: string; className?: string }> = ({
  name = 'Printer',
  className = 'w-5 h-5',
}) => {
  switch (name) {
    case 'FileText':
      return <FileText className={className} />;
    case 'Palette':
      return <Palette className={className} />;
    case 'Copy':
      return <Copy className={className} />;
    case 'Contact':
      return <Contact className={className} />;
    case 'Layers':
      return <Layers className={className} />;
    case 'BookOpen':
      return <BookOpen className={className} />;
    case 'Ribbon':
      return <Ribbon className={className} />;
    case 'Image':
      return <Image className={className} />;
    case 'Camera':
      return <Camera className={className} />;
    case 'ScanLine':
      return <ScanLine className={className} />;
    case 'Scissors':
      return <Scissors className={className} />;
    case 'Tag':
      return <Tag className={className} />;
    case 'Sparkles':
      return <Sparkles className={className} />;
    default:
      return <Printer className={className} />;
  }
};
