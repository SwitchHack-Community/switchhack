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

const githubRepo = async (repo) => {
  const { json } = await fetchJson(`${GITHUB}/repos/${repo}`, { cacheKey: `gh-repo-${repo.replace("/", "-")}`, ttlMs: 20 * 60 * 1000 });
  return json;
};

const githubReleases = async (repo) => {
  const { json } = await fetchJson(`${GITHUB}/repos/${repo}/releases?per_page=5`, {
    cacheKey: `gh-releases-${repo.replace("/", "-")}`,
    ttlMs: 20 * 60 * 1000,
  });
  return Array.isArray(json) ? json : [];
};

const githubCommits = async (repo) => {
  const { json } = await fetchJson(`${GITHUB}/repos/${repo}/commits?per_page=1`, {
    cacheKey: `gh-commits-${repo.replace("/", "-")}`,
    ttlMs: 20 * 60 * 1000,
  });
  return Array.isArray(json) ? json : [];
};

const gitlabProject = async (repo) => {
  const { json } = await fetchJson(`${GITLAB}/projects/${encodeURIComponent(repo)}`, {
    cacheKey: `gl-project-${repo.replace("/", "-")}`,
    ttlMs: 20 * 60 * 1000,
  });
  return json;
};

const gitlabReleases = async (repo) => {
  const { json } = await fetchJson(`${GITLAB}/projects/${encodeURIComponent(repo)}/releases`, {
    cacheKey: `gl-releases-${repo.replace("/", "-")}`,
    ttlMs: 20 * 60 * 1000,
  });
  return Array.isArray(json) ? json : [];
};

const downloadTotal = (release) =>
  (release.assets || []).reduce((sum, asset) => sum + Number(asset.download_count || 0), 0);

export const runProjects = async () => {
  const doc = await readJson("projects");
  const projects = doc.projects || [];
  const review = [];
  let changed = false;

  for (const project of projects) {
    const before = JSON.stringify({ latest: project.latest, momentum: project.momentum });
    const beforeLatest = { ...project.latest };
    const beforeStage = project.stage;
    const repoUrl = project.host === "gitlab" ? `https://gitlab.com/${project.repo}` : `https://github.com/${project.repo}`;
    const releasesUrl = `${repoUrl}/releases`;

    try {
      if (project.host === "gitlab") {
        const meta = await gitlabProject(project.repo);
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
          stars: Number(meta.star_count ?? project.momentum.stars ?? 0),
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
        const meta = await githubRepo(project.repo);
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
          stars: Number(meta.stargazers_count ?? project.momentum.stars ?? 0),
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
        kind: "source",
        title: `${project.name} refresh failed`,
        detail: `${project.repo}: ${error.message}`,
        url: repoUrl,
      });
      logStep(`project ${project.slug}: ${error.message}`);
    }

    const after = JSON.stringify({ latest: project.latest, momentum: project.momentum });
    if (before !== after) changed = true;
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

  if (changed) await writeJsonIfChanged("projects", doc);
  logStep(`projects: ${projects.length} checked, ${review.filter((item) => item.kind === "project").length} changed`);
  return review;
};
