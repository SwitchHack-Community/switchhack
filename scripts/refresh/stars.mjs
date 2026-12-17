import { addEvidence, fetchJson, readJson, todayIso } from "../lib/refresh-utils.mjs";
import { repository, repoFromUrl } from "../lib/repository.mjs";

// Only follow Reddit submission -> GBAtemp thread -> exact-name repository.
// Use collected submission links when either site refuses a plain HTTP read.
const reddit = /^https:\/\/(?:www\.)?reddit\.com\/r\/[\w-]+\/comments\/([a-z0-9]+)(?:\/[\w-]*)?\/?$/i;
const forum = /^https:\/\/(?:www\.)?gbatemp\.net\/threads\/(?:[\w-]+\.)?(\d+)\/?$/i;
const forumLinks = /https:\/\/(?:www\.)?gbatemp\.net\/threads\/(?:[\w-]+\.)?\d+\/?(?=[?#\s"'<>),]|$)/gi;

async function sourcePage(url) {
  const postId = url.match(reddit)?.[1];
  const threadId = url.match(forum)?.[1];
  const links = [];
  if (postId) {
    const doc = await readJson("community-snapshot").catch(() => null);
    const post = doc?.posts?.find(p => p.id === postId);
    if (post) links.push(post.externalUrl, post.body, ...(post.sourceLinks || []));
  } else if (threadId) {
    const doc = await readJson("gbatemp").catch(() => null);
    const thread = doc?.threads?.find(t => String(t.id) === threadId);
    if (thread) links.push(thread.body, ...(thread.links || []));
  } else return null;
  const text = links.join(" ");
  if (/https:\/\/(?:www\.)?(github|gitlab)\.com\/[\w.-]+\/[\w.-]+/i.test(text) ||
      (postId && text.match(forumLinks))) return { status: 200, text };
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8000) });
  if (res.status !== 200) return null;
  const chunks = [];
  let size = 0;
  for await (const c of res.body) {
    if ((size += c.length) > 2000000) return null;
    chunks.push(c);
  }
  const html = Buffer.concat(chunks).toString("utf8");
  // Ignore replies, navigation and other people's signatures.
  const body = postId ? html.match(/<shreddit-post\b[\s\S]*?<\/shreddit-post>/i)?.[0]
    : html.match(/<article\b[^>]*class="[^"]*message-body[^"]*"[\s\S]*?<\/article>/i)?.[0];
  return body ? { status: 200, text: body } : null;
}

export async function linkedRepository(project, get = sourcePage) {
  const links = new Set([project.repoUrl, ...(project.evidence || []).map(e => e.url)].filter(Boolean)
    .map(url => url.split(/[?#]/)[0]));
  const normalize = name => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const names = [project.name, project.slug].map(normalize);
  const matches = new Map();
  let reads = 0;
  for (const url of links) {
    let text = url;
    if (reddit.test(url) || forum.test(url)) {
      if (++reads > 5) return null;
      let response;
      try { response = await get(url); } catch { continue; }
      if (response?.status !== 200 || response.stale) continue;
      text = response.text;
      if (reddit.test(url)) {
        for (const [thread] of text.matchAll(forumLinks)) links.add(thread.replace(/\/?$/, "/"));
      }
    } else if (!/^https:\/\/(?:www\.)?(github|gitlab)\.com\//i.test(url)) continue;
    for (const [link] of text.matchAll(/https:\/\/(?:www\.)?(?:github|gitlab)\.com\/[\w.-]+\/[\w.-]+/gi)) {
      const candidate = repoFromUrl(link);
      if (!candidate || !names.includes(normalize(candidate.repo.split("/")[1]))) continue;
      matches.set(candidate.host + "/" + candidate.repo.toLowerCase(), candidate);
    }
  }
  return matches.size === 1 ? [...matches.values()][0] : null;
}

export async function refreshStars(project, get = fetchJson, getPage = sourcePage) {
  const pinned = repository(project);
  const ref = pinned || await linkedRepository(project, getPage);
  if (!ref) throw new Error("No unambiguous repository");
  const { host, repo } = ref;
  const url = host === "gitlab" ? "https://gitlab.com/api/v4/projects/" + encodeURIComponent(repo)
    : host === "forgejo" ? "https://git.magicbean.dev/api/v1/repos/" + repo
    : "https://api.github.com/repos/" + repo;
  const result = await get(url, { cacheKey: host + "-repo-" + repo.replace("/", "-"), ttlMs: 1200000 });
  const meta = result.json;
  const name = host === "gitlab" ? meta?.path_with_namespace : meta?.full_name;
  const count = host === "gitlab" ? meta?.star_count : host === "forgejo" ? meta?.stars_count : meta?.stargazers_count;
  if (result.status !== 200 || result.stale || name?.toLowerCase() !== repo.toLowerCase() ||
      !Number.isSafeInteger(count) || count < 0 || (!pinned && (meta.fork || meta.forked_from_project))) {
    throw new Error("Could not verify stars for " + repo + " (HTTP " + result.status + ")");
  }
  if (!pinned) {
    project.evidence = addEvidence(project.evidence, {
      id: project.slug + "-repo", tier: 0, name: project.name + " repository",
      url: "https://" + host + ".com/" + repo, kind: "repo", observedOn: todayIso(),
    });
  }
  project.momentum.stars = count;
  return meta;
}
