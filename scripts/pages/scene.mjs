import { STAGE_LABELS, esc, fmtNumber } from "../lib/ui.mjs";
import { CONSOLE_STAGES, PC_KINDS, PC_STAGES, avatar, day, facts, headline, row, sourceList, track } from "./parts.mjs";
import { scenePulse } from "./pulse.mjs";

const isPc = (project) => PC_KINDS.has(project.kind);
const stageLabel = (project) => (isPc(project) ? PC_STAGES[project.score] : null) || STAGE_LABELS[project.stage];

/* Some projects tag a moving build instead of a number. */
const version = (project) => String(project.latest.version).replace(new RegExp(`^${project.slug}-`, "i"), "");

const bar = (score) => `<div class="bar" role="img" aria-label="${score} out of 100"><i style="width:${score}%"></i></div>`;

/* --------------------------------------------------------------- board */

const projectRow = (project, icons) => `<li><a class="pr" href="/projects/${esc(project.slug)}/">
  ${avatar(project, icons)}
  <span class="prn"><strong>${esc(project.name)}</strong><span>${esc(project.summary)}</span></span>
  <span class="prb">${bar(project.score)}<span>${esc(stageLabel(project))}</span></span>
  <span class="prs">${project.score}</span>
</a></li>`;

const board = (id, title, projects, icons) => `<section class="bd" aria-labelledby="${id}">
  <h2 id="${id}">${title}</h2>
  <ol>${projects.map((project) => projectRow(project, icons)).join("")}</ol>
</section>`;

export const scenePage = (ctx) => {
  const { projectsSorted, icons } = ctx;
  return `<div class="wrap page">
  <h1>Scene</h1>
  <p class="intro">Who is building what, ranked by how far it gets. <a href="/method/#scores">How scores work</a></p>
  ${board("pc", "On PC", projectsSorted.filter(isPc), icons)}
  ${board("console", "On the console", projectsSorted.filter((project) => !isPc(project)), icons)}
  ${scenePulse(ctx)}
</div>`;
};

/* ------------------------------------------------------------- project */

const list = (items) => `<ul class="dots">${items.map((item) => `<li>${esc(item[0].toUpperCase() + item.slice(1))}</li>`).join("")}</ul>`;

export const projectPage = ({ changesSorted, icons }, project) => {
  const path = `/projects/${project.slug}/`;
  const host = project.host === "gitlab" ? "GitLab" : project.host === "community" ? "Community" : "GitHub";
  const repo = project.repoUrl || (project.repo ? `https://${host.toLowerCase()}.com/${project.repo}` : "/projects/");
  const cta = project.repoStatus === "moved" ? "See the project list" : project.host === "community" ? "Open source thread" : `Open on ${host}`;
  const claims = (project.claims || []).map((claim) => claim.text);
  const release = { date: project.latest.publishedOn, title: `${project.name} ${version(project)} is out`, detail: "" };
  const news = [
    release,
    ...changesSorted
      .filter((entry) => entry.touches?.some((touch) => touch.href === path))
      .map((entry) => ({ date: entry.date, ...headline(entry) }))
      .filter((item) => item.title && item.date !== release.date),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return `<div class="wrap page">
  <header class="ph">
    ${avatar(project, icons)}
    <div><h1>${esc(project.name)}</h1><p class="meta">${esc(project.summary)}</p></div>
    <a class="btn" href="${esc(repo)}">${cta}</a>
  </header>
  <section class="panel" aria-label="Progress">
    <p class="big">${project.score}<small>/100</small></p>
    ${track([project], isPc(project) ? PC_STAGES : CONSOLE_STAGES, project.score, icons, { pins: false })}
  </section>
  <div class="two cards">
    <section class="cd"><h2>What it does</h2>${list(project.unlocks)}
      ${facts([
        ["Latest version", version(project)],
        [project.watching ? "Reported" : "Released", day(project.latest.publishedOn)],
        project.latest.downloads > 0 && ["Downloads", fmtNumber(project.latest.downloads)],
        [project.watching ? "Last seen" : "Last code change", day(project.momentum.lastCommit)],
      ])}
    </section>
    <section class="cd"><h2>Limits</h2>${list(project.blockers)}
      ${claims.length ? `<p class="note"><strong>Unconfirmed:</strong> ${esc(claims.join(" "))}</p>` : ""}
    </section>
  </div>
  <section class="low" aria-labelledby="news-title"><h2 id="news-title">Updates</h2><ul class="ls">${news.map((item) => row(item.date, item.title, item.detail)).join("")}</ul></section>
  <section class="low" id="sources" aria-labelledby="sources-title"><h2 id="sources-title">Sources</h2>${sourceList(project.evidence)}</section>
</div>`;
};
