import { esc, fmtDate } from "../lib/ui.mjs";
import { avatar, gameCard, headline, facts, row, shortName, sourceList, state } from "./parts.mjs";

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

const svg = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const arrow = svg("M5 12h14m-6-6 6 6-6 6");
const external = svg("M6 18 18 6M7 6h11v11");
const icon = (r,icons) => r.project ? avatar(r.project,icons) :
  `<span class="initial" aria-hidden="true">${esc(r.name.slice(0,2).toUpperCase())}</span>`;
const citation = f => `<div class="cite"><a href="${esc(f.url)}">${esc(f.source)} ${external}</a><span>${esc(f.date)}</span></div>`;

const method = (r,icons) => {
  const good = r.playable && r.fresh && !r.held;
  return `<article id="${esc(r.key)}" data-route="${esc(r.key)}">
  <div class="head">${icon(r,icons)}<div><h2>${good ? "Play on " : ""}${esc(r.name)}</h2><div class="platform">${r.platform} · ${esc(r.role)}</div></div>
  <span class="result${good ? "" : " pending"}">${good ? svg("M5 12l4 4L19 6") : ""}${esc(r.fresh || r.held ? r.label : "Last reported")}</span></div>
  <p class="desc">${esc(r.description)}</p>
  ${r.facts.map(f => `<div class="fact${f.warning ? " caution" : ""}">${svg(f.warning ? "M3 20h18L12 3 3 20z M12 10v3 M12 16.5v.1" : "M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6 M9 16h4")}<div><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p>${citation(f)}</div></div>`).join("")}
  <div class="end"><a href="${esc(r.href)}">${r.project ? "Explore "+esc(r.name) : "Developer repository"} ${arrow}</a>${r.github ? `<a href="${esc(r.github)}">Project on GitHub ${external}</a>` : ""}</div>
</article>`;
};

function choice(platform, routes, r, game, icons) {
  const pc = platform === "PC";
  const lane = pc ? game.pcLane : game.switchLane;
  const title = pc ? "PC" : "Switch 2 · Homebrew";
  if (r) return `<a class="choice" data-pick="${esc(r.key)}" href="#${esc(r.key)}">${icon(r,icons)}<div><em>${title}${pc ? " · "+esc(r.role) : ""}</em><strong>${esc(r.name)}</strong><p>${esc(r.reason)}</p></div>${svg("M6 10l6 6 6-6")}</a>`;
  const options = routes.filter(o => o.platform === platform);
  const tested = options.filter(o => o.fresh && !o.held);
  const donor = !pc && /donor game/i.test(lane.method);
  const label = donor ? "Donor title" : tested.length === 1 ? tested[0].label : options.length ? "No clear pick" : "Unverified";
  const detail = donor ? "Its use to start homebrew does not establish gameplay." :
    tested.length === 1 ? tested[0].name + " has a reported result. See the conditions below." :
    options.length ? "Compare the dated reports below. The evidence doesn’t establish a preferred setup." :
    lane.pendingReview ? "A player report is awaiting independent confirmation." :
    "No verified "+(pc ? "PC result for this console edition." : "homebrew setup for this edition.");
  return `<div class="choice"><div><em>${title}</em><strong>${esc(label)}</strong><p>${esc(detail)}</p></div></div>`;
}

export const gamePage = ({ changesSorted, imageFor, icons, play },game) => {
  const name = shortName(game.name);
  const { routes, picks, upcoming, coverage, related } = play.byGame.get(game.slug);
  const path = "/games/"+game.slug+"/";
  const news = changesSorted.filter(e => e.touches?.some(t => t.href === path))
    .map(e => ({ date:e.date,...headline(e) })).filter(e => e.title);
  const sw = game.switchLane;
  const evidence = [...sw.evidence,...game.pcLane.evidence,...game.physical.evidence];
  const physical = game.physical;
  const known = x => x && x !== "unknown";
  const details = [
    !upcoming && known(sw.firmware) && ["Recorded console firmware",sw.firmware],
    !upcoming && known(sw.banRisk) && ["Reported ban risk",sw.banRisk],
    known(physical.format) && ["Physical edition",physical.format === "complete" ? "Full game on card" : "Game-key card"],
    typeof physical.offline === "boolean" && ["Offline play",physical.offline ? "Reported" : "Requires a connection"]
  ].filter(Boolean);
  const store = game.slug === "mario-kart-world" ? "https://www.nintendo.com/us/store/products/mario-kart-world-switch-2/" : null;
  const intro = upcoming ? "This edition is listed for "+fmtDate(game.releasedOn)+". Compatibility recommendations wait for evidence from the released game." :
    /donor game/i.test(sw.method) ? "This title has been used to start homebrew. Its role as a donor is separate from its compatibility as a game." :
    routes.length ? "For the simplest setup, play your regular copy on its supported console. For PC or homebrew, compare the options below." :
    "We haven’t confirmed a way to run this edition on PC or through console homebrew. Check the available evidence below.";
  return `<div class="game-detail">
  <div class="banner${name.length > 22 ? " long" : ""}" style="--cover:url('${esc(encodeURI(imageFor(game)).replaceAll("'","%27"))}')">
   <a class="return" href="/games/">${svg("M20 12H4m7-7-7 7 7 7")} All games</a>
   <h1>${esc(name)}</h1>
   <p>${name !== game.name ? "Nintendo Switch 2 Edition" : "Switch 2 compatibility"} <span>·</span> ${esc(game.publisher)} <span>·</span> ${esc(fmtDate(game.releasedOn))}</p>
  </div>
  <section class="guide"><h2>Where should I play?</h2><p>${store && !upcoming ? `For the simplest setup, play <a href="${store}">your copy on Switch 2</a>. No extra software needed. For PC or homebrew, start here.` : esc(intro)}</p>
   ${upcoming ? "" : `<div class="choices">${["PC","Switch 2"].map(p => choice(p,routes,picks[p],game,icons)).join("")}</div>`}
   ${routes.length ? `<details class="catalog"><summary>How we chose these options</summary><p>We compare PC and console separately. Recent agreement across player reports and tests with specific versions carry the most weight. Reports from different sources can flag a problem with a build. These picks reflect the evidence available for each setup. They don’t guarantee performance on your device.</p>${coverage.length ? `<p>Recent discussion coverage is limited for ${esc(coverage.join(", "))}. A missing report does not count as a successful test.</p>` : ""}<a href="/method/#recommendations">Read the selection rules ${arrow}</a></details>` : ""}
  </section>
  ${routes.length ? `<div class="layout"><aside><div class="way"><h2>Ways to play</h2><nav aria-label="Jump to a project">${routes.map((r,i) =>
    `<a href="#${esc(r.key)}"${i ? "" : ' aria-current="location"'}>${icon(r,icons)}<span>${esc(r.name)}<small>${r.platform} · ${esc(r.role)}</small></span>${arrow}</a>`).join("")}</nav></div>
    <div class="sidefoot">Results apply to the listed setups. A new release alone doesn’t confirm compatibility.<br><a href="/#check">Check my firmware ${arrow}</a></div></aside>
    <div>${routes.map(r => method(r,icons)).join("")}</div></div>` : ""}
  <section class="context"><h2>Game details</h2>${details.length ? facts(details) : ""}
    ${related.map(r => `<p id="${esc(r.key)}">${esc(r.label)} · <a href="/projects/${esc(r.key)}/">${esc(r.name)} ${arrow}</a></p>`).join("")}
    <p><a href="/#check">Check my firmware ${arrow}</a></p></section>
  ${news.length ? `<section class="low" aria-labelledby="news-title"><h2 id="news-title">What changed</h2><ul class="ls">${news.map(item => row(item.date,item.title,item.detail)).join("")}</ul></section>` : ""}
  ${evidence.length ? `<section class="low" id="sources" aria-labelledby="sources-title"><h2 id="sources-title">Sources</h2>${sourceList(evidence)}</section>` : ""}
</div>`;
};
