import { STAGE_LABELS, STAGE_ORDER, esc, fmtNumber } from "../lib/ui.mjs";
import { REPO_URL } from "../lib/frame.mjs";
import { CONSOLE_STAGES, LABELS, MILESTONES, PC_KINDS, PC_STAGES, day, gameCard, headline, row, state, track } from "./parts.mjs";
import { pulseBand } from "./pulse.mjs";

/* ---------------------------------------------------------------- hero */

const GITHUB_MARK = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>`;
const DISCORD_MARK = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.545 2.907a13.2 13.2 0 0 0-3.257-1.011.05.05 0 0 0-.052.025c-.141.25-.297.577-.406.833a12.2 12.2 0 0 0-3.658 0 8 8 0 0 0-.412-.833.05.05 0 0 0-.052-.025c-1.125.194-2.22.534-3.257 1.011a.04.04 0 0 0-.021.018C.356 6.024-.213 9.047.066 12.032q.003.022.021.037a13.3 13.3 0 0 0 3.995 2.02.05.05 0 0 0 .056-.019q.463-.63.818-1.329a.05.05 0 0 0-.01-.059l-.018-.011a9 9 0 0 1-1.248-.595.05.05 0 0 1-.02-.066l.015-.019q.127-.095.248-.195a.05.05 0 0 1 .051-.007c2.619 1.196 5.454 1.196 8.041 0a.05.05 0 0 1 .053.007q.121.1.248.195a.05.05 0 0 1-.004.085 8 8 0 0 1-1.249.594.05.05 0 0 0-.03.03.05.05 0 0 0 .003.041c.24.465.515.909.817 1.329a.05.05 0 0 0 .056.019 13.2 13.2 0 0 0 4.001-2.02.05.05 0 0 0 .021-.037c.334-3.451-.559-6.449-2.366-9.106a.03.03 0 0 0-.02-.019m-8.198 7.307c-.789 0-1.438-.724-1.438-1.612s.637-1.613 1.438-1.613c.807 0 1.45.73 1.438 1.613 0 .888-.637 1.612-1.438 1.612m5.316 0c-.788 0-1.438-.724-1.438-1.612s.637-1.613 1.438-1.613c.807 0 1.451.73 1.438 1.613 0 .888-.631 1.612-1.438 1.612"/></svg>`;
const STAR = `<svg class="star" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 .9l2.1 4.5 4.9.6-3.6 3.4 1 4.9L8 11.9l-4.4 2.4 1-4.9L1 6l4.9-.6z"/></svg>`;

/*
 * The Discord pill appears once site.json has a "discord" invite link. `npm run dev`
 * previews it and a sample visitor count; a normal build never shows a made-up number.
 */
const pills = ({ site, preview }) => {
  const discord = site.discord || (preview ? "#" : "");
  return `<div class="pills">
  ${preview ? `<span class="pl live"><i></i>1,014 watching now</span>` : ""}
  <a class="pl gp" href="${REPO_URL}">${GITHUB_MARK}<span>Star on GitHub</span>${STAR}</a>
  ${discord ? `<a class="pl dc" href="${esc(discord)}">${DISCORD_MARK}<span>Follow on Discord</span></a>` : ""}
</div>`;
};

/* The hero card follows the pulse when one exists. The hand-picked news item
   moves into "More news" instead of disappearing. A matched project links to
   its official site and shows its logo when one is available. */
const heroStory = ({ news, pulse, projectsSorted = [], icons = new Set() }) => {
  const lead = pulse?.lead;
  const sample = lead?.sample;
  if (sample) {
    const project =
      lead.match?.type === "project" ? projectsSorted.find((item) => item.slug === lead.match.slug) : null;
    const href = project?.website || project?.repoUrl || sample.url;
    const logo = project && icons.has(project.slug) ? `/assets/projects/${esc(project.slug)}.png` : null;
    return `<a class="nw" href="${esc(href)}">
      <span class="nwh">Scene pulse<time datetime="${esc(sample.date)}">${day(sample.date)}</time></span>
      ${
        logo
          ? `<img class="nw-logo" src="${logo}" alt="${esc(project.name)} logo" width="512" height="288">`
          : `<span class="nw-art" aria-hidden="true"><b>${fmtNumber(lead.mentions)}</b><span>posts</span></span>`
      }
      <strong>${esc(sample.title)}</strong>
      <span class="nwp">${esc(sample.where)} · ${fmtNumber(sample.score)} upvotes · ${fmtNumber(sample.comments)} comments</span>
    </a>`;
  }
  return `<a class="nw" href="${esc(news.href)}">
      <span class="nwh">Latest news<time datetime="${esc(news.date)}">${day(news.date)}</time></span>
      <img src="${esc(news.image)}" alt="" width="640" height="360">
      <strong>${esc(news.title)}</strong>
      <span class="nwp">${esc(news.note)}</span>
    </a>`;
};

const hero = ({ site, answer, news, pulse, preview, projectsSorted, icons }) => {
  const scene = pulse?.lead?.name ? ` · <a href="#pulse">Scene: ${esc(pulse.lead.name)}</a>` : "";
  return `<section class="hero" aria-labelledby="home-h1">
  <video class="art" autoplay muted loop playsinline poster="/assets/hero/desk.jpg" aria-hidden="true"><source src="/assets/hero/desk.mp4" type="video/mp4"></video>
  <div class="hg">
    <div>
      ${pills({ site, preview })}
      <h1 id="home-h1">Is the Switch&nbsp;2 hacked yet? <em>${esc(LABELS[answer.state] || answer.state)}.</em></h1>
      <p class="lead">${esc(answer.headline)}</p>
      <p class="upd">Updated ${day(answer.checkedAt)} from <a href="/method/#sources">${answer.evidence.length} sources</a>${scene}</p>
    </div>
    ${heroStory({ news, pulse, projectsSorted, icons })}
  </div>
</section>`;
};

/* ------------------------------------------------------------ progress */

const trackHead = (title, score, facts) => `<div class="pt">
  <div><h2>${title}</h2><p class="big">${score}<small>/100</small></p></div>
  <dl>${facts.map(([term, value]) => `<div><dt>${esc(term)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>
</div>`;

const progress = ({ projectsSorted, icons }) => {
  /* Community-watch entries have a page and a pulse but no scored progress yet. */
  const ranked = projectsSorted.filter((project) => !project.watching);
  const pc = ranked.filter((project) => PC_KINDS.has(project.kind));
  const console_ = ranked.filter((project) => !PC_KINDS.has(project.kind));
  const pcLead = pc[0];
  const consoleLead = console_[0];
  const rough = (pcLead.blockers || []).find((text) => !/console/i.test(text));
  const next = STAGE_ORDER[STAGE_ORDER.indexOf(consoleLead.stage) + 1];
  return `<section class="wrap prog" id="scene" aria-label="Scene progress">
    ${trackHead("On PC", pcLead.score, [["Leading", pcLead.name], ...(rough ? [["Still rough", rough]] : [])])}
    ${track(pc, PC_STAGES, pcLead.score, icons)}
    <div class="second">
      ${trackHead("On the console", consoleLead.score, [["Working now", STAGE_LABELS[consoleLead.stage]], ...(next ? [["Next milestone", MILESTONES[next]]] : [])])}
      ${track(console_, CONSOLE_STAGES, consoleLead.score, icons)}
    </div>
    <p class="more"><a href="/projects/">See all ${projectsSorted.length} projects</a></p>
  </section>`;
};

/* ------------------------------------------------------------ firmware */

const firmwareResult = (release, selected) => `<div data-res="${esc(release.version)}"${selected ? "" : " hidden"}>
  <p class="rv">${state(release.state)}<strong>${esc(release.summary)}</strong></p>
  <dl>
    <div><dt>What works</dt><dd>${esc(release.works)}</dd></div>
    <div><dt>What you need</dt><dd>${esc(release.needs)}</dd></div>
    <div><dt>Risk</dt><dd>${esc(release.risk)}</dd></div>
    <div><dt>If you update</dt><dd>${esc(release.breaksOnUpdate)}</dd></div>
  </dl>
</div>`;

const firmwarePicker = ({ firmware, answer }) => {
  const chosen = answer.bestFirmware;
  const key = (value, label) => `<button type="button" data-fw="${esc(value)}" aria-pressed="${value === chosen}">${esc(label)}</button>`;
  return `<section class="wrap sec fwc" id="check" aria-labelledby="check-title">
    <div class="fwa"><img src="/assets/hero/cafe-night.jpg" alt="" width="1280" height="680" loading="lazy"></div>
    <div class="pick">
      <h2 id="check-title">Which firmware are you on?</h2>
      <div class="seg" role="group" aria-labelledby="check-title">${firmware.map((release) => key(release.version, release.version)).join("")}${key("not-sure", "Not sure")}</div>
      <div class="res" aria-live="polite">
        ${firmware.map((release) => firmwareResult(release, release.version === chosen)).join("")}
        <div data-res="not-sure" hidden>
          <p class="rv"><strong>Find the number first, and don’t update yet.</strong></p>
          <dl>
            <div><dt>Step 1</dt><dd>Open Settings, then System.</dd></div>
            <div><dt>Step 2</dt><dd>Open System Update, then System Information.</dd></div>
            <div><dt>Step 3</dt><dd>Read the version. It looks like 23.x.x. Menu names can differ by region.</dd></div>
            <div><dt>Why wait to update</dt><dd>An update can close the ${esc(chosen)} path.</dd></div>
          </dl>
        </div>
      </div>
    </div>
  </section>`;
};

/* --------------------------------------------------------------- games */

const gamesBand = ({ gamesSorted, imageFor }) => `<section class="wrap sec" id="games" aria-labelledby="games-title">
  <div class="sh"><h2 id="games-title">Does this game work?</h2><a href="/games/">All ${gamesSorted.length} games</a></div>
  <div class="gg">${gamesSorted.slice(0, 8).map((game) => gameCard(game, imageFor(game))).join("")}</div>
</section>`;

/* ------------------------------------------------------- bans and news */

const banDetail = (event) => {
  const known = [
    event.firmware !== "unknown" && `Firmware ${event.firmware}`,
    event.code !== "unknown" && `error ${event.code}`,
  ].filter(Boolean).join(", ");
  return [known && `${known[0].toUpperCase()}${known.slice(1)}.`, event.notes].filter(Boolean).join(" ");
};

/* Order within one day. Types not listed here are never shown as news. */
const NEWS_ORDER = ["firmware", "game", "project", "physical"];

const moreNews = ({ changesSorted, news, pulse }) => {
  const items = changesSorted
    .filter((entry) => NEWS_ORDER.includes(entry.type) && !(entry.type === "game" && entry.date === news.date && entry.touches?.[0]?.href === news.href))
    .sort((a, b) => b.date.localeCompare(a.date) || NEWS_ORDER.indexOf(a.type) - NEWS_ORDER.indexOf(b.type))
    .map((entry) => ({ date: entry.date, ...headline(entry) }))
    .filter((item) => item.title);
  /* The hero now shows the pulse. Keep the hand-picked story visible here. */
  if (pulse?.lead?.sample && !items.some((item) => item.title === news.title)) {
    items.push({ date: news.date, title: news.title, detail: news.note, href: news.href });
    items.sort((a, b) => b.date.localeCompare(a.date) || NEWS_ORDER.indexOf(a.type) - NEWS_ORDER.indexOf(b.type));
  }
  return items.slice(0, 5);
};

const bansAndNews = (ctx) => {
  /* Individual account bans are noise; store or software bans are news. */
  const notable = ctx.bansSorted.filter((event) => (event.target || "account") !== "account").slice(0, 4);
  const individual = ctx.bansSorted.filter((event) => (event.target || "account") === "account").length;
  const latest = ctx.bansSorted[0]?.date || "2026-01-01";
  const bansList = notable.length
    ? notable.map((event) => row(event.date, event.summary.replace(/\.$/, ""), banDetail(event))).join("")
    : row(latest, "No software or store bans", `${individual} individual account report${individual === 1 ? "" : "s"} in the ledger.`);
  return `<div class="wrap sec two">
  <section id="bans" aria-labelledby="bans-title">
    <div class="sh"><h2 id="bans-title">Are people getting banned?</h2></div>
    <ul class="ls">${bansList}</ul>
  </section>
  <section id="changes" aria-labelledby="news-title">
    <div class="sh"><h2 id="news-title">More news</h2></div>
    <ul class="ls">${moreNews(ctx).map((item) => row(item.date, item.title, item.detail, item.href)).join("")}</ul>
  </section>
</div>`;
};

export const homePage = (ctx) => [hero, progress, pulseBand, firmwarePicker, gamesBand, bansAndNews].map((part) => part(ctx)).join("\n");
