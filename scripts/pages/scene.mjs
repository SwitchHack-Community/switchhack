import { projectSummary } from "../lib/play.mjs";
import { repository } from "../lib/repository.mjs";
import { esc, fmtNumber } from "../lib/ui.mjs";
import { STAR, CONSOLE_STAGES, PC_KINDS, PC_STAGES, avatar, back, day, facts, headline, row, sourceList, track } from "./parts.mjs";
import { communityRooms } from "./pulse.mjs";

const isPc = (project) => PC_KINDS.has(project.kind);

/* Some projects tag a moving build instead of a number. */
const version = (project) => String(project.latest.version).replace(new RegExp(`^${project.slug}-`, "i"), "") + (project.latest.prerelease ? " (preview)" : "");

/* Community-watch entries use labels like "Release" or "Public" instead of a version. */
const reportVersion = (project) => {
  const value = version(project);
  return /^(release|public|entrypoint|build)$/i.test(value) ? "" : ` ${value}`;
};

// Keep the ten original cells. A quarter spans two and a half cells.
const levels = ["Unverified", "In development", "Experimental", "Working with limits", "Working reliably"];
export const blocks = (project) => {
  const level = project.readiness?.quarters ?? 0;
  const fill = level * 2.5;
  return `<span class="blk" role="img" title="${levels[level]}" aria-label="${levels[level]}">${Array.from({ length: 10 }, (_, i) =>
    `<i${i >= fill ? "" : i + 1 <= fill ? ' class="on"' : ' class="on half"'}></i>`).join("")}</span>`;
};

const starCount = (project) => {
  const count = project.momentum.stars;
  return Number.isInteger(count) && count >= 0 && repository(project) ? count : null;
};

export const byStars = (a, b) =>
  (starCount(b) ?? -1) - (starCount(a) ?? -1) || a.name.localeCompare(b.name);

export const stars = (project) => {
  const host = { github: "GitHub", gitlab: "GitLab", forgejo: "git.magicbean.dev" }[repository(project)?.host];
  const count = starCount(project);
  const known = count !== null;
  const label = known ? `${fmtNumber(count)} stars on ${host}` : "Repository stars unavailable";
  const number = known ? new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(count).toLowerCase() : "—";
  return `<b title="${esc(label)}" aria-label="${esc(label)}">${STAR}${number}</b>`;
};

/* ---------------------------------------------------------- activity */

/**
 * Releases, code pushes, community reports and hand-written project updates,
 * newest first. A written update replaces the bare release line for the same
 * project and day.
 */
const activity = (projects, changesSorted) => {
  const bySlug = new Map(projects.map((project) => [project.slug, project]));
  const events = [];
  for (const project of projects) {
    if (project.watching && !project.upstream) {
      events.push({
        date: project.latest.publishedOn.slice(0, 10),
        project,
        text: `reported${reportVersion(project)}`,
        detail: "Community report — not a verified release",
        kind: "Report",
      });
      continue;
    }
    events.push({ date: project.latest.publishedOn.slice(0, 10), project, text: `released ${version(project)}`, kind: "Release" });
    events.push({ date: project.momentum.lastCommit.slice(0, 10), project, text: project.host === "gitlab" ? "repository activity" : "pushed new code", kind: "Code" });
  }
  for (const entry of changesSorted) {
    const project = entry.type === "project" && bySlug.get(entry.touches?.[0]?.href?.split("/")[2]);
    const item = project && headline(entry);
    if (!item) continue;
    const text = item.title.startsWith(project.name) ? item.title.slice(project.name.length).trim() : item.title;
    const same = events.findIndex((event) => event.project === project && event.date === entry.date && event.kind === "Release");
    if (same >= 0) events.splice(same, 1);
    events.push({ date: entry.date, project, text, detail: item.detail, kind: "Release" });
  }
  return events.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      ({ Release: 0, Report: 1, Code: 2 }[a.kind] ?? 3) - ({ Release: 0, Report: 1, Code: 2 }[b.kind] ?? 3) ||
      a.project.name.localeCompare(b.project.name)
  );
};

/* ---------------------------------------------------------- downloads */

const shiftDay = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

/**
 * The project downloaded most over the last seven days of the daily counts.
 * Only count a new release's total if it first appeared inside this interval.
 * Null until the history reaches back a full week.
 * The pill picks by this week's downloads but shows the release's total.
 */
const topThisWeek = (history, projects) => {
  const dates = Object.keys(history?.days || {}).sort();
  const from = dates.length && dates.filter((date) => date <= shiftDay(dates.at(-1), -7)).at(-1);
  if (!from) return null;
  const span = dates.filter((date) => date >= from);
  const totals = projects.map((project) => {
    let total = 0;
    for (let i = 1; i < span.length; i += 1) {
      const before = history.days[span[i - 1]][project.slug];
      const after = history.days[span[i]][project.slug];
      if (!after) continue;
      if (before && before.version === after.version &&
          (!before.releaseId || !after.releaseId || before.releaseId === after.releaseId)) {
        total += Math.max(0, after.downloads - before.downloads);
      } else if (after.publishedOn > span[i - 1] && after.publishedOn <= span[i]) {
        total += after.downloads;
      }
    }
    return { project, total };
  });
  const top = totals.sort((a, b) => b.total - a.total)[0];
  return top?.total > 0 ? top.project : null;
};

/* Until a week of counts exists: the release from the last seven days with the most downloads. */
const topNewRelease = (projects) => {
  const newest = new Date().toISOString().slice(0, 10);
  const top = projects
    .filter((project) => project.latest.publishedOn.slice(0, 10) > shiftDay(newest, -7) && project.latest.downloads > 0)
    .sort((a, b) => b.latest.downloads - a.latest.downloads)[0];
  return top || null;
};

const when = (date) => `<time datetime="${esc(date)}" data-day>${day(date)}</time>`;

const eventRow = (event, icons) => {
  const kindClass = event.kind === "Code" ? " code" : event.kind === "Report" ? " report" : "";
  return `<li><a class="ev" href="/projects/${esc(event.project.slug)}/">
  ${avatar(event.project, icons)}
  <span><strong>${esc(event.project.name)}</strong> ${esc(event.text)}${event.detail ? `<small>${esc(event.detail)}</small>` : ""}</span>
  <b class="evk${kindClass}">${event.kind}</b>
</a></li>`;
};

const standing = (title, projects, icons) =>
  projects.length
    ? `<h3>${title}</h3><ol>${projects.slice().sort(byStars)
        .map(
          (project) => `<li><a href="/projects/${esc(project.slug)}/">${avatar(project, icons)}<span><strong>${esc(project.name)}</strong>${blocks(project)}</span>${stars(project)}</a></li>`
        )
        .join("")}</ol>`
    : "";

export const scenePage = (ctx) => {
  const { projectsSorted, changesSorted, downloads, icons } = ctx;
  const events = activity(projectsSorted, changesSorted).slice(0, 24);
  const days = [...new Set(events.map((event) => event.date))];
  const hot = topThisWeek(downloads, projectsSorted) || topNewRelease(projectsSorted);
  const established = projectsSorted.filter((project) => !project.watching);
  return `<section class="sb" aria-labelledby="scene-title">
  <video class="sba" autoplay muted loop playsinline poster="/assets/hero/hacker-night.jpg" aria-hidden="true"><source src="/assets/hero/hacker-night.mp4" type="video/mp4"></video>
  <div class="wrap"><div class="sbt">
    <h1 id="scene-title">Scene</h1>
    <p class="sbi">What the scene shipped lately, and where each project stands.</p>
    ${hot ? `<a class="lt" href="/projects/${esc(hot.slug)}/"><i aria-hidden="true"></i><span class="ltk">Hot</span><span><strong>${esc(hot.name)}</strong> ${fmtNumber(hot.latest.downloads)} downloads</span></a>` : ""}
  </div></div>
</section>
<div class="wrap act">
  <section class="feed" aria-label="Recent activity">
    ${days.map((date) => `<div class="fd"><h2>${when(date)}</h2><ul>${events.filter((event) => event.date === date).map((event) => eventRow(event, icons)).join("")}</ul></div>`).join("")}
  </section>
  <aside class="stand" aria-labelledby="standings-title">
    <h2 id="standings-title">Standings</h2>
    ${standing("On PC", established.filter(isPc), icons)}
    ${standing("On the console", established.filter((project) => !isPc(project)), icons)}
    ${standing("Watching", projectsSorted.filter((project) => project.watching), icons)}
    <a class="hs" href="/method/#scores">How scores work</a>
  </aside>
</div>
${communityRooms(ctx)}`;
};

/* ------------------------------------------------------------- project */

const list = (items) => `<ul class="dots">${items.map((item) => `<li>${esc(item[0].toUpperCase() + item.slice(1))}</li>`).join("")}</ul>`;

export const projectPage = ({ changesSorted, icons, play }, project) => {
  const results = play.byProject.get(project.slug) || [];
  const path = `/projects/${project.slug}/`;
  const ref = repository(project);
  const direct = project.host === "community" && ref?.host === "github" &&
    project.repositoryIdentity?.provider === "api.github.com" && !project.repoStatus;
  const host = project.host === "gitlab" ? "GitLab" : project.host === "community" ? "Community" : project.host === "website" ? "Website" : "GitHub";
  const repo = direct ? "https://github.com/" + ref.repo : project.repoUrl || (project.repo ? `https://${host.toLowerCase()}.com/${project.repo}` : "/projects/");
  const cta =
    project.repoStatus === "moved"
      ? "See the project list"
      : direct ? "Open on GitHub"
      : project.host === "community"
        ? "Open source thread"
        : project.host === "website"
          ? "Open website"
          : `Open on ${host}`;
  const blockers = project.slug === "lichii" ? ["Results vary by build, hardware and game version", "A community result does not certify the newest build"] : project.blockers.filter(text => !direct || text !== "Community-reported; no repo or release page captured");
  const claims = (project.claims || []).map((claim) => claim.text);
  const released = Boolean(!project.repoStatus && (project.latest.releaseId || project.latest.url || project.upstream?.releaseId));
  const release = { date: project.latest.publishedOn, title: `${project.name} ${version(project)}`, detail: "Release" };
  const news = [
    ...(released ? [release] : []),
    ...changesSorted
      .filter((entry) => entry.touches?.some((touch) => touch.href === path))
      .map((entry) => ({ date: entry.date, ...headline(entry) }))
      .filter((item) => item.title && (!released || item.date !== release.date)),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return `<div class="wrap page">
  ${back("/projects/", "Scene")}
  <header class="ph">
    ${avatar(project, icons)}
    <div><h1>${esc(project.name)}</h1><p class="meta">${esc(projectSummary(project))}</p></div>
    <a class="btn" href="${esc(repo)}">${cta}</a>
  </header>
  ${results.length ? `<section class="low" id="games"><h2>Games tracked by SwitchHack</h2>
    <ul class="game-results">${results.map(({game,route}) => `<li><a href="/games/${esc(game.slug)}/#${esc(route.key)}"><strong>${esc(game.name)}</strong>
      <span>${esc(route.fresh || route.held ? route.label : "Last reported")} · ${esc(route.platform)}${route.builds.length === 1 ? " · "+esc(route.builds[0]) : ""} →</span></a></li>`).join("")}</ul>
  </section>` : ""}
  <section class="panel" aria-label="Progress">
    <p class="big">${project.score}<small>/100</small></p>
    ${track([project], isPc(project) ? PC_STAGES : CONSOLE_STAGES, project.score, icons, { pins: false })}
  </section>
  <div class="two cards">
    <section class="cd"><h2>What it does</h2>${list(project.slug === "lichii" ? ["Switch 2 emulation on PC", "Compatibility reports by build and hardware"] : project.unlocks)}
      ${facts([
        ["Latest version", version(project)],
        [released ? "Released" : "Reported", day(project.latest.publishedOn)],
        project.latest.downloads > 0 && ["Downloads", fmtNumber(project.latest.downloads)],
        [project.watching ? "Last seen" : "Last code change", day(project.momentum.lastCommit)],
      ])}
    </section>
    <section class="cd"><h2>Limits</h2>${list(blockers)}
      ${claims.length ? `<p class="note"><strong>Unconfirmed:</strong> ${esc(claims.join(" "))}</p>` : ""}
    </section>
  </div>
  ${news.length ? `<section class="low" aria-labelledby="news-title"><h2 id="news-title">Updates</h2><ul class="ls">${news.map((item) => row(item.date, item.title, item.detail)).join("")}</ul></section>` : ""}
  <section class="low" id="sources" aria-labelledby="sources-title"><h2 id="sources-title">Sources</h2>${sourceList(project.evidence)}</section>
</div>`;
};
