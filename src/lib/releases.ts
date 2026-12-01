import { pickReleaseChannels, releaseAssetUrl } from "../../shared/releases.mjs";

const RELEASES_API = "https://api.github.com/repos/yetone/magpie-releases/releases?per_page=30";
const CACHE_KEY = "magpiehub:release-latest";
const TTL_MS = 10 * 60_000;

export interface ReleaseInfo {
  latest: string;
  stable: string | null;
  latestAt?: string;
  source: "github" | "snapshot" | "config";
}

interface RawRelease {
  tag_name?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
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

async function fetchChannels(): Promise<{ latest: ReleaseChannel; stable: ReleaseChannel | null } | null> {
  try {
    const res = await fetch(RELEASES_API, {
      headers: { accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const data = (await res.json()) as RawRelease[];
    if (!Array.isArray(data)) return null;
    const picked = pickReleaseChannels(data) as {
      latest: ReleaseChannel | null;
      stable: ReleaseChannel | null;
    };
    if (!picked?.latest?.version) return null;
    return { latest: picked.latest, stable: picked.stable };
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
      source: "github"
    };
  }

  const live = await fetchChannels();
  if (live) {
    const stable = live.stable?.version ?? fallbackStable;
    writeCache(live.latest.version, stable, live.latest.publishedAt);
    return {
      latest: live.latest.version,
      stable,
      latestAt: live.latest.publishedAt,
      source: "github"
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
