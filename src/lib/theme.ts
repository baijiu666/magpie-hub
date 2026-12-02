import { useSyncExternalStore } from "react";

type Theme = "light" | "dark" | "system";

export const themeStorageKey = "theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();

function readStoredTheme(): Theme {
  try {
    const value = localStorage.getItem(themeStorageKey);
    if (value === "light" || value === "dark") return value;
  } catch {
  }
  return "system";
}

function prefersDark() {
  return window.matchMedia(DARK_QUERY).matches;
}

function resolveDark(theme: Theme) {
  return theme === "dark" || (theme === "system" && prefersDark());
}

function applyTheme(theme: Theme) {
  const dark = resolveDark(theme);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

function emit() {
  for (const listener of listeners) listener();
}

function onSystemChange() {
  applyTheme(currentTheme);
  emit();
}

function onStorageChange(event: StorageEvent) {
  if (event.key !== themeStorageKey) return;
  currentTheme = readStoredTheme();
  applyTheme(currentTheme);
  emit();
}

let mediaQuery: MediaQueryList | null = null;

let currentTheme: Theme = typeof window === "undefined" ? "system" : readStoredTheme();

if (typeof document !== "undefined") applyTheme(currentTheme);

export function setTheme(theme: Theme) {
  currentTheme = theme;
  try {
    localStorage.setItem(themeStorageKey, theme);
  } catch {
  }
  applyTheme(theme);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    mediaQuery = window.matchMedia(DARK_QUERY);
    mediaQuery.addEventListener("change", onSystemChange);
    window.addEventListener("storage", onStorageChange);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      mediaQuery?.removeEventListener("change", onSystemChange);
      window.removeEventListener("storage", onStorageChange);
      mediaQuery = null;
    }
  };
}

const readTheme = () => currentTheme;
const readResolvedTheme = () => (resolveDark(currentTheme) ? "dark" : "light");

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, readTheme, readTheme);
  const resolvedTheme = useSyncExternalStore(subscribe, readResolvedTheme, readResolvedTheme);
  return { theme, resolvedTheme };
}
