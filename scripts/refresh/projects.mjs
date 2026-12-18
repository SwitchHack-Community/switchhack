import { refreshStars } from "./stars.mjs";
import { repository } from "../lib/repository.mjs";
import { fetchJson, logStep, nowIso, readJson, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

const hosts = { github: "github.com", gitlab: "gitlab.com", forgejo: "git.magicbean.dev" };
const ttlMs = 20 * 60 * 1000;
const itemKey = (item) => JSON.stringify([item.version, item.publishedOn, item.releaseId, item.assets]);

async function list(url, key) {
  const { json, status, stale } = await fetchJson(url, { cacheKey: key, ttlMs });
  if (status !== 200 || stale || !Array.isArray(json))
    throw Error("Unavailable or stale response (HTTP " + status + ")");
  return json;
}

function release(row, gitlab) {
  const version = row.tag_name || row.name;
  const date = row.published_at || row.released_at || row.created_at;
  if (typeof version !== "string" || !version.trim() || !Number.isFinite(Date.parse(date)))
    throw Error("Invalid release metadata");
  const result = { version, publishedOn: new Date(date).toISOString().slice(0, 10), downloads: 0 };
  if (row.id != null) result.releaseId = String(row.id);
  if (!gitlab) {
    const assets = row.assets ?? [];
    result.downloads = assets.reduce((n, a) => n + Number(a.download_count ?? 0), 0);
    if (!Number.isSafeInteger(result.downloads) || result.downloads < 0) throw Error("Invalid download total");
    if (assets.some((a) => a.id != null)) result.assets = assets.map((a) => String(a.id)).sort();
  }
  return result;
}

// Only retain short, plain change lines from verified provider responses.
function excerpt(row) {
  const lines = String(row.body || row.description || "").slice(0, 12000).split(/\r?\n/);
  let fallback = "";
  for (const line of lines) {
    const text = line.trim().replace(/^[-*+]\s+/, "").replace(/^[\w.-]+:\s+/, "")
      .replace(/\s*\(`?[a-f0-9]{7,40}`?\)$/i, "").trim();
    if (!/^(?:add(?:ed|s)?|fix(?:ed|es)?|improve(?:d|s)?|support(?:ed|s)?|update(?:d|s)?|resolve(?:d|s)?|remove(?:d|s)?|restore(?:d|s)?|enable(?:d|s)?)\s/i.test(text)
        || text.length < 14 || text.length > 136 || /[<>@\[\]`*\/]|https?:|www\.|download|discord|\.exe\b/i.test(text)) continue;
    if (/\b(can|will|the|to|and|an?|or|for|with|when|of|in)$/i.test(text)) continue;
    const note = text[0].toUpperCase() + text.slice(1);
    if (/\b(settings|gameplay|freez(e|es)|crash(es)?|controller|saves?|fullscreen|audio|screen|graphics|hang)\b/i.test(note)) return note;
    fallback ||= note;
  }
  return fallback;
}

export function releaseFeed(rows, gitlab, now = Date.now()) {
  const eligible = rows.filter(r => !r.draft && !r.upcoming_release && Date.parse(r.published_at || r.released_at || r.created_at) <= now)
    .map(r => {
      const {version, publishedOn} = release(r, gitlab);
      return {version, publishedOn, prerelease: Boolean(r.prerelease), note: excerpt(r)};
    }).sort((a,b) => b.publishedOn.localeCompare(a.publishedOn));
  const recent = eligible.slice(0, 12);
  // Daily previews must not displace the current stable download.
  const stable = eligible.find(r => !r.prerelease);
  if (stable && !recent.includes(stable)) recent.push(stable);
  return recent;
}

function observe(entries, source) {
  const previous = entries.find(e => e.url === source.url && e.tier === source.tier);
  if (previous) {
    previous.observedOn = source.observedOn;
    return entries;
  }
  return [...entries, source];
}

// Fetch only from the known provider. A name change is a review candidate,
// never automatic authority to move links, replace maintainers or merge forks.
async function update(project, starsOnly, review) {
  const moved = project.repoStatus === "moved";
  const probe = moved ? { ...project, repoStatus: undefined } : project;
  const meta = await refreshStars(probe, async (url, opts) => {
    const result = await fetchJson(url, opts);
    const row = result.json;
    if (result.status === 200 && !result.stale && row) {
      const name = row.full_name || row.path_with_namespace;
      const pinned = project.repositoryIdentity;
      if (pinned && (String(row.id) !== pinned.id || new URL(url).hostname !== pinned.provider))
        throw Error("Repository identity changed. Review ownership.");
      const expected = repository(probe)?.repo;
      if (expected && name && expected.toLowerCase() !== name.toLowerCase()) {
        throw Error((pinned ? "Possible transfer to " : "Unverified redirect to ") + name);
      }
      if (row.id == null) throw Error("Missing repository identity");
      project.repositoryIdentity = { provider: new URL(url).hostname, id: String(row.id) };
    }
    return result;
  });
  if (moved) {
    review.push({
      kind: "identity",
      title: project.name + " moved repository reachable",
      detail: "Verify continuity before restoring links.",
    });
    return;
  }
  if (starsOnly) return;
  const { host, repo } = repository(project);
  const gitlab = host === "gitlab",
    forge = host === "forgejo";
  const prefix = gitlab
    ? "https://gitlab.com/api/v4/projects/" + encodeURIComponent(repo)
    : (forge ? "https://git.magicbean.dev/api/v1/repos/" : "https://api.github.com/repos/") + repo;
  const repoUrl = "https://" + hosts[host] + "/" + repo;
  const key = host + "-" + encodeURIComponent(repo);
  const old = project.repo ? project.latest : project.upstream;
  const limit = forge ? 50 : 100;
  const rows = [];
  for (let page = 1; page <= 5; page++) {
    const url = prefix + "/releases?" + (forge ? "limit" : "per_page") + "=" + limit + "&page=" + page;
    const batch = await list(url, key + "-releases-" + page);
    rows.push(...batch);
    if (
      batch.length < limit ||
      batch.some((r) => r.tag_name === old?.version) ||
      (!old && batch.some((r) => !r.draft && !r.prerelease && !r.upcoming_release))
    )
      break;
    if (page === 5) review.push({ kind: "project", title: project.name + " release history exceeded five pages" });
  }
  const stable = rows
    .filter((r) => !r.draft && !r.prerelease && !r.upcoming_release)
    .map((r) => release(r, gitlab));
  const wasPreview = old?.prerelease || rows.some((r) => r.tag_name === old?.version && r.prerelease);
  const preview = rows.find((r) => !r.draft && (r.prerelease || r.upcoming_release));
  if (preview) project.previewRelease = { ...release(preview, gitlab), prerelease: true };
  else delete project.previewRelease;
  const commits = gitlab
    ? []
    : await list(prefix + "/commits?" + (forge ? "limit" : "per_page") + "=1", key + "-commits");
  const date = gitlab ? meta.last_activity_at : commits[0]?.commit?.committer?.date || meta.pushed_at;
  if (!Number.isFinite(Date.parse(date))) throw Error("Missing activity date");
  const lastCommit = new Date(date).toISOString().replace(/\.\d{3}Z$/, "Z");
  project.momentum.lastCommit = lastCommit;
  // A project already tracking a rolling preview does not roll back when
  // an older stable build is also listed. Keep the two channels separate.
  const followPreview =
    wasPreview &&
    project.previewRelease &&
    (!stable.length || project.previewRelease.publishedOn >= stable[0].publishedOn);
  const releases = followPreview ? [project.previewRelease] : stable;
  const latest = releases[0];
  project.releaseFeed = releaseFeed(rows, gitlab);
  const activity = Math.max(Date.parse(date), Date.parse(latest?.publishedOn || old?.publishedOn) || 0);
  const inactive = Date.now() - activity > 180 * 86400000;
  if (Boolean(meta.archived) !== Boolean(project.archived) || inactive !== Boolean(project.inactive)) {
    review.push({
      kind: "project",
      title: project.name + (meta.archived ? " archived" : inactive ? " inactive for 180 days" : " active again"),
      detail: "Maintenance signal only. Readiness unchanged.",
      url: repoUrl,
    });
  }
  project.archived = Boolean(meta.archived);
  project.inactive = inactive;
  project.evidence = observe(project.evidence, {
    id: project.slug + "-repo",
    tier: 0,
    name: project.name + " repository",
    url: repoUrl,
    kind: "repo",
    observedOn: nowIso().slice(0, 10),
  });
  if (!latest && old && (old.releaseId || project.evidence.some((e) => e.kind === "release"))) {
    review.push({
      kind: "project",
      title: project.name + " stable release no longer listed",
      detail: "Last verified version retained.",
      url: repoUrl + "/releases",
    });
  }
  if (latest) {
    if (gitlab && old?.version === latest.version) latest.downloads = old.downloads;
    const idx = releases.findIndex((r) => r.version === old?.version);
    const history = new Set(project.releaseHistory || []);
    if (old) history.add(old.version);
    const events = project.releaseEvents || [];
    let prior = old;
    const fresh =
      idx > 0
        ? releases.slice(0, idx)
        : idx === 0
          ? [latest]
          : old
            ? releases.filter((r, i) => i === 0 || r.publishedOn > old.publishedOn)
            : [latest];
    for (const next of fresh.reverse()) {
      if (prior && itemKey(prior) === itemKey(next)) continue;
      const same = prior?.version === next.version;
      const reissue =
        same &&
        (prior.publishedOn !== next.publishedOn ||
          (prior.releaseId && next.releaseId !== prior.releaseId) ||
          (prior.releaseId && String(prior.assets) !== String(next.assets)));
      // Initial ID backfill is not a release.
      if (prior && (!same || reissue)) {
        const rollback = !same && (history.has(next.version) || next.publishedOn < prior.publishedOn);
        const recovery = rollback && events.at(-1)?.kind === "rollback" && events.at(-1)?.from === next.version;
        events.push({
          seq: (events.at(-1)?.seq || 0) + 1,
          from: prior.version,
          version: next.version,
          publishedOn: next.publishedOn,
          kind: reissue ? "reissue" : recovery ? "restored" : rollback ? "rollback" : "release",
        });
      }
      history.add(next.version);
      prior = next;
    }
    project.releaseEvents = events.slice(-500);
    project.releaseHistory = [...history].slice(-500);
    if (project.repo) project.latest = latest;
    else project.upstream = latest; // preserve original community report and date
    project.evidence = observe(project.evidence, {
      id: project.slug + "-release",
      tier: 0,
      name: project.name + " releases",
      url: repoUrl + "/releases",
      kind: "release",
      observedOn: nowIso().slice(0, 10),
    });
    const last = events.at(-1);
    if (last && last.kind !== "release" && old && itemKey(old) !== itemKey(latest)) {
      review.push({
        kind: "project",
        title: project.name + " " + last.kind + " " + latest.version,
        url: repoUrl + "/releases",
      });
    }
  }
  project.checkedAt = nowIso();
}

export async function runProjects({ starsOnly = false } = {}) {
  const doc = await readJson("projects"),
    review = [];
  let checked = 0;
  for (const [index, original] of doc.projects.entries()) {
    const project = structuredClone(original);
    try {
      await update(project, starsOnly, review);
      if (original.repoStatus !== "moved") {
        // Replace the complete record only after every required response validates.
        doc.projects[index] = project;
        checked++;
      }
    } catch (error) {
      const moved = original.repoStatus === "moved";
      review.push({
        slug: original.slug,
        kind: moved ? "identity" : "source",
        refreshFailed: !moved,
        title: original.name + " refresh failed",
        detail: error.message,
      });
      logStep("project " + original.slug + ": " + (process.env.CI ? "refresh failed" : error.message));
    }
  }
  await writeJsonIfChanged("projects", doc);
  logStep("projects: " + checked + " checked");
  return review;
}
