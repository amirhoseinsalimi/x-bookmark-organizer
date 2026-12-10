import { THEME_MIRROR_STORAGE_KEY, type ThemePreference } from '@xbm/shared';

function isValidTheme(val: string | null): val is ThemePreference {
  return val === 'light' || val === 'dark' || val === 'system';
}

export function readMirroredTheme(): ThemePreference {
  try {
    const val = window.localStorage.getItem(THEME_MIRROR_STORAGE_KEY);
    return isValidTheme(val) ? val : 'system';
  } catch {
    return 'system';
  }
}

export function writeMirroredTheme(theme: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_MIRROR_STORAGE_KEY, theme);
  } catch {
    // Ignore storage-disabled environments gracefully; IndexedDB / in-memory preference still applies.
  }
}

export function resolveEffectiveTheme(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') {
    return pref;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyThemeToDocument(pref: ThemePreference): void {
  if (typeof document === 'undefined') {
    return;
  }
  const resolved = resolveEffectiveTheme(pref);
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.classList.toggle('dark', resolved === 'dark');
  document.documentElement.style.colorScheme = resolved;
}
