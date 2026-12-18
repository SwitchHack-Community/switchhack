import { projectSummary } from "../lib/play.mjs";
import { repository } from "../lib/repository.mjs";
import { esc, fmtNumber } from "../lib/ui.mjs";
import { STAR, avatar, headline } from "./parts.mjs";

const hosts = { github:["github.com","GitHub"], gitlab:["gitlab.com","GitLab"], forgejo:["git.magicbean.dev","Forgejo"] };
const safe = url => /^https:\/\//i.test(url || "") && URL.canParse(url) && !new URL(url).username;
const link = (url, label, cls = "") => `<a class="${cls}" href="${esc(url)}">${esc(label)} <span aria-hidden="true">↗</span></a>`;
const dateLabel = date => new Date(date).toLocaleDateString("en-US", {month:"short", day:"numeric", year:"numeric", timeZone:"UTC"});

export function projectPage({ changesSorted = [], icons, coverage, readmes, sourceChecks = new Map(), builtAt }, project) {
  const { slug, name, evidence = [], latest, momentum } = project;
  const ref = repository(project);
  const pinned = ref && project.repositoryIdentity?.provider === (ref.host === "github" ? "api.github.com" : hosts[ref.host][0]);
  const repo = pinned ? "https://" + hosts[ref.host][0] + "/" + ref.repo : null;
  const releaseBase = repo && repo + (ref.host === "gitlab" ? "/-/releases" : "/releases");
  const feed = repo ? (project.releaseFeed || []).filter(r => r.version !== "." && r.version !== "..") : [];
  const failed = coverage?.failedProjects?.includes(slug) ||
    (coverage?.coverage?.projects === "degraded" && !coverage.failedProjects?.length);
  const stale = builtAt && coverage?.attemptedAt && Date.parse(builtAt) - Date.parse(coverage.attemptedAt) > 2*3600000;
  const notice = project.repoStatus ? "The original repository is unavailable." :
    project.archived ? "The maintainers archived this repository." :
    failed || stale ? "Refresh delayed. Showing previously verified updates." :
    project.inactive ? "No repository activity reported in the last 180 days." : "";
  const sources = new Map();
  function cite(item) {
    if (!safe(item?.url)) return;
    const check = sourceChecks.get(item.url);
    if ([404,410].includes(check?.status)) return;
    const prior = sources.get(item.url);
    if (!prior || prior.observedOn < item.observedOn) sources.set(item.url, item);
  }
  evidence.forEach(cite);
  const readme = readmes?.[slug];
  if (repo && readme && !readme.failed && readme.id === project.repositoryIdentity.id &&
      readme.repo === ref.repo && readme.url?.startsWith(repo + "/")) {
    cite({url:readme.url, name:"Project README", observedOn:readme.observedOn});
  }
  if (repo) cite({url:repo, name:hosts[ref.host][1]});
  if (feed.length) cite({url:releaseBase,name:"Releases"});
  const rows = [];
  const add = (date, text, url, label) => {
    if (!date || !text || rows.some(r => r.date === date && r.text === text)) return;
    rows.push({date, text, url, label});
  };
  const tagUrl = tag => releaseBase + (ref.host === "gitlab" ? "/" : "/tag/") + encodeURIComponent(tag);
  for (const item of feed) {
    const title = (item.prerelease ? "Preview " : "Release ") + item.version;
    const text = title + (item.note ? " · " + item.note : "");
    add(item.publishedOn, text, tagUrl(item.version), "Release notes");
  }
  const thread = safe(project.repoUrl) && sources.has(project.repoUrl) ? project.repoUrl : null;
  if (project.watching && !project.upstream) {
    add(latest.publishedOn, "Community report · " + latest.version, thread, "Source thread");
  } else if (!feed.length && latest.publishedOn) {
    add(latest.publishedOn, "Last reported version · " + latest.version, repo || thread, "Source");
  }
  if (repo && momentum.lastCommit && (!feed.length || momentum.lastCommit.slice(0,10) > feed[0].publishedOn)) {
    add(momentum.lastCommit.slice(0,10), "Repository activity", repo, hosts[ref.host][1]);
  }
  for (const entry of changesSorted) {
    if (entry.type !== "project" || !entry.touches?.some(t => t.href === `/projects/${slug}/`)) continue;
    const item = headline(entry);
    if (!item) continue;
    const refs = entry.evidence || [];
    refs.forEach(cite);
    const source = refs.find(e => sources.has(e.url));
    add(entry.date, [item.title,item.detail].filter(Boolean).join(" · "), source?.url, "Source");
  }
  rows.sort((a,b) => b.date.localeCompare(a.date));
  const render = row => `<article><time datetime="${esc(row.date)}">${dateLabel(row.date)}</time><p>${esc(row.text)}</p>${row.url ? link(row.url,row.label) : ""}</article>`;
  const catalog = [...sources.values()].map(e => {
    const health = sourceChecks.get(e.url);
    const status = health && !health.ok ? "Check unavailable" :
      health?.checkedAt ? "Checked " + dateLabel(health.checkedAt) : "";
    return `<li>${link(e.url,e.name)}<small>${status || (e.observedOn ? "Observed " + dateLabel(e.observedOn) : "")}</small></li>`;
  }).join("");
  const chosen = feed.find(r => !r.prerelease) || feed[0];
  const download = !notice && chosen && tagUrl(chosen.version);
  const site = project.host === "website" && thread;
  const primary = project.repoStatus ? "/projects/" : site || download || repo || thread || "/projects/";
  const cta = primary === "/projects/" ? "See Scene" : site ? "Project website" : download ?
    ("Get " + name) : repo ? "Open repository" : "Source thread";
  const stars = Number.isSafeInteger(momentum.stars) ? STAR + fmtNumber(momentum.stars) : "";
  const description = slug === "eglantine" ?
    "Eglantine is a free, open-source emulator that lets you play Nintendo Switch 2 games on Windows, macOS and Linux." :
    projectSummary(project) || project.kind;
  const summary = description.length >= 188 ? description.split(/(?<=[.!?])\s/)[0] : description;
  const resources = [];
  if (readme && sources.has(readme.url)) resources.push(link(readme.url,"README"));
  if (repo) {
    resources.push(link(repo + (ref.host === "gitlab" ? "/-/issues" : "/issues"),"Issues"));
    if (feed.length) resources.push(link(releaseBase,"All releases"));
  }
  if (thread && thread !== primary && !project.repoStatus) resources.push(link(thread,"Source thread"));
  return `<div class="wrap software">
    <a class="previous" href="/projects/">← Back to Scene</a>
    <header class="intro">
      ${avatar(project,icons)}
      <h1>${esc(name)}</h1>
      <p>${esc(summary)}</p>
      ${notice ? `<p class="warning">${esc(notice)}</p>` : ""}
      ${!notice && coverage?.attemptedAt ? `<p hidden class="warning" data-project-check="${esc(coverage.attemptedAt)}">Refresh delayed. Showing previously verified updates.</p>` : ""}
      <div class="actions"><a class="primary" href="${esc(primary)}">${download && !site ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>' : ""}${esc(cta)}</a>
      ${repo && repo !== primary ? `<a class="secondary" href="${esc(repo)}">${hosts[ref.host][1]} ${stars}</a>` : ""}</div>
      ${download && !site && chosen.prerelease ? '<small class="preview-note">Experimental preview</small>' : ""}
    </header>
    <section class="updates"><h2>Updates</h2>
      <details id="sources"><summary>Sources (${sources.size})</summary><ul>${catalog || "<li>No verified links available.</li>"}</ul></details>
      ${rows.slice(0,2).map(render).join("") || "<p>No verified updates yet.</p>"}
      ${rows.length > 2 ? `<details class="older"><summary>Older updates</summary>${rows.slice(2).map(render).join("")}</details>` : ""}
    </section>
    ${resources.length ? `<nav class="resources" aria-label="Project resources">${resources.join("")}</nav>` : ""}
  </div>`;
}
