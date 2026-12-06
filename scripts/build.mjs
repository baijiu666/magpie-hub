#!/usr/bin/env node
import { access, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  createRuleSet,
  dedupeForks,
  installFor,
  isListedRepo,
  isPaused,
  matchesRule
} from "../shared/filters.mjs";
import { pickReleaseChannels } from "../shared/releases.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "data");
const ICON_DIR = path.join(OUT_DIR, "icons");
const ICON_STAGE = path.join(OUT_DIR, ".icons-next");
const AUTHOR_DIR = path.join(OUT_DIR, "authors");
const UA = "magpie-hub-build (+https://github.com/baijiu666/magpie-hub)";
const GH_TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 4;
const CONCURRENCY = 6;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const config = JSON.parse(await readFile(path.join(ROOT, "config.json"), "utf8"));
const previous = await readLocalJson(path.join(OUT_DIR, "plugins.json"));
const includeRules = createRuleSet(config.include);
const excludeRules = createRuleSet(config.exclude);

function parseSource(source) {
  const provider = source.provider ?? "github";
  if (provider !== "github" && provider !== "gitee") {
    throw new Error(`未知来源类型：${provider}`);
  }
  if (!source.owner) throw new Error("来源缺少 owner");
  return { provider, owner: String(source.owner) };
}

const seenSources = new Set();
const sources = [];
for (const source of (config.sources ?? []).map(parseSource)) {
  const key = `${source.provider}:${source.owner.toLowerCase()}`;
  if (seenSources.has(key)) continue;
  seenSources.add(key);
  sources.push(source);
}
if (!sources.length) throw new Error("config.json 没有可用的 sources");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class HttpError extends Error {
  constructor(response, url, body) {
    super(`${response.status} ${response.statusText} — ${url}${body ? `: ${body}` : ""}`);
    this.name = "HttpError";
    this.status = response.status;
  }
}

function retryable(response) {
  if (response.status === 429) return true;
  if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0") return false;
  return response.status === 408 || response.status === 425 || response.status >= 500;
}

function retryDelay(response, attempt) {
  const retryAfter = response?.headers?.get("retry-after");
  if (retryAfter) {
    const seconds = Number.parseInt(retryAfter, 10);
    if (Number.isFinite(seconds)) return Math.min(seconds * 1000, 10_000);
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) return Math.min(Math.max(date - Date.now(), 0), 10_000);
  }
  return 500 * 1.6 ** (attempt - 1);
}

async function request(url, { accept = "application/json", optional = false, headers = {} } = {}) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let response;
    try {
      response = await fetch(url, {
        headers: {
          "user-agent": UA,
          accept,
          ...(GH_TOKEN && url.startsWith("https://api.github.com")
            ? { authorization: `Bearer ${GH_TOKEN}` }
            : {}),
          ...headers
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    } catch (error) {
      if (attempt === MAX_ATTEMPTS) throw new Error(`请求失败 ${url}: ${error.message}`);
      await sleep(retryDelay(null, attempt));
      continue;
    }
    if (response.ok) return response;
    if (optional && response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    const body = (await response.text().catch(() => "")).trim().slice(0, 200);
    const error = new HttpError(response, url, body);
    if (!retryable(response) || attempt === MAX_ATTEMPTS) throw error;
    await sleep(retryDelay(response, attempt));
  }
  throw new Error(`请求失败 ${url}`);
}

async function getJson(url, options) {
  const response = await request(url, options);
  return response ? response.json() : null;
}

async function getText(url, options) {
  const response = await request(url, { accept: "text/plain", ...options });
  return response ? response.text() : null;
}

function parseJson(value) {
  if (!value) return null;
  try {
    return JSON.parse(value.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

async function readLocalJson(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

async function writeJsonAtomic(file, value) {
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporary, file);
}

async function abort(message) {
  console.error(message);
  await rm(ICON_STAGE, { recursive: true, force: true });
  process.exit(1);
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  }
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, run));
  return results;
}

const apiBase = (provider) =>
  provider === "gitee" ? "https://gitee.com/api/v5" : "https://api.github.com";

function normalize(repo, provider, fallbackOwner) {
  const owner = typeof repo?.owner?.login === "string" ? repo.owner.login : fallbackOwner;
  const name = stringOrEmpty(repo?.name);
  if (!name) throw new Error("仓库缺少 name");
  const forkOf = repo?.parent?.full_name ?? repo?.source?.full_name;
  return {
    provider,
    owner,
    name,
    branch: stringOrEmpty(repo.default_branch) || "main",
    description: stringOrEmpty(repo.description),
    stars: Number.isFinite(repo.stargazers_count) ? repo.stargazers_count : 0,
    topics: Array.isArray(repo.topics)
      ? repo.topics.filter((topic) => typeof topic === "string")
      : [],
    archived: Boolean(repo.archived),
    ...(typeof repo?.fork === "boolean" ? { fork: repo.fork } : {}),
    ...(typeof forkOf === "string" && forkOf ? { forkOf } : {}),
    private: Boolean(repo.private) || repo.visibility === "internal",
    updatedAt: stringOrEmpty(repo.pushed_at) || stringOrEmpty(repo.updated_at)
  };
}

async function listSource(source) {
  const repos = [];
  for (let page = 1; page <= 10; page += 1) {
    const batch = await getJson(
      `${apiBase(source.provider)}/users/${encodeURIComponent(source.owner)}/repos?per_page=100&sort=updated&page=${page}`
    );
    if (!Array.isArray(batch)) {
      throw new Error(`仓库列表接口返回异常：${source.provider}:${source.owner}`);
    }
    repos.push(...batch);
    if (batch.length < 100) break;
    if (page === 10) console.warn(`! ${source.provider}:${source.owner} 超过 1000 个仓库，只取前 10 页`);
  }
  return repos
    .map((repo) => normalize(repo, source.provider, source.owner))
    .filter((repo) => !repo.private);
}

const repoKey = (repo) =>
  `${repo.provider}:${repo.owner.toLowerCase()}/${(repo.name ?? repo.repo).toLowerCase()}`;
const sourceKey = (source) => `${source.provider}:${source.owner.toLowerCase()}`;

const failures = [];
const listedSources = await mapLimit(sources, 3, async (source) => {
  try {
    return { source, repos: await listSource(source) };
  } catch (error) {
    console.warn(`! ${source.provider}:${source.owner} — ${error.message}`);
    return { source, repos: [], error: error.message };
  }
});
for (const item of listedSources) {
  if (item.error) failures.push(`${item.source.provider}:${item.source.owner} — ${item.error}`);
}
const sourceResults = listedSources.map(({ source, repos }) => ({ source, repos }));

const sourceByRepo = new Map();
const candidateRepos = [];
const seenRepos = new Set();
for (const { source, repos } of sourceResults) {
  for (const repo of repos) {
    const key = repoKey(repo);
    if (seenRepos.has(key)) continue;
    seenRepos.add(key);
    if (matchesRule(excludeRules, repo.owner, repo.name)) continue;
    if (!isListedRepo(repo, includeRules)) continue;
    sourceByRepo.set(key, source);
    candidateRepos.push(repo);
  }
}

const forkDedupe = dedupeForks(candidateRepos);
for (const repo of forkDedupe.dropped) {
  const original = forkDedupe.kept.find(
    (item) => item.fork !== true && item.name.toLowerCase() === repo.name.toLowerCase()
  );
  console.log(`- 跳过 fork 重复：${repo.owner}/${repo.name}（保留 ${original.owner}/${original.name}）`);
}
const picked = forkDedupe.kept;

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function stringOrNull(value) {
  return typeof value === "string" && value ? value : null;
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const pickZh = (summary) =>
  isRecord(summary) ? stringOrEmpty(summary.zh) || stringOrEmpty(summary.en) : "";

const iconAttempted = new Set();

function firstParagraph(markdown) {
  if (!markdown) return "";
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let inFence = false;
  const paragraph = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (!line) {
      if (paragraph.length) break;
      continue;
    }
    if (/^(#{1,6}\s|>|\||<|!\[|\[!\[|-{3,}|={3,})/.test(line)) {
      if (paragraph.length) break;
      continue;
    }
    paragraph.push(line);
  }
  return paragraph
    .join(" ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .trim();
}

function dataUriToBuffer(uri) {
  const comma = uri.indexOf(",");
  if (comma < 0) return null;
  const meta = uri.slice(5, comma);
  const payload = uri.slice(comma + 1);
  try {
    const buffer = meta.includes("base64")
      ? Buffer.from(payload, "base64")
      : Buffer.from(decodeURIComponent(payload), "utf8");
    return buffer.length ? buffer : null;
  } catch {
    return null;
  }
}

async function loadIconBuffer(value, rawBase) {
  try {
    let buffer;
    if (value.startsWith("data:")) {
      buffer = dataUriToBuffer(value);
    } else {
      const url = /^https?:\/\//i.test(value) ? value : `${rawBase}/${value.replace(/^\.?\//, "")}`;
      const response = await request(url, { optional: true, accept: "image/*" });
      if (!response) return null;
      const length = Number(response.headers.get("content-length"));
      if (Number.isFinite(length) && length > MAX_IMAGE_BYTES) {
        await response.body?.cancel();
        return null;
      }
      buffer = Buffer.from(await response.arrayBuffer());
    }
    return buffer && buffer.length <= MAX_IMAGE_BYTES ? buffer : null;
  } catch {
    return null;
  }
}

async function writeIcon(plugin, candidates, rawBase) {
  const file = `${plugin.provider}-${plugin.owner}-${plugin.repo}.png`;
  for (const candidate of candidates) {
    const buffer = await loadIconBuffer(candidate, rawBase);
    if (!buffer) continue;
    try {
      await sharp(buffer)
        .resize(96, 96, { fit: "inside", withoutEnlargement: true })
        .png({ compressionLevel: 9 })
        .toFile(path.join(ICON_STAGE, file));
      return `data/icons/${file}`;
    } catch {
      await rm(path.join(ICON_STAGE, file), { force: true });
    }
  }
  return null;
}

async function detail(repo) {
  const rawBase =
    repo.provider === "gitee"
      ? `https://gitee.com/${repo.owner}/${repo.name}/raw/${repo.branch}`
      : `https://raw.githubusercontent.com/${repo.owner}/${repo.name}/${repo.branch}`;

  const [pkgText, entryText] = await Promise.all([
    getText(`${rawBase}/package.json`, { optional: true }),
    getText(`${rawBase}/registry-entry.json`, { optional: true })
  ]);
  const pkg = parseJson(pkgText);
  const entry = parseJson(entryText);
  const magpie = isRecord(pkg?.magpie) ? pkg.magpie : {};
  const page = isRecord(magpie.page) ? magpie.page : {};
  const description = stringOrEmpty(pkg?.description) || repo.description;

  let summary = pickZh(entry?.summary);
  if (!summary) {
    const paragraph = firstParagraph(await getText(`${rawBase}/README.md`, { optional: true }));
    summary = /[\u4e00-\u9fa5]/.test(paragraph) ? paragraph : description || paragraph;
  }

  const providers = Array.isArray(entry?.providers)
    ? entry.providers
    : Array.isArray(magpie.providers)
      ? magpie.providers
      : isRecord(magpie.providers)
        ? Object.keys(magpie.providers)
        : [];
  const iconCandidates = [...new Set([magpie.icon, page.icon, entry?.icon])]
    .filter((value) => typeof value === "string" && value.trim())
    .map((value) => value.trim());
  if (iconCandidates.length) iconAttempted.add(repoKey(repo));

  const plugin = {
    provider: repo.provider,
    owner: repo.owner,
    repo: repo.name,
    host: repo.provider === "gitee" ? "gitee.com" : "github.com",
    repoUrl:
      repo.provider === "gitee"
        ? `https://gitee.com/${repo.owner}/${repo.name}`
        : `https://github.com/${repo.owner}/${repo.name}`,
    displayName:
      stringOrEmpty(magpie.name) ||
      stringOrEmpty(page.name) ||
      stringOrEmpty(entry?.name) ||
      repo.name,
    description,
    summary,
    version: stringOrNull(pkg?.version),
    npmName: stringOrNull(pkg?.name),
    providers: [...new Set(providers.filter((item) => typeof item === "string" && item))],
    paused: isPaused(
      [repo.name, repo.description, description, summary].join(" "),
      repo.archived
    ),
    ...(typeof repo.fork === "boolean" ? { fork: repo.fork } : {}),
    ...(repo.forkOf ? { forkOf: repo.forkOf } : {}),
    stars: repo.stars,
    topics: repo.topics,
    updatedAt: repo.updatedAt,
    npmVersion: null,
    icon: null,
    install: installFor({ provider: repo.provider, owner: repo.owner, repo: repo.name })
  };
  plugin.icon = await writeIcon(plugin, iconCandidates, rawBase);
  return plugin;
}

await rm(ICON_STAGE, { recursive: true, force: true });
await mkdir(ICON_STAGE, { recursive: true });

const details = await mapLimit(picked, CONCURRENCY, async (repo) => {
  try {
    return await detail(repo);
  } catch (error) {
    console.warn(`! ${repo.provider}:${repo.owner}/${repo.name} — ${error.message}`);
    failures.push(`${repo.provider}:${repo.owner}/${repo.name} — ${error.message}`);
    return null;
  }
});
const all = details.filter(Boolean);

if (!all.length) {
  await abort("没有采集到任何插件，拒绝写入快照");
}

if (failures.length) {
  console.error(`有 ${failures.length} 个来源或插件抓取失败：\n  ${failures.join("\n  ")}`);
  if (process.env.MAGPIE_ALLOW_PARTIAL !== "1") {
    await abort("拒绝写入快照（确需写成残缺数据请设 MAGPIE_ALLOW_PARTIAL=1）");
  }
}

const previousCount = Array.isArray(previous?.plugins) ? previous.plugins.length : 0;
if (previousCount && all.length < previousCount * 0.7 && process.env.MAGPIE_FORCE !== "1") {
  await abort(
    `插件数从 ${previousCount} 掉到 ${all.length}，可能是接口异常；确认无误请设 MAGPIE_FORCE=1 重跑`
  );
}

const previousPlugins = new Map(
  (Array.isArray(previous?.plugins) ? previous.plugins : []).map((plugin) => [
    repoKey(plugin),
    plugin
  ])
);
const previousAuthors = new Map(
  (Array.isArray(previous?.authors) ? previous.authors : []).map((author) => [
    `${author.provider}:${author.owner.toLowerCase()}`,
    author
  ])
);

async function reuseIcon(plugin) {
  if (!iconAttempted.has(repoKey(plugin))) return null;
  const previousPlugin = previousPlugins.get(repoKey(plugin));
  if (!previousPlugin?.icon) return null;
  const file = path.basename(previousPlugin.icon);
  try {
    await access(path.join(ICON_DIR, file));
    return `data/icons/${file}`;
  } catch {
    return null;
  }
}

async function reuseAvatar(previousAuthor) {
  if (!previousAuthor?.avatar) return null;
  const file = path.basename(previousAuthor.avatar);
  try {
    await access(path.join(AUTHOR_DIR, file));
    return `data/authors/${file}`;
  } catch {
    return null;
  }
}

for (const plugin of all) {
  if (!plugin.icon) plugin.icon = await reuseIcon(plugin);
}

const profileCache = new Map();

async function profileOf(provider, owner) {
  const key = `${provider}:${owner.toLowerCase()}`;
  if (!profileCache.has(key)) {
    const api =
      provider === "gitee"
        ? `https://gitee.com/api/v5/users/${encodeURIComponent(owner)}`
        : `https://api.github.com/users/${encodeURIComponent(owner)}`;
    profileCache.set(key, getJson(api, { optional: true }).catch(() => null));
  }
  return profileCache.get(key);
}

async function writeAvatar(provider, owner, size, file) {
  const profile = await profileOf(provider, owner);
  if (!profile?.avatar_url) return false;
  const response = await request(profile.avatar_url, { optional: true, accept: "image/*" });
  if (!response) return false;
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_IMAGE_BYTES) {
    await response.body?.cancel();
    return false;
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return false;
  const temporary = `${file}.${process.pid}.tmp`;
  await sharp(buffer)
    .resize(size, size, { fit: "cover" })
    .png({ compressionLevel: 9 })
    .toFile(temporary);
  await rename(temporary, file);
  return true;
}

await mkdir(AUTHOR_DIR, { recursive: true });
const authors = [];
for (const source of sources) {
  const file = `${source.provider}-${source.owner}.png`;
  let avatar = null;
  try {
    if (await writeAvatar(source.provider, source.owner, 64, path.join(AUTHOR_DIR, file))) {
      avatar = `data/authors/${file}`;
    }
  } catch (error) {
    console.warn(`! avatar ${source.provider}:${source.owner} — ${error.message}`);
  }
  if (!avatar) {
    avatar = await reuseAvatar(
      previousAuthors.get(`${source.provider}:${source.owner.toLowerCase()}`)
    );
  }
  authors.push({ provider: source.provider, owner: source.owner, avatar });
}

let magpieAuthor = { owner: "yetone", avatar: null };
try {
  if (await writeAvatar("github", "yetone", 64, path.join(AUTHOR_DIR, "yetone.png"))) {
    magpieAuthor = { owner: "yetone", avatar: "data/authors/yetone.png" };
  }
} catch (error) {
  console.warn(`! magpie author avatar — ${error.message}`);
}
if (!magpieAuthor.avatar) {
  const previousAvatar = await reuseAvatar(previous?.magpie);
  if (previousAvatar) magpieAuthor = { owner: "yetone", avatar: previousAvatar };
}

const primaryGithub = sources.find(
  (source) => source.provider === "github" && source.owner
)?.owner;
if (primaryGithub) {
  try {
    const profile = await profileOf("github", primaryGithub);
    if (profile?.avatar_url) {
      const response = await request(`${profile.avatar_url}&s=128`, {
        optional: true,
        accept: "image/*"
      });
      if (response) {
        const buffer = Buffer.from(await response.arrayBuffer());
        const target = path.join(ROOT, "public", "owner.png");
        const temporary = `${target}.${process.pid}.tmp`;
        await sharp(buffer)
          .resize(96, 96, { fit: "cover" })
          .png({ compressionLevel: 9 })
          .toFile(temporary);
        await rename(temporary, target);
        console.log(`logo: ${primaryGithub} 的头像 → public/owner.png`);
      }
    }
  } catch (error) {
    console.warn(`! logo: ${error.message}`);
  }
}

async function npmLatest(name) {
  try {
    const data = await getJson(
      `https://registry.npmjs.org/${encodeURIComponent(name)}/latest`,
      { optional: true }
    );
    return stringOrNull(data?.version);
  } catch {
    return null;
  }
}

const npmNames = [...new Set(all.map((plugin) => plugin.npmName).filter(Boolean))];
const npmVersions = new Map();
await mapLimit(npmNames, CONCURRENCY, async (name) => {
  npmVersions.set(name, await npmLatest(name));
});
for (const plugin of all) {
  plugin.npmVersion = plugin.npmName ? npmVersions.get(plugin.npmName) ?? null : null;
}

all.sort((left, right) => {
  const leftTime = Date.parse(left.updatedAt);
  const rightTime = Date.parse(right.updatedAt);
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
    return rightTime - leftTime;
  }
  const leftKey = `${left.provider}:${left.owner}/${left.repo}`.toLowerCase();
  const rightKey = `${right.provider}:${right.owner}/${right.repo}`.toLowerCase();
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
});

async function magpieReleases() {
  try {
    const list = await getJson(
      "https://api.github.com/repos/yetone/magpie-releases/releases?per_page=100"
    );
    if (!Array.isArray(list)) return null;
    const { latest, stable } = pickReleaseChannels(list);
    if (!latest) return null;
    return { latest, stable };
  } catch {
    return null;
  }
}

const previousVersions = await readLocalJson(path.join(OUT_DIR, "versions.json"));
const releases = await magpieReleases();
let versions = null;
if (releases?.latest) {
  versions = {
    latest: releases.latest.version,
    stable: releases.stable?.version ?? null
  };
} else if (previousVersions?.latest) {
  versions = {
    latest: previousVersions.latest,
    stable: previousVersions.stable ?? null
  };
}
if (!releases) {
  console.warn(
    versions
      ? "! 没读到 magpie 发行列表，versions.json 沿用上次结果"
      : "! 没读到 magpie 发行列表，且没有旧 versions.json，跳过版本文件"
  );
}

await mkdir(OUT_DIR, { recursive: true });
await mkdir(ICON_DIR, { recursive: true });
const stagedIcons = await readdir(ICON_STAGE);
await Promise.all(
  stagedIcons.map((file) =>
    copyFile(path.join(ICON_STAGE, file), path.join(ICON_DIR, file))
  )
);

const snapshot = {
  authors,
  magpie: magpieAuthor,
  plugins: all
};
await writeJsonAtomic(path.join(OUT_DIR, "plugins.json"), snapshot);
if (versions) await writeJsonAtomic(path.join(OUT_DIR, "versions.json"), versions);

const usedIcons = new Set(
  all
    .map((plugin) => plugin.icon)
    .filter(Boolean)
    .map((icon) => path.basename(icon))
);
for (const file of await readdir(ICON_DIR)) {
  if (!usedIcons.has(file)) await rm(path.join(ICON_DIR, file), { force: true });
}
await rm(ICON_STAGE, { recursive: true, force: true });

const usedAuthors = new Set(
  [...authors.map((author) => author.avatar), magpieAuthor.avatar]
    .filter(Boolean)
    .map((avatar) => path.basename(avatar))
);
for (const file of await readdir(AUTHOR_DIR)) {
  if (!usedAuthors.has(file)) await rm(path.join(AUTHOR_DIR, file), { force: true });
}

const summaryBySource = new Map(
  sourceResults.map(({ source, repos }) => [
    sourceKey(source),
    {
      provider: source.provider,
      owner: source.owner,
      repoCount: repos.length,
      pluginCount: 0
    }
  ])
);
for (const plugin of all) {
  const source = sourceByRepo.get(repoKey(plugin));
  const item = source ? summaryBySource.get(sourceKey(source)) : null;
  if (item) item.pluginCount += 1;
}
const summary = [...summaryBySource.values()];

console.log(
  `${summary.map((item) => `${item.provider}:${item.owner} ${item.pluginCount}/${item.repoCount}`).join(" · ")}` +
    ` → ${all.length} 个插件 · magpie ${releases?.latest.version ?? "(未知)"}` +
    `${releases?.stable ? ` / 稳定 ${releases.stable.version}` : ""}`
);
