const STABLE_RELEASE_AGE_MS = 24 * 60 * 60 * 1000;
const NUMERIC_VERSION_RE = /^\d+(?:\.\d+)*$/;

const stripTagPrefix = (tag) => String(tag ?? "").trim().replace(/^v/i, "");

const numericParts = (version) =>
  version
    .split(/[.+-]/)
    .map((part) => Number.parseInt(part, 10))
    .filter((part) => Number.isFinite(part));

function compareVersions(left, right) {
  const leftParts = numericParts(left);
  const rightParts = numericParts(right);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return left < right ? -1 : left > right ? 1 : 0;
}

const newest = (releases) =>
  releases.reduce((best, release) => (best && compareVersions(best.version, release.version) >= 0 ? best : release), null);

export function pickReleaseChannels(releases, now = Date.now()) {
  const usable = (Array.isArray(releases) ? releases : [])
    .filter((release) => release?.tag_name && !release.draft && !release.prerelease)
    .map((release) => ({ version: stripTagPrefix(release.tag_name), publishedAt: release.published_at ?? "" }))
    .filter((release) => NUMERIC_VERSION_RE.test(release.version));

  const latest = newest(usable);
  const stable = newest(
    usable.filter((release) => {
      const publishedAt = Date.parse(release.publishedAt);
      return Number.isFinite(publishedAt) && now - publishedAt >= STABLE_RELEASE_AGE_MS;
    })
  );

  return { latest, stable };
}

export function releaseAssetUrl(channel, version, file) {
  return channel === "latest"
    ? `https://github.com/yetone/magpie-releases/releases/latest/download/${file}`
    : `https://github.com/yetone/magpie-releases/releases/download/v${version}/${file}`;
}
