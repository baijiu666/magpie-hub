export const INSTALL_PREFIX = "magpie plugin add";

const PAUSED_RE = /停止维护|暂停维护|deprecated|归档|archived/i;

export const ruleKey = (value) => String(value ?? "").trim().toLowerCase();

export function createRuleSet(rules) {
  return new Set((Array.isArray(rules) ? rules : []).map(ruleKey));
}

export function matchesRule(rules, owner, repo) {
  return rules.has(ruleKey(repo)) || rules.has(ruleKey(`${owner}/${repo}`));
}

const repoNameOf = (entry) => ruleKey(entry.repo ?? entry.name);

export function dedupeForks(entries) {
  const nonForkNames = new Set(
    entries.filter((entry) => entry.fork !== true).map(repoNameOf)
  );
  const kept = [];
  const dropped = [];
  for (const entry of entries) {
    if (entry.fork === true && nonForkNames.has(repoNameOf(entry))) dropped.push(entry);
    else kept.push(entry);
  }
  return { kept, dropped };
}

export function isPluginRepo({ name = "", description = "", topics = [] }) {
  const lower = String(name ?? "").toLowerCase();
  if (lower.startsWith("dsh-")) return false;
  const topicText = Array.isArray(topics) ? topics.join(" ") : "";
  const hay = `${lower} ${description ?? ""} ${topicText}`.toLowerCase();
  return lower.startsWith("magpie-") || hay.includes("magpie-plugin") || hay.includes("magpie 插件");
}

export function isListedRepo({ owner, name, description = "", topics = [] }, includeRules) {
  return matchesRule(includeRules, owner, name) || isPluginRepo({ name, description, topics });
}

export function installTarget({ provider, owner, repo }) {
  return provider === "gitee" ? `git+https://gitee.com/${owner}/${repo}` : `github:${owner}/${repo}`;
}

export function installFor(plugin) {
  return `${INSTALL_PREFIX} ${installTarget(plugin)}`;
}

export function isPaused(text, archived = false) {
  return Boolean(archived) || PAUSED_RE.test(text ?? "");
}
