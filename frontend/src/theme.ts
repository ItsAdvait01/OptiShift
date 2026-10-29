import { useCallback, useLayoutEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'optishift.theme';

function isTheme(value: string | null): value is Theme {
  return value === 'light' || value === 'dark';
}

function getStoredTheme(): Theme | null {
  if (typeof window === 'undefined') return null;

  try {
    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(storedTheme) ? storedTheme : null;
  } catch {
    return null;
  }
}

function getPreferredTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

// Initialize before the app's auth/loading screens render as well as the shell.
if (typeof document !== 'undefined') {
  document.documentElement.dataset.theme = getStoredTheme() ?? getPreferredTheme();
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => getStoredTheme() ?? getPreferredTheme());

  useLayoutEffect(() => {
    const root = document.documentElement;
    // Change foregrounds and surfaces atomically. Interpolating them separately
    // can briefly produce unreadable text, especially on primary buttons.
    root.classList.add('theme-switching');
    root.dataset.theme = theme;
    void root.offsetWidth;
    const frame = window.requestAnimationFrame(() => root.classList.remove('theme-switching'));

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Theme rendering still works when storage is unavailable.
    }
    return () => {
      window.cancelAnimationFrame(frame);
      root.classList.remove('theme-switching');
    };
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((currentTheme) => (currentTheme === 'dark' ? 'light' : 'dark'));
  }, []);

  return { theme, toggleTheme };
}
