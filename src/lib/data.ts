import { installFor, isListedRepo, isPaused } from "../../shared/filters.mjs";

const matchesListedRepo = isListedRepo as (
  repo: { owner: string; name: string; description?: string | null; topics?: string[] },
  includeRules: Set<string>
) => boolean;

export type Provider = "github" | "gitee";

export interface Plugin {
  provider: Provider;
  owner: string;
  repo: string;
  host: string;
  repoUrl: string;
  displayName: string;
  description: string;
  summary: string;
  version: string | null;
  npmName?: string | null;
  providers: string[];
  icon?: string | null;
  npmVersion?: string | null;
  topics: string[];
  stars: number;
  paused: boolean;
  fork?: boolean;
  forkOf?: string;
  updatedAt: string;
  install: string;
}

export interface Author {
  provider: Provider;
  owner: string;
  avatar: string | null;
}

export interface Snapshot {
  authors?: Author[];
  magpie?: { owner: string; avatar: string | null };
  plugins: Plugin[];
}

async function readDataFile<T>(name: string): Promise<T | null> {
  try {
    const res = await fetch(new URL(`data/${name}`, document.baseURI), {
      cache: "no-cache",
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function loadSnapshot(): Promise<Snapshot | null> {
  return readDataFile<Snapshot>("plugins.json");
}

export interface Versions {
  latest?: string;
  stable?: string;
}

export async function loadVersions(): Promise<Versions | null> {
  const data = await readDataFile<Versions>("versions.json");
  return typeof data?.latest === "string" && data.latest ? data : null;
}

export interface LiveRepo {
  name: string;
  description: string | null;
  topics?: string[];
  stargazers_count?: number;
  archived?: boolean;
  fork?: boolean;
  parent?: { full_name?: string };
  source?: { full_name?: string };
  pushed_at?: string;
  updated_at?: string;
}

function forkFields(repo: LiveRepo) {
  const forkOf = repo.parent?.full_name ?? repo.source?.full_name;
  return {
    ...(typeof repo.fork === "boolean" ? { fork: repo.fork } : {}),
    ...(typeof forkOf === "string" && forkOf ? { forkOf } : {})
  };
}

export async function fetchLive(owner: string): Promise<LiveRepo[]> {
  const repos: LiveRepo[] = [];

  for (let page = 1; page <= 10; page++) {
    let res: Response;
    try {
      res = await fetch(
        `https://api.github.com/users/${encodeURIComponent(owner)}/repos?per_page=100&sort=updated&page=${page}`,
        {
          headers: { accept: "application/vnd.github+json" },
          cache: "no-store",
          signal: AbortSignal.timeout(15000)
        }
      );
    } catch {
      throw new Error("连不上 GitHub，检查网络或代理后重试");
    }
    if (!res.ok) {
      const limited = res.status === 403 || res.status === 429;
      throw new Error(limited ? "GitHub 接口限流了，稍后再试" : `GitHub 返回 ${res.status}`);
    }
    let batch: LiveRepo[];
    try {
      batch = (await res.json()) as LiveRepo[];
    } catch {
      throw new Error("GitHub 返回的数据读不出来，稍后再试");
    }
    repos.push(...batch);
    if (batch.length < 100) break;
  }

  return repos;
}

function fromLiveRepo(repo: LiveRepo, owner: string): Plugin {
  const description = repo.description ?? "";
  return {
    provider: "github",
    owner,
    repo: repo.name,
    host: "github.com",
    repoUrl: `https://github.com/${owner}/${repo.name}`,
    displayName: repo.name,
    description,
    summary: description,
    version: null,
    npmName: null,
    providers: [],
    icon: null,
    npmVersion: null,
    topics: repo.topics ?? [],
    stars: repo.stargazers_count ?? 0,
    paused: isPaused(`${repo.name} ${description}`, Boolean(repo.archived)),
    updatedAt: repo.pushed_at ?? repo.updated_at ?? "",
    install: installFor({ provider: "github", owner, repo: repo.name }),
    ...forkFields(repo)
  };
}

function mergeLive(
  repos: LiveRepo[],
  owner: string,
  previous: Plugin[],
  includeRules: Set<string>
): Plugin[] {
  const byRepo = new Map(previous.map((plugin) => [plugin.repo, plugin]));
  return repos
    .filter((repo) =>
      matchesListedRepo(
        { owner, name: repo.name, description: repo.description ?? "", topics: repo.topics ?? [] },
        includeRules
      )
    )
    .map((repo) => {
      const prev = byRepo.get(repo.name);
      if (!prev) return fromLiveRepo(repo, owner);
      return {
        ...prev,
        updatedAt: repo.pushed_at ?? prev.updatedAt,
        stars: repo.stargazers_count ?? prev.stars,
        paused: isPaused(`${repo.name} ${repo.description ?? ""}`, Boolean(repo.archived)),
        topics: repo.topics?.length ? repo.topics : prev.topics,
        install: installFor({ provider: "github", owner, repo: repo.name }),
        ...forkFields(repo)
      };
    });
}

export function applyLive(
  owner: string,
  repos: LiveRepo[],
  previous: Plugin[],
  includeRules: Set<string>
): Plugin[] {
  const isSameOwner = (plugin: Plugin) => plugin.provider === "github" && plugin.owner === owner;
  return [
    ...previous.filter((plugin) => !isSameOwner(plugin)),
    ...mergeLive(repos, owner, previous.filter(isSameOwner), includeRules)
  ];
}
