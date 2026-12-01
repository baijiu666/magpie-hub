import { releaseAssetUrl } from "../../shared/releases.mjs";

const LATEST_API = "https://usemagpie.ai/api/latest";
const STABLE_API = "https://usemagpie.ai/api/latest?channel=stable";
const CACHE_KEY = "magpiehub:release-latest";
const TTL_MS = 10 * 60_000;

export interface ReleaseInfo {
  latest: string;
  stable: string | null;
  latestAt?: string;
  source: "official" | "snapshot" | "config";
}

interface OfficialRelease {
  version?: string;
  published?: string;
}

interface ReleaseChannel {
  version: string;
  publishedAt?: string;
}

interface CachedReleases {
  at: number;
  latest: string;
  stable?: string | null;
  latestAt?: string;
}

function readCache(): CachedReleases | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedReleases;
    if (!parsed?.at || !parsed.latest) return null;
    if (Date.now() - parsed.at > TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(latest: string, stable: string | null, latestAt?: string) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), latest, stable, latestAt }));
  } catch {
  }
}

async function fetchOfficial(url: string): Promise<ReleaseChannel | null> {
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const data = (await res.json()) as OfficialRelease;
    const version = typeof data?.version === "string" ? data.version.trim().replace(/^v/i, "") : "";
    if (!version) return null;
    return { version, publishedAt: data.published };
  } catch {
    return null;
  }
}

export async function loadReleaseInfo(
  snapshot: { latest?: string; stable?: string } | null,
  fallback: { magpieVersion?: string; magpieStableVersion?: string }
): Promise<ReleaseInfo | null> {
  const fallbackStable = snapshot?.stable ?? fallback.magpieStableVersion ?? null;

  const cached = readCache();
  if (cached) {
    return {
      latest: cached.latest,
      stable: cached.stable ?? fallbackStable,
      latestAt: cached.latestAt,
      source: "official"
    };
  }

  const [latest, stable] = await Promise.all([fetchOfficial(LATEST_API), fetchOfficial(STABLE_API)]);
  if (latest) {
    const stableVersion = stable?.version ?? fallbackStable;
    writeCache(latest.version, stableVersion, latest.publishedAt);
    return {
      latest: latest.version,
      stable: stableVersion,
      latestAt: latest.publishedAt,
      source: "official"
    };
  }

  if (snapshot?.latest) return { latest: snapshot.latest, stable: fallbackStable, source: "snapshot" };
  if (fallback.magpieVersion) {
    return { latest: fallback.magpieVersion, stable: fallback.magpieStableVersion ?? null, source: "config" };
  }
  return null;
}

export const assetUrl = releaseAssetUrl as (
  channel: "latest" | "stable",
  version: string,
  file: string
) => string;
