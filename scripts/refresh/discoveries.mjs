import { repository } from "../lib/repository.mjs";
import { readJson, writeJsonIfChanged, nowIso, logStep } from "../lib/refresh-utils.mjs";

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
const RESERVED = new Set(["releases", "issues", "pulls", "tree", "blob", "raw", "commit", "commits", "actions", "wiki", "sponsors", "topics", "search", "orgs", "users", "apps", "marketplace", "settings"]);
const RELEVANT = /switch\s*2|switch2|\bns2\b|kaihen|\bnup\b|nx2|homebrew|nintendo switch/i;
const WINDOW_DAYS = 60;
const MAX_CANDIDATES = 20;

const hostOf = (host) => (host === "gitlab" ? "gitlab" : "github");

const repoFromLink = (host, owner, name) => {
  const clean = name.replace(/\.git$/, "").replace(/[.,;:)]+$/, "");
  if (!clean || RESERVED.has(clean.toLowerCase())) return null;
  if (!owner || RESERVED.has(owner.toLowerCase())) return null;
  return { host: hostOf(host), repo: `${owner}/${clean}` };
};

const apiFor = ({ host, repo }) =>
  host === "gitlab"
    ? `https://gitlab.com/api/v4/projects/${encodeURIComponent(repo)}`
    : `https://api.github.com/repos/${repo}`;

const checkRepo = async (candidate) => {
  const response = await fetch(apiFor(candidate), {
    headers: { "user-agent": "S2Signal/1.0 (+https://switchhack.com)", accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return null;
  const json = await response.json();
  if (!json || json.message) return null;
  return {
    host: candidate.host,
    repo: candidate.repo,
    url: `https://${candidate.host}.com/${candidate.repo}`,
    description: String(json.description || "").slice(0, 200),
    stars: json.stargazers_count ?? json.star_count ?? null,
    pushedAt: (json.pushed_at || json.last_activity_at || "").slice(0, 10) || null,
    pushedAtIso: json.pushed_at || json.last_activity_at || null,
    archived: Boolean(json.archived),
  };
};

const RELEASE_API = ({ host, repo }) =>
  host === "gitlab"
    ? `https://gitlab.com/api/v4/projects/${encodeURIComponent(repo)}/releases`
    : `https://api.github.com/repos/${repo}/releases?per_page=1`;

const latestRelease = async (candidate) => {
  try {
    const response = await fetch(RELEASE_API(candidate), {
      headers: { "user-agent": "S2Signal/1.0 (+https://switchhack.com)", accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return null;
    const json = await response.json();
    const release = Array.isArray(json) ? json[0] : json;
    if (!release) return null;
    const tag = release.tag_name || release.name;
    if (!tag) return null;
    return {
      version: String(tag),
      publishedOn: String(release.published_at || release.released_at || release.created_at || "").slice(0, 10),
      downloads: (release.assets || []).reduce((sum, asset) => sum + Number(asset.download_count || 0), 0),
      url: release.html_url || `https://${candidate.host}.com/${candidate.repo}/releases`,
    };
  } catch (error) {
    return null;
  }
};

const KIND_RULES = [
  [/emulat|recomp.*pc|run.*on pc/i, "emulation"],
  [/recomp/i, "recomp"],
  [/exploit|jailbreak|entry ?point|ns2jb/i, "exploit"],
  [/backup|loader|nup|nsp|xci|dump/i, "backups"],
  [/cfw|custom firmware/i, "cfw"],
];
const kindFor = (text) => {
  for (const [pattern, kind] of KIND_RULES) if (pattern.test(text)) return kind;
  return "homebrew";
};

const slugify = (value) =>
  String(value).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export const runDiscoveries = async () => {
  const [community, gbatemp, projectsDoc, previous] = await Promise.all([
    readJson("community").catch(() => ({ posts: [] })),
    readJson("gbatemp").catch(() => ({ threads: [] })),
    readJson("projects"),
    readJson("discoveries").catch(() => ({ items: [] })),
  ]);
  const now = nowIso();
  const since = Date.now() - WINDOW_DAYS * 86400000;

  const tracked = new Set((projectsDoc.projects || []).map((project) => String(repository(project)?.repo || project.repo || "").toLowerCase()));
  const known = new Map((previous.items || []).map((item) => [item.repo.toLowerCase(), item]));
  const found = new Map();

  const harvest = (text, post) => {
    if (!text) return;
    for (const match of text.matchAll(LINK_RE)) {
      const candidate = repoFromLink(match[1], match[2], match[3]);
      if (!candidate) continue;
      if (tracked.has(candidate.repo.toLowerCase())) continue;
      // A fork that repeats a tracked repo name is noise, not a discovery.
      const name = candidate.repo.split("/")[1]?.toLowerCase();
      if ([...tracked].some((repo) => repo.split("/")[1] === name)) continue;
      const key = candidate.repo.toLowerCase();
      const entry = found.get(key) || { ...candidate, mentions: 0, sample: null };
      entry.mentions += 1;
      if (!entry.sample && post) entry.sample = post;
      found.set(key, entry);
    }
  };

  for (const post of community.posts || []) {
    if (Date.parse(post.createdAt) < since) continue;
    harvest(`${post.title || ""} ${post.body || ""}`, {
      title: post.title,
      url: post.url,
      where: `r/${post.subreddit || "switch2hacks"}`,
    });
    for (const reply of post.topReplies || []) harvest(reply.body, {
      title: post.title,
      url: post.url,
      where: `r/${post.subreddit || "switch2hacks"}`,
    });
  }
  for (const thread of gbatemp.threads || []) {
    if (thread.startedAt && Date.parse(thread.startedAt) < since) continue;
    harvest(thread.title, { title: thread.title, url: thread.url, where: "GBAtemp" });
  }

  const candidates = [...found.values()]
    .filter((entry) => !known.has(entry.repo.toLowerCase()))
    .sort((a, b) => b.mentions - a.mentions)
    .slice(0, MAX_CANDIDATES);

  const review = [];
  const fresh = [];
  for (const candidate of candidates) {
    let repo;
    try {
      repo = await checkRepo(candidate);
    } catch (error) {
      repo = null;
    }
    if (!repo || !repo.description && !RELEVANT.test(candidate.sample?.title || "")) continue;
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
    fresh.push(item);
    review.push({
      kind: "source",
      title: `New repo: ${repo.repo}`,
      detail: `${repo.description || "No description"} · ${repo.stars} stars · seen ${candidate.mentions}× on ${candidate.sample?.where || "the scene"}. Add it to the Scene board if it is real work.`,
      url: repo.url,
    });
    logStep(`discoveries: new repo ${repo.repo} (${repo.stars}★)`);
  }

  /* Repos with a description and a real release become Scene entries automatically. */
  let autoAdded = 0;
  const projectsDocMutable = projectsDoc;
  const takenSlugs = new Set((projectsDocMutable.projects || []).map((project) => project.slug));
  const pool = new Map();
  for (const item of [...(previous.items || []), ...fresh]) pool.set(item.repo.toLowerCase(), item);
  const trackedNow = new Set((projectsDocMutable.projects || []).map((project) => String(repository(project)?.repo || project.repo || "").toLowerCase()));
  for (const item of [...pool.values()].filter((entry) => !entry.projectSlug && !trackedNow.has(entry.repo.toLowerCase())).sort((a, b) => (b.stars || 0) - (a.stars || 0))) {
    if (autoAdded >= 2) break;
    if (!item.description) continue;
    const release = await latestRelease(item);
    if (!release || !release.publishedOn) continue;
    const base = slugify(item.repo.split("/")[1]) || slugify(item.repo);
    let slug = base;
    let suffix = 2;
    while (takenSlugs.has(slug)) slug = `${base}-${suffix++}`;
    takenSlugs.add(slug);
    const kind = kindFor(`${item.description} ${item.repo}`);
    const name = item.repo.split("/")[1].replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    const evidence = [
      { id: `${slug}-repo`, tier: 0, name: `${name} repository`, url: item.url, kind: "repo", observedOn: now.slice(0, 10) },
      { id: `${slug}-release`, tier: 0, name: `${name} ${release.version}`, url: release.url, kind: "release", observedOn: release.publishedOn },
    ];
    if (item.sample?.url) {
      evidence.push({
        id: `seen-${slug}`,
        tier: item.sample.where?.startsWith("GBAtemp") ? 1 : 2,
        name: item.sample.where || "community post",
        url: item.sample.url,
        kind: "report",
        observedOn: now.slice(0, 10),
      });
    }
    projectsDocMutable.projects.push({
      slug,
      name,
      kind,
      repo: item.repo,
      host: item.host,
      stage: "proof",
      score: 10,
      unlocks: ["A public build to test", "A new lane in the scene"],
      blockers: ["Newly discovered; not hand-checked", "Small test pool"],
      latest: { version: release.version, publishedOn: release.publishedOn, downloads: release.downloads },
      momentum: { stars: item.stars, lastCommit: item.pushedAtIso || `${item.pushedAt || now.slice(0, 10)}T00:00:00Z` },
      summary: item.description,
      claims: [],
      checkedAt: now,
      evidence,
      discovered: true,
    });
    item.projectSlug = slug;
    autoAdded += 1;
    review.push({
      kind: "project",
      title: `${name} added to the Scene board`,
      detail: `${item.description} ${release.version} is public and the repo was linked from ${item.sample?.where || "the scene"}. Stage: proof (10/100) until someone tests it.`,
      url: `/projects/${slug}/`,
    });
    logStep(`discoveries: auto-added ${name} (${kind}, ${release.version})`);
  }
  if (autoAdded) await writeJsonIfChanged("projects", projectsDocMutable);

  const merged = new Map();
  for (const item of previous.items || []) {
    if (item.lastSeen && Date.parse(item.lastSeen) < since) continue;
    merged.set(item.repo.toLowerCase(), item);
  }
  for (const item of fresh) merged.set(item.repo.toLowerCase(), item);

  const doc = {
    updatedAt: now,
    windowDays: WINDOW_DAYS,
    counts: { tracked: tracked.size, seen: found.size, newThisRun: fresh.length, stored: merged.size },
    items: [...merged.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)),
  };

  await writeJsonIfChanged("discoveries", doc);
  logStep(`discoveries: ${found.size} links, ${fresh.length} new, ${doc.items.length} stored`);
  return review;
};
