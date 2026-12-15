import { addEvidence, fetchJson, fetchText, todayIso } from "../lib/refresh-utils.mjs";
import { repository, repoFromUrl } from "../lib/repository.mjs";

// Only inspect public source pages. Never request arbitrary URLs embedded in a post.
export async function linkedRepository(project, get = fetchText) {
  const links = new Set([project.repoUrl, ...project.evidence.map(e => e.url)]);
  const normalize = name => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const names = [project.name, project.slug].map(normalize);
  const matches = new Map();
  for (const url of links) {
    let text = url || "";
    if (/^https:\/\/(?:www\.)?(?:reddit\.com\/r\/[^/]+\/comments\/|gbatemp\.net\/threads\/)/i.test(text)) {
      const response = await get(text, { timeoutMs: 8000, retries: 0 }).catch(() => null);
      if (response?.status !== 200) continue;
      text = response.text;
    }
    for (const [link] of text.matchAll(/https:\/\/(?:www\.)?(?:github|gitlab)\.com\/[\w.-]+\/[\w.-]+/gi)) {
      const candidate = repoFromUrl(link);
      if (!candidate || !names.includes(normalize(candidate.repo.split("/")[1]))) continue;
      matches.set(candidate.host + "/" + candidate.repo.toLowerCase(), candidate);
    }
  }
  return matches.size === 1 ? [...matches.values()][0] : null;
}

export async function refreshStars(project, get = fetchJson, getPage = fetchText) {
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
