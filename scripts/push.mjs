#!/usr/bin/env node
import { execFileSync } from "node:child_process";

const repoArgument = process.argv[2] || "baijiu666/magpie-hub";
const parts = repoArgument.split("/");
if (parts.length !== 2 || parts.some((part) => !part)) {
  console.error(`仓库参数格式应为 owner/repo：${repoArgument}`);
  process.exit(1);
}
const [owner, name] = parts;
const API = "https://api.github.com";
const CONCURRENCY = 6;
const TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 4;

const run = (args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const token = execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function retryable(status) {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

async function api(path, init = {}) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let response;
    try {
      response = await fetch(`${API}${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/vnd.github+json",
          "content-type": "application/json",
          "user-agent": "magpie-hub-push",
          ...(init.headers ?? {})
        },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch (error) {
      if (attempt === MAX_ATTEMPTS) throw error;
      await sleep(500 * 1.6 ** (attempt - 1));
      continue;
    }
    const body = await response.text().catch(() => "");
    if (response.ok) {
      if (!body) return null;
      try {
        return JSON.parse(body);
      } catch {
        throw new Error(`接口返回非 JSON：${path}`);
      }
    }
    const error = new ApiError(
      response.status,
      `${response.status} ${response.statusText} — ${path}: ${body.slice(0, 300)}`
    );
    if (!retryable(response.status) || attempt === MAX_ATTEMPTS) throw error;
    await sleep(500 * 1.6 ** (attempt - 1));
  }
  throw new Error(`请求失败：${path}`);
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function runWorker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, runWorker)
  );
  return results;
}

const repoInfo = await api(`/repos/${owner}/${name}`);
const branch =
  typeof repoInfo?.default_branch === "string" && repoInfo.default_branch
    ? repoInfo.default_branch
    : "main";

async function remoteHead() {
  try {
    const ref = await api(`/repos/${owner}/${name}/git/ref/heads/${branch}`);
    return ref?.object?.sha ?? null;
  } catch (error) {
    if (error.status === 404 || error.status === 409) return null;
    throw error;
  }
}

const localTree = run(["rev-parse", "HEAD^{tree}"]);
let head = await remoteHead();
if (!head) {
  await api(`/repos/${owner}/${name}/contents/README.md`, {
    method: "PUT",
    body: JSON.stringify({
      message: "init",
      content: Buffer.from(`# ${name}\n`).toString("base64"),
      branch
    })
  });
  console.log("空仓库：先写入占位 README");
  head = await remoteHead();
  if (!head) throw new Error("初始化后仍找不到远端分支");
}

if (head) {
  const remoteCommit = await api(`/repos/${owner}/${name}/git/commits/${head}`);
  if (remoteCommit.tree.sha === localTree) {
    console.log("内容与远端一致，不用推送");
    process.exit(0);
  }
}

const rawCommit = execFileSync("git", ["cat-file", "commit", "HEAD"], {
  encoding: "utf8"
});
const separator = rawCommit.indexOf("\n\n");
const message = separator >= 0 ? rawCommit.slice(separator + 2) : rawCommit;
const authorName = run(["log", "-1", "--format=%an"]);
const authorEmail = run(["log", "-1", "--format=%ae"]);
const authorDate = run(["log", "-1", "--format=%aI"]);
const committerName = run(["log", "-1", "--format=%cn"]);
const committerEmail = run(["log", "-1", "--format=%ce"]);
const committerDate = run(["log", "-1", "--format=%cI"]);

const files = execFileSync("git", ["ls-tree", "-r", "-z", "HEAD"], {
  encoding: "utf8"
})
  .split("\0")
  .filter(Boolean)
  .map((entry) => {
    const tab = entry.indexOf("\t");
    const [mode, type, sha] = entry.slice(0, tab).split(" ");
    return { mode, type, sha, path: entry.slice(tab + 1) };
  });

for (const file of files) {
  if (file.type !== "blob") {
    throw new Error(`不支持非 blob 条目：${file.path}`);
  }
}

console.log(`${owner}/${name} · ${branch} · ${files.length} 个文件 · HEAD ${run(["rev-parse", "HEAD"]).slice(0, 7)}`);

const entries = await mapLimit(files, CONCURRENCY, async (file) => {
  const content = execFileSync("git", ["cat-file", "blob", file.sha], {
    maxBuffer: 32 * 1024 * 1024
  }).toString("base64");
  const blob = await api(`/repos/${owner}/${name}/git/blobs`, {
    method: "POST",
    body: JSON.stringify({ content, encoding: "base64" })
  });
  return { path: file.path, mode: file.mode, type: "blob", sha: blob.sha };
});

const tree = await api(`/repos/${owner}/${name}/git/trees`, {
  method: "POST",
  body: JSON.stringify({ tree: entries })
});
console.log(`tree ${tree.sha.slice(0, 7)}`);

head = await remoteHead();
if (head) {
  const remoteCommit = await api(`/repos/${owner}/${name}/git/commits/${head}`);
  if (remoteCommit.tree.sha === tree.sha) {
    console.log("内容与远端一致，不用推送");
    process.exit(0);
  }
}

const commit = await api(`/repos/${owner}/${name}/git/commits`, {
  method: "POST",
  body: JSON.stringify({
    message,
    tree: tree.sha,
    parents: head ? [head] : [],
    author: { name: authorName, email: authorEmail, date: authorDate },
    committer: { name: committerName, email: committerEmail, date: committerDate }
  })
});
console.log(`commit ${commit.sha.slice(0, 7)}`);

if (head) {
  await api(`/repos/${owner}/${name}/git/refs/heads/${branch}`, {
    method: "PATCH",
    body: JSON.stringify({ sha: commit.sha })
  });
  console.log(`更新分支 ${branch}`);
} else {
  await api(`/repos/${owner}/${name}/git/refs`, {
    method: "POST",
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.sha })
  });
  console.log(`新建分支 ${branch}`);
}

console.log(`https://github.com/${owner}/${name}/commit/${commit.sha}`);
