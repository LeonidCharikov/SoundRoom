export type AppThemeId = 'dark' | 'light' | 'oled' | 'slate';

export interface AppThemeOption {
  id: AppThemeId;
  name: string;
  description: string;
  swatches: [string, string, string];
}

export const APP_THEMES: AppThemeOption[] = [
  {
    id: 'dark',
    name: 'Dark Studio',
    description: 'Default charcoal console with warm orange accents.',
    swatches: ['#090A0D', '#14171F', '#F97316'],
  },
  {
    id: 'light',
    name: 'Light Studio',
    description: 'Crisp daylight workspace with high-contrast surfaces.',
    swatches: ['#F4F6F8', '#FFFFFF', '#EA580C'],
  },
  {
    id: 'oled',
    name: 'OLED Black',
    description: 'True black canvas for zero-glare night listening.',
    swatches: ['#000000', '#0D0E12', '#F97316'],
  },
  {
    id: 'slate',
    name: 'Midnight Slate',
    description: 'Cool deep-slate studio tones with crisp legibility.',
    swatches: ['#0B1120', '#162033', '#F97316'],
  },
];

const THEME_STORAGE_KEY = 'soundroom_theme_v1';
const VALID_THEMES = new Set<AppThemeId>(['dark', 'light', 'oled', 'slate']);

export function getSavedTheme(): AppThemeId {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw && VALID_THEMES.has(raw as AppThemeId)) {
      return raw as AppThemeId;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'dark';
}

export function applyTheme(theme: AppThemeId): void {
  const safeTheme: AppThemeId = VALID_THEMES.has(theme) ? theme : 'dark';
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = safeTheme;
    document.documentElement.style.colorScheme = safeTheme === 'light' ? 'light' : 'dark';
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, safeTheme);
  } catch {
    // Ignore storage access errors
  }
}

export function initTheme(): AppThemeId {
  const saved = getSavedTheme();
  applyTheme(saved);
  return saved;
}
