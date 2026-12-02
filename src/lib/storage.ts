export const storageKeys = {
  sources: "magpiehub:sources",
  sourcesSig: "magpiehub:sources-sig",
  stars: "magpiehub:stars",
  live: "magpiehub:live",
  intro: "magpiehub:intro-seen"
} as const;

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
  }
}

export function readStringArray(key: string): string[] {
  const value = readJson<unknown>(key, []);
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}
