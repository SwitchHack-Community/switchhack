import { repository } from "../lib/repository.mjs";
import { fetchText, readJson, writeJsonIfChanged, nowIso, logStep } from "../lib/refresh-utils.mjs";

/**
 * Reddit/GBAtemp links → data/discoveries.json
 *
 * The scene announces itself in posts: "here is my repo", "I made a tool".
 * This step harvests GitHub/GitLab links from the community window, drops the
 * ones already tracked as projects, verifies the rest exist, and keeps the ones
 * that look like Switch 2 work. New finds become review items — adding them to
 * the Scene board stays a human decision, but nothing is missed.
 */

const LINK_RE = /https?:\/\/(?:www\.)?(github|gitlab)\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/g;
const RESERVED = new Set([
  "releases",
  "issues",
  "pulls",
  "tree",
  "blob",
  "raw",
  "commit",
  "commits",
  "actions",
  "wiki",
  "sponsors",
  "topics",
  "search",
  "orgs",
  "users",
  "apps",
  "marketplace",
  "settings",
]);
const RELEVANT = /switch\s*2|switch2|\bns2\b|kaihen|\bnup\b|nx2|homebrew|nintendo switch/i;
const WINDOW_DAYS = 60;
const MAX_CANDIDATES = 20;

const hostOf = (host) => (host === "gitlab" ? "gitlab" : "github");

const repoFromLink = (host, owner, name) => {
  const clean = name.replace(/\.git$/, "").replace(/[.,;:)]+$/, "");
  if (!clean || RESERVED.has(clean.toLowerCase())) return null;
  if ([owner, clean].some((part) => /^\.+$/.test(part))) return null;
  if (!owner || RESERVED.has(owner.toLowerCase())) return null;
  return { host: hostOf(host), repo: `${owner}/${clean}` };
};

const apiFor = ({ host, repo }) =>
  host === "gitlab"
    ? `https://gitlab.com/api/v4/projects/${encodeURIComponent(repo)}`
    : `https://api.github.com/repos/${repo}`;

const checkRepo = async (candidate) => {
  // Use the same origin-scoped GitHub authentication and retry policy as tracked projects.
  const response = await fetchText(apiFor(candidate), {
    headers: { accept: "application/json" },
    timeoutMs: 12000,
  });
  if (response.status === 404) return null;
  if (response.status !== 200 || response.stale) throw new Error("HTTP " + response.status);
  const json = JSON.parse(response.text);
  if (!json || json.message || typeof json !== "object") throw new Error("Invalid repository response");
  return {
    host: candidate.host,
    repo: candidate.repo,
    url: `https://${candidate.host}.com/${candidate.repo}`,
    description: String(json.description || "").slice(0, 200),
    stars: json.stargazers_count ?? json.star_count ?? null,
    pushedAt: (json.pushed_at || json.last_activity_at || "").slice(0, 10) || null,
    pushedAtIso: json.pushed_at || json.last_activity_at || null,
    archived: Boolean(json.archived),
    fork: Boolean(json.fork || json.forked_from_project),
  };
};

const identity = ({ host, repo }) => host + "/" + repo.toLowerCase();

export const runDiscoveries = async () => {
  const [community, gbatemp, projectsDoc, previous] = await Promise.all([
    readJson("community").catch(() => ({ posts: [] })),
    readJson("gbatemp").catch(() => ({ threads: [] })),
    readJson("projects"),
    readJson("discoveries").catch(() => ({ items: [] })),
  ]);
  const now = nowIso();
  const since = Date.now() - WINDOW_DAYS * 86400000;

  const refs = projectsDoc.projects.map(repository).filter(Boolean);
  const tracked = new Set(refs.map(identity));
  const known = new Map(previous.items.map((item) => [identity(item), item]));
  const found = new Map();

  const harvest = (text, post) => {
    if (!text) return;
    for (const match of text.matchAll(LINK_RE)) {
      const candidate = repoFromLink(match[1], match[2], match[3]);
      if (!candidate) continue;
      const key = identity(candidate);
      if (tracked.has(key)) continue;
      const entry = found.get(key) || { ...candidate, mentions: 0, sample: null };
      entry.mentions += 1;
      if (!entry.sample && post) entry.sample = post;
      found.set(key, entry);
    }
  };

  for (const post of community.posts || []) {
    if (Date.parse(post.createdAt) < since) continue;
    harvest([post.externalUrl, ...(post.sourceLinks || []), post.title, post.body].join(" "), {
      title: post.title,
      url: post.url,
      where: `r/${post.subreddit || "switch2hacks"}`,
    });
    for (const reply of post.topReplies || [])
      harvest(reply.body, {
        title: post.title,
        url: post.url,
        where: `r/${post.subreddit || "switch2hacks"}`,
      });
  }
  for (const thread of gbatemp.threads || []) {
    if (thread.startedAt && Date.parse(thread.startedAt) < since) continue;
    harvest([thread.title, thread.body, ...(thread.links || [])].join(" "), { title: thread.title, url: thread.url, where: "GBAtemp" });
  }

  const candidates = [...found.values()]
    .filter((entry) => !known.has(identity(entry)))
    .sort((a, b) => b.mentions - a.mentions)
    .slice(0, MAX_CANDIDATES);

  const review = [];
  const readiness = await readJson("readiness");
  for (const project of projectsDoc.projects) {
    if (project.discovered && !project.watching && !readiness[project.slug]?.reviewedOn) {
      review.push({
        kind: "project",
        title: "Existing discovery awaiting editorial review: " + project.name,
        detail: "Verify ownership and scope before assigning readiness.",
      });
    }
  }
  const fresh = [];
  for (const candidate of candidates) {
    let repo;
    try {
      repo = await checkRepo(candidate);
    } catch (error) {
      logStep("discoveries: " + candidate.host + " lookup failed (" +
        (/^HTTP \d+$/.test(error.message) ? error.message : "request or parse error") + ")");
      review.push({ kind: "source", refreshFailed: true, title: "Discovery lookup failed", detail: error.message });
      continue;
    }
    if (!repo || (!repo.description && !RELEVANT.test(candidate.sample?.title || ""))) continue;
    const relevant = RELEVANT.test(`${repo.description} ${candidate.sample?.title || ""} ${candidate.repo}`);
    if (!relevant) continue;
    if (repo.archived) continue;

    const item = {
      ...repo,
      mentions: candidate.mentions,
      firstSeen: now,
      lastSeen: now,
      sample: candidate.sample,
    };
    const sameName = refs.some(
      (ref) => ref.repo.split("/").at(-1).toLowerCase() === repo.repo.split("/").at(-1).toLowerCase(),
    );
    item.reason = sameName ? "identity" : repo.fork ? "fork" : "candidate";
    fresh.push(item);
    review.push({
      kind: item.reason,
      title: "Review repository " + repo.repo,
      detail: "Verify ownership, scope and release evidence before adding a project.",
      url: repo.url,
    });
  }

  // Only an editorial change can add a candidate to projects.json.
  const merged = new Map();
  for (const item of previous.items || []) {
    if (item.lastSeen && Date.parse(item.lastSeen) < since) continue;
    merged.set(identity(item), item);
  }
  for (const item of fresh) merged.set(identity(item), item);

  const doc = {
    updatedAt: now,
    windowDays: WINDOW_DAYS,
    counts: { tracked: tracked.size, seen: found.size, newThisRun: fresh.length, stored: merged.size },
    items: [...merged.values()].sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen))),
  };

  await writeJsonIfChanged("discoveries", doc);
  logStep(`discoveries: ${found.size} links, ${fresh.length} new, ${doc.items.length} stored`);
  return review;
};
