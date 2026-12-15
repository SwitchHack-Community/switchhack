import { refreshStars } from "./stars.mjs";
import {
  addEvidence,
  fetchJson,
  logStep,
  nowIso,
  readJson,
  todayIso,
  writeJsonIfChanged,
} from "../lib/refresh-utils.mjs";

const GITHUB = "https://api.github.com";
const GITLAB = "https://gitlab.com/api/v4";

const githubReleases = async (repo) => {
  const { json, status, stale } = await fetchJson(`${GITHUB}/repos/${repo}/releases?per_page=5`, {
    cacheKey: `gh-releases-${repo.replace("/", "-")}`,
    ttlMs: 20 * 60 * 1000,
  });
  if (status !== 200 || stale || !Array.isArray(json)) throw new Error(`Invalid response for ${repo} (HTTP ${status})`);
  return json;
};

const githubCommits = async (repo) => {
  const { json, status, stale } = await fetchJson(`${GITHUB}/repos/${repo}/commits?per_page=1`, {
    cacheKey: `gh-commits-${repo.replace("/", "-")}`,
    ttlMs: 20 * 60 * 1000,
  });
  if (status !== 200 || stale || !Array.isArray(json)) throw new Error(`Invalid response for ${repo} (HTTP ${status})`);
  return json;
};

const gitlabReleases = async (repo) => {
  const { json, status, stale } = await fetchJson(`${GITLAB}/projects/${encodeURIComponent(repo)}/releases`, {
    cacheKey: `gl-releases-${repo.replace("/", "-")}`,
    ttlMs: 20 * 60 * 1000,
  });
  if (status !== 200 || stale || !Array.isArray(json)) throw new Error(`Invalid response for ${repo} (HTTP ${status})`);
  return json;
};

const downloadTotal = (release) =>
  (release.assets || []).reduce((sum, asset) => sum + Number(asset.download_count || 0), 0);

export const runProjects = async ({ starsOnly = false } = {}) => {
  const doc = await readJson("projects");
  const projects = doc.projects || [];
  const review = [];
  let checked = 0;

  for (const project of projects) {
    if (project.repoStatus === "moved") continue;
    checked += 1;
    const beforeLatest = { ...project.latest };
    const beforeStage = project.stage;
    const repoUrl = project.repo ? `https://${project.host}.com/${project.repo}` : project.repoUrl;
    const releasesUrl = `${repoUrl}/releases`;

    try {
      const meta = await refreshStars(project);
      if (starsOnly || !project.repo) {
        // Preserve community reports and their dates. Only refresh popularity.
        continue;
      }
      if (project.host === "gitlab") {
        const releases = await gitlabReleases(project.repo);
        const latest = releases[0];
        if (latest) {
          project.latest = {
            version: latest.tag_name || latest.name || project.latest.version,
            publishedOn: (latest.released_at || latest.created_at || todayIso()).slice(0, 10),
            downloads: Number(project.latest.downloads || 0),
          };
        }
        project.momentum = {
          ...project.momentum,
          lastCommit: meta.last_activity_at || project.momentum.lastCommit,
        };
        project.evidence = addEvidence(project.evidence, {
          id: `${project.slug}-repo`,
          tier: 0,
          name: `${project.name} repository`,
          url: repoUrl,
          kind: "repo",
          observedOn: (meta.last_activity_at || todayIso()).slice(0, 10),
        });
        if (latest) {
          project.evidence = addEvidence(project.evidence, {
            id: `${project.slug}-release`,
            tier: 0,
            name: `${project.name} releases`,
            url: releasesUrl,
            kind: "release",
            observedOn: project.latest.publishedOn,
          });
        }
      } else {
        const releases = await githubReleases(project.repo);
        const commits = await githubCommits(project.repo);
        const latest = releases[0];
        if (latest) {
          project.latest = {
            version: latest.tag_name || latest.name || project.latest.version,
            publishedOn: (latest.published_at || todayIso()).slice(0, 10),
            downloads: downloadTotal(latest),
          };
        }
        const lastCommit = commits[0]?.commit?.committer?.date || meta.pushed_at || project.momentum.lastCommit;
        project.momentum = {
          ...project.momentum,
          lastCommit,
        };
        if (project.repoStatus !== "moved") {
          project.evidence = addEvidence(project.evidence, {
            id: `${project.slug}-repo`,
            tier: 0,
            name: `${project.name} repository`,
            url: repoUrl,
            kind: "repo",
            observedOn: (meta.pushed_at || todayIso()).slice(0, 10),
          });
        }
        if (latest) {
          project.evidence = addEvidence(project.evidence, {
            id: `${project.slug}-release`,
            tier: 0,
            name: `${project.name} releases`,
            url: releasesUrl,
            kind: "release",
            observedOn: project.latest.publishedOn,
          });
        }
      }
      project.checkedAt = nowIso();
    } catch (error) {
      review.push({
        kind: "source", refreshFailed: true,
        title: `${project.name} refresh failed`,
        detail: error.message,
        url: project.repoUrl || repoUrl,
      });
      logStep(`project ${project.slug}: ${error.message}`);
    }

    const releaseChanged =
      beforeLatest.version !== project.latest.version ||
      beforeLatest.publishedOn !== project.latest.publishedOn ||
      beforeStage !== project.stage;
    if (releaseChanged) {
      review.push({
        kind: "project",
        title: `${project.name} changed`,
        detail: `Latest ${project.latest.version} (${project.latest.publishedOn}); stage ${project.stage}; ${project.momentum.stars} stars; last commit ${project.momentum.lastCommit}.`,
        url: releasesUrl,
      });
    }
  }

  await writeJsonIfChanged("projects", doc);
  logStep(`projects: ${checked} checked, ${review.filter((item) => item.kind === "project").length} changed`);
  return review;
};
