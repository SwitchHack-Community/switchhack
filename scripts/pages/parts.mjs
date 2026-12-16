import { STAGE_LABELS, STAGE_ORDER, STAGE_SCORES, esc } from "../lib/ui.mjs";
import { REPO_URL } from "../lib/frame.mjs";

/* "6 Dec" */
export const day = (value) => {
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00Z`);
  return `${date.getUTCDate()} ${date.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}`;
};

export const LABELS = {
  yes: "Yes", partly: "Partly", no: "No", wait: "Wait", unverified: "Unverified", unknown: "Unknown",
  perfect: "Perfect", playable: "Playable", ingame: "In-game", intro: "Intro only", loads: "Loads", nothing: "Nothing yet",
};

export const STATE_TONE = {
  yes: "yes", perfect: "yes", playable: "yes",
  partly: "partly", ingame: "partly", intro: "partly", loads: "partly",
  no: "no", nothing: "no", wait: "wait", unverified: "unv", unknown: "unk",
};

export const state = (value) => `<span class="st ${STATE_TONE[value] || "unk"}">${esc(LABELS[value] || value)}</span>`;

/** Long store titles repeat the console name. The edition goes in the meta line instead. */
export const shortName = (name) => name.replace(/ [-–] Nintendo Switch 2 Edition$/, "");

export const CORRECTION_URL = `${REPO_URL}/issues/new`;

/* ------------------------------------------------------------ progress */

export const PC_KINDS = new Set(["emulation", "recomp"]);
export const PC_STAGES = { 10: "Proof", 25: "Early", 55: "Runs games", 100: "Daily driver" };
export const CONSOLE_STAGES = Object.fromEntries(
  STAGE_ORDER.filter((stage) => STAGE_SCORES[stage] > 0).map((stage) => [STAGE_SCORES[stage], STAGE_LABELS[stage]])
);
export const MILESTONES = {
  proof: "A first proof",
  entry: "A public way in",
  homebrew: "Running homebrew",
  backups: "Loading backups",
  persistence: "Surviving a reboot",
  coldboot: "Starting from power-off",
  daily: "Everyday use",
};

export const STAR = `<svg class="star" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 .9l2.1 4.5 4.9.6-3.6 3.4 1 4.9L8 11.9l-4.4 2.4 1-4.9L1 6l4.9-.6z"/></svg>`;

export const avatar = (project, icons) =>
  icons.has(project.slug)
    ? `<img class="av" src="/assets/projects/${esc(icons.get(project.slug))}" alt="" width="34" height="34">`
    : `<span class="av av-i" aria-hidden="true">${esc(project.name.slice(0, 2))}</span>`;

export const track = (projects, stages, score, icons, { pins: showPins = true } = {}) => {
  const byScore = new Map();
  for (const project of projects) byScore.set(project.score, [...(byScore.get(project.score) || []), project]);
  const rows = Math.max(...[...byScore.values()].map((list) => list.length));
  /* Longest name on top, so stacked labels never run into the next pin. */
  const pins = [...byScore]
    .map(
      ([at, list]) => `<li class="pin${at === 100 ? " end" : ""}" style="left:${at}%">${[...list]
        .sort((a, b) => b.name.length - a.name.length)
        .map((project) => `<a class="pinp" href="/projects/${esc(project.slug)}/">${avatar(project, icons)}<b>${esc(project.name)}</b></a>`)
        .join("")}</li>`
    )
    .join("");
  const ticks = Object.entries(stages)
    .map(([at, label]) => {
      const names = [+at <= score && "done", +at === score && "now", +at === 100 && "end"].filter(Boolean).join(" ");
      return `<li${names ? ` class="${names}"` : ""} style="left:${at}%">${esc(label)}</li>`;
    })
    .join("");
  return `<div class="track" style="--rows:${rows}">
    ${showPins ? `<ul class="pins">${pins}</ul>` : ""}
    <div class="bar" role="img" aria-label="${score} out of 100"><i style="width:${score}%"></i></div>
    <ol class="ticks" aria-hidden="true">${ticks}</ol>
  </div>`;
};

/* ----------------------------------------------------- dated headlines */

export const row = (date, title, detail, href) => `<li><time datetime="${esc(date)}">${day(date)}</time><div>
  <strong>${href ? `<a href="${esc(href)}">${esc(title)}</a>` : esc(title)}</strong>${detail ? `<p>${esc(detail)}</p>` : ""}
</div></li>`;

const PC_HEADLINES = {
  perfect: "now runs perfectly on PC",
  playable: "is now playable on PC",
  ingame: "now gets in-game on PC",
  intro: "now reaches its intro on PC",
  loads: "now loads on PC",
};
const SWITCH_HEADLINES = { yes: "now works on Switch 2", partly: "now partly works on Switch 2", no: "no longer works on Switch 2" };
const FORMAT_HEADLINES = {
  "key-card": "is a key card, not a full cartridge",
  complete: "has the full game on the cartridge",
  "download-required": "needs a download to play",
};

/**
 * Turn one change-log entry into a plain headline, or null when it is housekeeping.
 * Automatic project entries are skipped: their date is when the refresh noticed a
 * release, not when it came out.
 */
export const headline = (entry) => {
  const href = entry.touches?.[0]?.href;
  if (entry.type === "firmware" && /^Firmware [\d.]+ added$/.test(entry.title)) {
    return { title: entry.title, detail: entry.diff, href: "/#check" };
  }
  const lane = /^(.+) (PC|Switch) lane is now (\S+)$/.exec(entry.title);
  if (lane) {
    const verb = (lane[2] === "PC" ? PC_HEADLINES : SWITCH_HEADLINES)[lane[3]];
    const build = / on (\S+) (\S+)\.$/.exec(entry.diff);
    return verb ? { title: `${lane[1]} ${verb}`, detail: build ? `${build[1]} build ${build[2]}` : "", href } : null;
  }
  const format = /^(.+) physical format corrected$/.exec(entry.title);
  if (format) {
    const verb = FORMAT_HEADLINES[/→ ([a-z-]+)\.$/.exec(entry.diff)?.[1]];
    return verb ? { title: `${format[1]} ${verb}`, detail: "", href } : null;
  }
  if (entry.type === "ban" || /→|\badded$/.test(`${entry.diff} ${entry.title}`)) return null;
  return { title: entry.title, detail: entry.diff, href };
};


/* ------------------------------------------------------- shared blocks */

export const gameCard = (game, image) => `<a class="g" href="/games/${esc(game.slug)}/" data-game="${esc([game.name, ...(game.aliases || [])].join(" ").toLowerCase())}" data-switch="${esc(game.switchLane.state)}" data-pc="${esc(game.pcLane.state)}">
  <img src="${esc(image)}" alt="" width="640" height="360" loading="lazy">
  <h3>${esc(shortName(game.name))}</h3>
  <p><span>Switch 2 ${state(game.switchLane.state)}</span><span>PC ${state(game.pcLane.state)}</span></p>
</a>`;

/** One dated link per source. The same page cited twice is listed once. */
export const sourceList = (evidence) => {
  const byUrl = new Map();
  for (const item of evidence) {
    const seen = byUrl.get(item.url);
    if (!seen || seen.observedOn < item.observedOn) byUrl.set(item.url, item);
  }
  return `<ul class="src">${[...byUrl.values()]
    .map((item) => `<li><a href="${esc(item.url)}">${esc(item.name)}</a><time datetime="${esc(item.observedOn)}">${day(item.observedOn)}</time></li>`)
    .join("")}</ul>`;
};

export const facts = (rows) =>
  `<dl class="kv">${rows.filter(Boolean).map(([term, value]) => `<div><dt>${esc(term)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>`;

/* Detail pages lead back to the list they came from. */
export const back = (href, label) =>
  `<a class="back" href="${href}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg>${label}</a>`;
