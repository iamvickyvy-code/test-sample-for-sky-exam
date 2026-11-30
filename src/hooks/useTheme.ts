import { useCallback, useEffect, useState } from 'react';
import type { ThemeMode } from '../types';

const THEME_STORAGE_KEY = 'skyexam_theme_v1';

function readStoredTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'cyber' || raw === 'dark' || raw === 'light') {
      return raw;
    }
  } catch {
    // ignore storage access errors
  }
  return 'cyber';
}

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const color =
      theme === 'cyber' ? '#050505' : theme === 'dark' ? '#0B111D' : '#F5F7FB';
    metaTheme.setAttribute('content', color);
  }
}

export function useTheme(
  cloudThemePreference?: ThemeMode | null,
  onPersistCloudTheme?: (theme: ThemeMode) => Promise<void>
) {
  const [theme, setThemeState] = useState<ThemeMode>(() => readStoredTheme());

  // Apply theme attribute whenever local theme changes
  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore quota/private mode errors
    }
  }, [theme]);

  // Hydrate from authenticated Firestore profile after sign-in so preference persists across login/logout
  useEffect(() => {
    if (
      cloudThemePreference === 'cyber' ||
      cloudThemePreference === 'dark' ||
      cloudThemePreference === 'light'
    ) {
      setThemeState(cloudThemePreference);
    }
  }, [cloudThemePreference]);

  const setTheme = useCallback(
    async (next: ThemeMode) => {
      setThemeState(next);
      applyThemeToDocument(next);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      if (onPersistCloudTheme) {
        try {
          await onPersistCloudTheme(next);
        } catch {
          // keep local selection even if offline
        }
      }
    },
    [onPersistCloudTheme]
  );

  return { theme, setTheme };
}
