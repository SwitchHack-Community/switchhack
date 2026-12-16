import { esc } from "../lib/ui.mjs";
import { back, gameCard, headline, facts, row, shortName, sourceList, state } from "./parts.mjs";

/* --------------------------------------------------------------- index */

const filter = (value, label, count, on) =>
  `<button type="button" data-filter="${value}" aria-pressed="${on}">${label} <span>${count}</span></button>`;

export const gamesPage = ({ gamesSorted, imageFor }) => {
  const onSwitch = gamesSorted.filter((game) => game.switchLane.state === "yes").length;
  const onPc = gamesSorted.filter((game) => ["playable", "perfect"].includes(game.pcLane.state)).length;
  return `<div class="wrap page">
  <h1>Games</h1>
  <div class="tools">
    <input type="search" data-search placeholder="Search ${gamesSorted.length} games" aria-label="Search games" autocomplete="off" spellcheck="false">
    <div class="chips" role="group" aria-label="Show">
      ${filter("all", "All", gamesSorted.length, true)}${filter("switch", "Works on Switch 2", onSwitch, false)}${filter("pc", "Playable on PC", onPc, false)}
    </div>
  </div>
  <p class="sr" data-count aria-live="polite"></p>
  <div class="gg all">${gamesSorted.map((game) => gameCard(game, imageFor(game))).join("")}</div>
  <div class="none" data-none hidden><p>No games match. This site follows ${gamesSorted.length} games.</p><button class="btn" type="button" data-clear>Show all games</button></div>
</div>`;
};

/* ---------------------------------------------------------------- page */

const known = (value) => Boolean(value) && value !== "unknown";
const capital = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;


/* Refresh-written summaries open with the game's own name, which the page already shows. */
const switchSummary = (game) => {
  const lane = game.switchLane;
  if (lane.state === "unverified") return "No public source confirms this yet.";
  if (lane.state === "no" || lane.state === "partly") return lane.summary;
  return lane.summary.startsWith(`${game.name} is `) ? `Works with ${lane.method.replace(/ unknown$/, "")}.` : lane.summary;
};
const pcSummary = (game) => {
  const { state: value, summary } = game.pcLane;
  if (value === "unknown") return game.pcLane.pendingReview || game.pcLane.reported ? summary : "No public result yet.";
  return summary.startsWith(`${game.name} is `) ? capital(summary.slice(game.name.length + 4)) : summary;
};

/* Loader notes are often patch internals. Those stay behind the source link. */
const INTERNALS = /\b0[0-9a-fx]{6,}|\bNUP\b|\.py\b|@|thanks to|public source|^No persistence|ZBIC/i;
const switchNote = (lane) => (lane.notes && lane.notes.length < 140 && !INTERNALS.test(lane.notes) ? lane.notes : "");
const pcNote = (lane) => {
  const text = (lane.notes || "").replace(/\s*\(#[^)]*\)/g, "").trim();
  return text && !/[.!?]$/.test(text) ? `${text}.` : text;
};

const switchCard = (game) => {
  const lane = game.switchLane;
  const confirmed = lane.state !== "unverified";
  const note = confirmed && switchNote(lane);
  return `<section class="cd" aria-labelledby="switch-title">
    <h2 id="switch-title">On Switch 2</h2>
    <p class="sum">${esc(switchSummary(game))}</p>
    ${confirmed ? facts([
      ["Firmware", known(lane.firmware) ? lane.firmware : "Unknown"],
      known(lane.method) && ["Method", lane.method.replace(/ unknown$/, "")],
      ["Ban risk", known(lane.banRisk) ? capital(lane.banRisk) : "Unknown"],
      ["After a reboot", "You start again"],
    ]) : ""}
    ${note ? `<p class="note">${esc(note)}</p>` : ""}
    ${game.recipe.state === "draft" ? `<p class="note">Step-by-step guide not verified yet.</p>` : ""}
  </section>`;
};

const pcCard = (game) => {
  const lane = game.pcLane;
  if (lane.pendingReview) {
    return `<section class="cd" aria-labelledby="pc-title">
    <h2 id="pc-title">On PC</h2>
    <p class="sum">${esc(pcSummary(game))}</p>
  </section>`;
  }
  const tested = lane.state !== "unknown";
  const best = lane.best || {};
  const fps = /\d/.test(best.fps || "") && lane.reports >= 5;
  return `<section class="cd" aria-labelledby="pc-title">
    <h2 id="pc-title">On PC</h2>
    <p class="sum">${esc(pcSummary(game))}</p>
    ${tested && !lane.attributed ? facts([
      known(best.project) && ["Best build", `${best.project} ${best.build}`],
      ["Graphics card", known(best.gpu) ? best.gpu : "Unknown"],
      ["Frame rate", fps ? `${best.fps.replace("–", " to ")} fps` : "Unknown"],
      known(lane.confidence) && ["Confidence", `${capital(lane.confidence)}, ${lane.reports} reports`],
    ]) : ""}
    ${tested && pcNote(lane) ? `<p class="note">${esc(pcNote(lane))}</p>` : ""}
  </section>`;
};

export const gamePage = ({ changesSorted, imageFor }, game) => {
  const name = shortName(game.name);
  const path = `/games/${game.slug}/`;
  const news = changesSorted
    .filter((entry) => entry.touches?.some((touch) => touch.href === path))
    .map((entry) => ({ date: entry.date, ...headline(entry) }))
    .filter((item) => item.title);
  const meta = [`${game.publisher}, ${game.releasedOn.slice(0, 4)}`, name !== game.name && "Nintendo Switch 2 Edition"].filter(Boolean);
  const evidence = [...game.switchLane.evidence, ...game.pcLane.evidence, ...game.physical.evidence];
  return `<div class="wrap page">
  ${back("/games/", "All games")}
  <header class="gh1">
    <img src="${esc(imageFor(game))}" alt="" width="640" height="360">
    <div>
      <h1>${esc(name)}</h1>
      <p class="meta">${meta.map(esc).join(". ")}.</p>
      <ul class="vv"><li><span>On Switch 2</span>${state(game.switchLane.state)}</li><li><span>On PC</span>${state(game.pcLane.state)}</li></ul>
      <a class="btn" href="/#check">Check my firmware</a>
    </div>
  </header>
  <div class="two cards">${switchCard(game)}${pcCard(game)}</div>
${news.length ? `<section class="low" aria-labelledby="news-title"><h2 id="news-title">What changed</h2><ul class="ls">${news.map((item) => row(item.date, item.title, item.detail)).join("")}</ul></section>` : ""}
  <section class="low" id="sources" aria-labelledby="sources-title"><h2 id="sources-title">Sources</h2>${sourceList(evidence)}</section>
</div>`;
};
