import { useSyncExternalStore } from 'react';

/**
 * Dark / light theme. The choice is saved in localStorage so it is kept
 * between visits. With no saved choice we follow the computer's setting.
 * index.html applies the class before React starts, so there is no flash.
 */
export type Theme = 'dark' | 'light';

const KEY = 'sentinel.theme';
const listeners = new Set<() => void>();

function current(): Theme {
  return document.documentElement.classList.contains('light') ? 'light' : 'dark';
}

export function setTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.remove('dark', 'light');
  root.classList.add(theme);
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* private mode: the choice just isn't remembered */
  }
  listeners.forEach((l) => l());
}

export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    current,
  );
  return [theme, () => setTheme(theme === 'dark' ? 'light' : 'dark')];
}
