#!/usr/bin/env node
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { installFor, isPaused, isPluginRepo } from "../shared/filters.mjs";
import { pickReleaseChannels } from "../shared/releases.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const UA = "magpie-hub-build (+https://github.com/baijiu666/magpie-hub)";
const GH_TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";;
const OUT_DIR = path.join(ROOT, "public", "data");
const ICON_DIR = path.join(OUT_DIR, ".icons-next");
const ICON_FINAL = path.join(OUT_DIR, "icons");

const config = JSON.parse(await readFile(path.join(ROOT, "config.json"), "utf8"));
const include = new Set((config.include ?? []).map(String));
const exclude = new Set((config.exclude ?? []).map(String));
const sources = (config.sources ?? [{ provider: "github", owner: config.owner }]).map((source) => ({
  provider: source.provider ?? "github",
  owner: source.owner ?? (source.repo ? source.repo.split("/")[0] : null),
  repo: source.repo ?? null
}));

async function get(url, accept = "application/json") {
  const headers = { "user-agent": UA, accept };
  if (GH_TOKEN && url.startsWith("https://api.github.com")) headers.authorization = `Bearer ${GH_TOKEN}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${url}`);
  return res;
}

const json = async (url) => (await get(url)).json();

async function readLocalJson(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

async function text(url) {
  try {
    const res = await get(url, "text/plain");
    return await res.text();
  } catch {
    return null;
  }
}

async function listSource(source) {
  if (source.repo) {
    const [owner, repo] = source.repo.split("/");
    const api =
      source.provider === "gitee"
        ? `https://gitee.com/api/v5/repos/${owner}/${repo}`
        : `https://api.github.com/repos/${owner}/${repo}`;
    return [normalize(await json(api), source.provider, owner)];
  }

  const repos = [];
  for (let page = 1; page <= 10; page++) {
    const api =
      source.provider === "gitee"
        ? `https://gitee.com/api/v5/users/${source.owner}/repos?per_page=100&sort=updated&page=${page}`
        : `https://api.github.com/users/${source.owner}/repos?per_page=100&sort=updated&page=${page}`;
    const batch = await json(api);
    repos.push(...batch);
    if (batch.length < 100) break;
  }
  return repos.map((repo) => normalize(repo, source.provider, source.owner));
}

function normalize(repo, provider, owner) {
  return {
    provider,
    owner,
    name: repo.name,
    branch: repo.default_branch || "main",
    description: repo.description || "",
    stars: repo.stargazers_count ?? 0,
    topics: repo.topics ?? [],
    archived: Boolean(repo.archived),
    updatedAt: repo.pushed_at || repo.updated_at || ""
  };
}

await rm(ICON_DIR, { recursive: true, force: true });
await mkdir(ICON_DIR, { recursive: true });

function dataUriToBuffer(uri) {
  const comma = uri.indexOf(",");
  if (comma < 0) return null;
  const meta = uri.slice(5, comma);
  const payload = uri.slice(comma + 1);
  try {
    return meta.includes("base64")
      ? Buffer.from(payload, "base64")
      : Buffer.from(decodeURIComponent(payload), "utf8");
  } catch {
    return null;
  }
}

async function writeIcon(plugin) {
  const value = plugin.iconSource;
  if (!value || typeof value !== "string") return null;

  let buffer = null;
  if (value.startsWith("data:")) {
    buffer = dataUriToBuffer(value);
  } else {
    const url = /^https?:\/\//.test(value) ? value : `${plugin.rawBase}/${value.replace(/^\.?\//, "")}`;
    try {
      const res = await fetch(url, { headers: { "user-agent": UA } });
      if (res.ok) buffer = Buffer.from(await res.arrayBuffer());
    } catch {
      buffer = null;
    }
  }
  if (!buffer?.length) return null;

  const file = `${plugin.provider}-${plugin.owner}-${plugin.repo}.png`;
  try {
    await sharp(buffer)
      .resize(96, 96, { fit: "inside", withoutEnlargement: true })
      .png({ compressionLevel: 9 })
      .toFile(path.join(ICON_DIR, file));
    return `data/icons/${file}`;
  } catch {
    return null;
  }
}

const pickZh = (summary) =>
  summary && typeof summary === "object" ? summary.zh || summary.en || "" : "";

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
    if (/^(#{1,6}\s|>|\||<|!\[|-{3,}|={3,})/.test(line)) {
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

async function detail(repo) {
  const rawBase =
    repo.provider === "gitee"
      ? `https://gitee.com/${repo.owner}/${repo.name}/raw/${repo.branch}`
      : `https://raw.githubusercontent.com/${repo.owner}/${repo.name}/${repo.branch}`;

  const pkgText = await text(`${rawBase}/package.json`);
  let pkg = null;
  try {
    pkg = pkgText ? JSON.parse(pkgText) : null;
  } catch {
    pkg = null;
  }

  const entryText = repo.provider === "github" ? await text(`${rawBase}/registry-entry.json`) : null;
  let entry = null;
  try {
    entry = entryText ? JSON.parse(entryText) : null;
  } catch {
    entry = null;
  }

  const magpie = pkg?.magpie ?? {};
  const page = magpie.page && typeof magpie.page === "object" ? magpie.page : {};
  const keywords = Array.isArray(pkg?.keywords) ? pkg.keywords : [];

  const description = pkg?.description || repo.description || "";
  const paused = isPaused(
    `${repo.name} ${repo.description} ${description} ${pickZh(entry?.summary)}`,
    repo.archived
  );

  let summary = pickZh(entry?.summary);
  if (!summary) {
    const paragraph = firstParagraph(await text(`${rawBase}/README.md`));
    summary = /[\u4e00-\u9fa5]/.test(paragraph) ? paragraph : description || paragraph;
  }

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
      (typeof magpie.name === "string" && magpie.name) ||
      (typeof page.name === "string" && page.name) ||
      (typeof entry?.name === "string" && entry.name) ||
      repo.name,
    description,
    summary,
    version: pkg?.version || null,
    npmName: typeof pkg?.name === "string" ? pkg.name : null,
    providers: Array.isArray(entry?.providers)
      ? entry.providers
      : Array.isArray(magpie.providers)
        ? magpie.providers
        : [],
    paused,
    stars: repo.stars,
    topics: repo.topics,
    updatedAt: repo.updatedAt,
    npmVersion: null,
    icon: null,
    iconSource: magpie.icon || page.icon || entry?.icon || null,
    rawBase
  };

  plugin.install = installFor(plugin);
  plugin.icon = await writeIcon(plugin);
  delete plugin.iconSource;
  delete plugin.rawBase;
  return plugin;
}

const all = [];
const summary = [];
const failures = [];

for (const source of sources) {
  let repos = [];
  try {
    repos = await listSource(source);
  } catch (error) {
    console.warn(`! ${source.provider}:${source.repo ?? source.owner} — ${error.message}`);
    failures.push(`${source.provider}:${source.repo ?? source.owner} — ${error.message}`);
    summary.push({ provider: source.provider, owner: source.owner, repoCount: 0, pluginCount: 0 });
    continue;
  }

  const included = (repo) => include.has(`${source.owner}/${repo.name}`);
  const excluded = (repo) => exclude.has(repo.name) || exclude.has(`${source.owner}/${repo.name}`);
  const picked = repos.filter(
    (repo) => !excluded(repo) && (included(repo) || isPluginRepo(repo))
  );
  const details = [];
  for (let i = 0; i < picked.length; i += 6) {
    const slice = picked.slice(i, i + 6);
    const done = await Promise.all(
      slice.map(async (repo) => {
        try {
          return await detail(repo);
        } catch (error) {
          console.warn(`! ${repo.provider}:${repo.owner}/${repo.name} — ${error.message}`);
          return null;
        }
      })
    );
    details.push(...done.filter(Boolean));
    process.stdout.write(`\r  ${source.owner}: ${Math.min(i + 6, picked.length)}/${picked.length}`);
  }
  process.stdout.write("\n");

  all.push(...details);
  summary.push({
    provider: source.provider,
    owner: source.owner,
    repoCount: repos.length,
    pluginCount: details.length
  });
}

const authorDir = path.join(OUT_DIR, "authors");
await mkdir(authorDir, { recursive: true });
const authors = [];
const profileCache = new Map();

async function profileOf(provider, owner) {
  const key = `${provider}:${owner}`;
  if (!profileCache.has(key)) {
    const api =
      provider === "gitee"
        ? `https://gitee.com/api/v5/users/${owner}`
        : `https://api.github.com/users/${owner}`;
    profileCache.set(key, json(api).catch(() => null));
  }
  return profileCache.get(key);
}

for (const source of sources.filter((item) => item.owner)) {
  let avatar = null;
  try {
    const profile = await profileOf(source.provider, source.owner);
    if (profile?.avatar_url) {
      const res = await fetch(profile.avatar_url, { headers: { "user-agent": UA } });
      if (res.ok) {
        const file = `${source.provider}-${source.owner}.png`;
        await sharp(Buffer.from(await res.arrayBuffer()))
          .resize(64, 64, { fit: "cover" })
          .png({ compressionLevel: 9 })
          .toFile(path.join(authorDir, file));
        avatar = `data/authors/${file}`;
      }
    }
  } catch (error) {
    console.warn(`! avatar ${source.provider}:${source.owner} — ${error.message}`);
  }
  authors.push({ provider: source.provider, owner: source.owner, avatar });
}

let magpieAuthor = { owner: "yetone", avatar: null };
try {
  const profile = await json("https://api.github.com/users/yetone");
  if (profile?.avatar_url) {
    const res = await fetch(profile.avatar_url, { headers: { "user-agent": UA } });
    if (res.ok) {
      const file = "yetone.png";
      await mkdir(authorDir, { recursive: true });
      await sharp(Buffer.from(await res.arrayBuffer()))
        .resize(64, 64, { fit: "cover" })
        .png({ compressionLevel: 9 })
        .toFile(path.join(authorDir, file));
      magpieAuthor = { owner: "yetone", avatar: `data/authors/${file}` };
    }
  }
} catch (error) {
  console.warn(`! magpie author avatar — ${error.message}`);
}

async function npmLatest(name) {
  try {
    const res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`, {
      headers: { accept: "application/json" }
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.version ?? null;
  } catch {
    return null;
  }
}

await Promise.all(all.map(async (plugin) => {
  plugin.npmVersion = plugin.npmName ? await npmLatest(plugin.npmName) : null;
}));

const primaryGithub = sources.find((source) => source.provider === "github" && source.owner)?.owner;
if (primaryGithub) {
  try {
    const user = await profileOf("github", primaryGithub);
    const res = await fetch(`${user.avatar_url}&s=128`, { headers: { "user-agent": UA } });
    if (res.ok) {
      await sharp(Buffer.from(await res.arrayBuffer()))
        .resize(96, 96, { fit: "cover" })
        .png({ compressionLevel: 9 })
        .toFile(path.join(ROOT, "public", "owner.png"));
      console.log(`logo: ${primaryGithub} 的头像 → public/owner.png`);
    }
  } catch (error) {
    console.warn(`! logo: ${error.message}`);
  }
}

all.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

if (failures.length) {
  console.error(`有 ${failures.length} 个来源抓取失败：\n  ${failures.join("\n  ")}`);
  if (process.env.MAGPIE_ALLOW_PARTIAL !== "1") {
    console.error("拒绝写入快照（确需写成残缺数据请设 MAGPIE_ALLOW_PARTIAL=1）");
    process.exit(1);
  }
}

const previous = await readLocalJson(path.join(OUT_DIR, "plugins.json"));
const previousCount = Array.isArray(previous?.plugins) ? previous.plugins.length : 0;
if (previousCount && all.length < previousCount * 0.7 && process.env.MAGPIE_FORCE !== "1") {
  console.error(
    `插件数从 ${previousCount} 掉到 ${all.length}，可能是接口异常；确认无误请设 MAGPIE_FORCE=1 重跑`
  );
  process.exit(1);
}

await rm(ICON_FINAL, { recursive: true, force: true });
await rename(ICON_DIR, ICON_FINAL);

const snapshot = {
  authors,
  magpie: magpieAuthor,
  plugins: all
};

await mkdir(OUT_DIR, { recursive: true });
await writeFile(path.join(OUT_DIR, "plugins.json"), `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");



async function magpieReleases() {
  try {
    const res = await fetch("https://api.github.com/repos/yetone/magpie-releases/releases?per_page=100", {
      headers: { accept: "application/vnd.github+json", ...(GH_TOKEN ? { authorization: `Bearer ${GH_TOKEN}` } : {}) },
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) return null;
    const list = await res.json();
    const { latest, stable } = pickReleaseChannels(list);
    if (!latest) return null;
    return { latest, stable };
  } catch {
    return null;
  }
}

const releases = await magpieReleases();
if (!releases) console.warn("! 没读到 magpie 发行列表，前端会用 config.json 里的兜底值");
const versions = {
  ...(releases ? { latest: releases.latest.version, stable: releases.stable?.version ?? null } : {}),
  fetchedAt: new Date().toISOString()
};
await writeFile(
  path.join(OUT_DIR, "versions.json"),
  `${JSON.stringify(
    "latest" in versions
      ? versions
      : {
          ...(typeof config.magpieVersion === "string" && config.magpieVersion
            ? { latest: config.magpieVersion }
            : {}),
          ...(typeof config.magpieStableVersion === "string" && config.magpieStableVersion
            ? { stable: config.magpieStableVersion }
            : {}),
          fetchedAt: versions.fetchedAt
        },
    null,
    2
  )}\n`,
  "utf8"
);

console.log(
  `${summary.map((item) => `${item.provider}:${item.owner} ${item.pluginCount}/${item.repoCount}`).join(" · ")}` +
    ` → ${all.length} 个插件 · magpie ${releases?.latest.version ?? "(未知)"}` +
    `${releases?.stable ? ` / 稳定 ${releases.stable.version}` : ""}`
);
