/**
 * Day / Night.
 *
 * The palette lives in CSS variables (see styles.css); this module decides which set is active
 * and keeps the browser chrome in step. NightOps defaults to Soft Obsidian (underground garages)
 * and remembers a Day choice for office / outdoor use.
 */
import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const KEY = 'nightops.theme.v2';
const THEME_COLOR: Record<ResolvedTheme, string> = { light: '#F4F7FA', dark: '#090D14' };

function readChoice(): ThemeChoice {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

let choice: ThemeChoice = typeof window !== 'undefined' ? readChoice() : 'dark';
const listeners = new Set<() => void>();

export const resolved = (): ResolvedTheme => choice;

export interface WipeOrigin {
  x: number;
  y: number;
}

export function applyTheme(origin?: WipeOrigin) {
  const theme = resolved();
  const root = document.documentElement;
  const commit = () => {
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  };
  const doc =
    typeof document !== 'undefined'
      ? (document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } })
      : null;
  const reduce =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  if (doc?.startViewTransition && !reduce && origin && typeof window !== 'undefined') {
    const r = Math.hypot(Math.max(origin.x, window.innerWidth - origin.x), Math.max(origin.y, window.innerHeight - origin.y));
    root.style.setProperty('--wipe-x', `${origin.x}px`);
    root.style.setProperty('--wipe-y', `${origin.y}px`);
    root.style.setProperty('--wipe-r', `${Math.ceil(r)}px`);
    root.classList.add('theme-wipe');
    try {
      const t = doc.startViewTransition(commit);
      void t.ready.finally(() => window.setTimeout(() => root.classList.remove('theme-wipe'), 520));
      return;
    } catch {
      root.classList.remove('theme-wipe');
    }
  }
  commit();
}

function emit(origin?: WipeOrigin) {
  applyTheme(origin);
  listeners.forEach((l) => l());
}

let bound = false;

export function initTheme() {
  applyTheme();
  if (bound) return;
  bound = true;
}

export function setTheme(next: ThemeChoice, origin?: WipeOrigin) {
  choice = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* private mode */
  }
  emit(origin);
}

export const themeChoice = (): ThemeChoice => choice;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useTheme = (): { theme: ResolvedTheme; setTheme: (t: ThemeChoice, origin?: WipeOrigin) => void; toggle: (origin?: WipeOrigin) => void } => {
  const value = useSyncExternalStore(subscribe, resolved, resolved);
  return {
    theme: value,
    setTheme,
    toggle: (origin) => setTheme(value === 'dark' ? 'light' : 'dark', origin),
  };
};
