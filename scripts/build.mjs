import { mkdir, readFile, rm, writeFile, cp, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  esc,
  fmtDate,
  fmtDateTime,
  fmtDayMonth,
  fmtNumber,
  fmtYear,
  humanAge,
  hoursBetween,
  seedTag,
  icon,
  stateTag,
  formatTag,
  stageTag,
  typeTag,
  evidenceDrawer,
  sourceGroups,
  meter,
  checkedLine,
  layout,
  breadcrumb,
  projectTile,
  gameRow,
  changeItem,
  banMini,
  ledgerRow,
  sectionHead,
  sourceNote,
  sha,
  STATE_WORDS,
  GAME_LABELS,
  FORMAT_LABELS,
  KIND_LABELS,
  STAGE_ORDER,
  STAGE_SCORES,
  STAGE_LABELS,
  STAGE_NOTES,
  BAN_KIND_LABELS,
  BAN_STATE_LABELS,
  BAN_SCOPE_LABELS,
} from "./lib/ui.mjs";

/* -------------------------------------------------------------------------
   Paths and data
   ------------------------------------------------------------------------- */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = join(ROOT, "data");
const DIST = join(ROOT, "dist");
const ASSETS = join(ROOT, "assets");

const readJson = async (name) => JSON.parse(await readFile(join(DATA_DIR, `${name}.json`), "utf8"));
const [site, answer, firmwareDoc, projectsDoc, gamesDoc, buildsDoc, bansDoc, changesDoc, sourcesDoc, physicalDoc, featuredDoc, redirectsDoc, communityDoc] = await Promise.all([
  readJson("site"),
  readJson("answer"),
  readJson("firmware"),
  readJson("projects"),
  readJson("games"),
  readJson("builds"),
  readJson("bans"),
  readJson("changes"),
  readJson("sources"),
  readJson("physical"),
  readJson("featured").catch(() => ({ games: [] })),
  readJson("redirects").catch(() => []),
  readJson("community").catch(() => ({ games: [], feed: [] })),
]);

const firmware = firmwareDoc.releases || [];
const projects = projectsDoc.projects || [];
const featuredGames = featuredDoc.games || [];
const featuredSlugs = new Set(featuredGames.map((game) => game.slug));
const allGames = gamesDoc.games || [];
const games = allGames.filter((game) => featuredSlugs.has(game.slug));
const imageBySlug = new Map(featuredGames.map((game) => [game.slug, game.image]));
const builds = buildsDoc.builds || [];
const bans = bansDoc.events || [];
const allChanges = changesDoc.entries || [];
const isFeaturedHref = (href) => !String(href || "").startsWith("/games/") || featuredSlugs.has(String(href).split("/")[2]);
const changes = allChanges.filter((entry) => (entry.touches || []).every((touch) => isFeaturedHref(touch.href)));
const physicalTitles = physicalDoc.titles || [];
const redirects = Array.isArray(redirectsDoc) ? redirectsDoc : [];
const communityGames = communityDoc.games || [];
const communityBySlug = new Map(communityGames.map((entry) => [entry.slug, entry]));

/* -------------------------------------------------------------------------
   Deterministic order
   ------------------------------------------------------------------------- */

const time = (value) => new Date(value).getTime();

const projectsSorted = [...projects].sort(
  (a, b) => b.score - a.score || time(b.momentum.lastCommit) - time(a.momentum.lastCommit) || a.name.localeCompare(b.name)
);
const gamesSorted = [...games].sort((a, b) => {
  const order = new Map(featuredGames.map((game, index) => [game.slug, index]));
  return (order.get(a.slug) ?? 999) - (order.get(b.slug) ?? 999) || a.name.localeCompare(b.name);
});
const changesSorted = [...changes].sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
const bansSorted = [...bans].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

const epoch = process.env.SOURCE_DATE_EPOCH ? Number(process.env.SOURCE_DATE_EPOCH) * 1000 : Date.now();
const builtAt = new Date(epoch).toISOString().replace(/\.\d{3}Z$/, "Z");
const lastUpdated = [answer.checkedAt, gamesDoc.updatedAt, projectsDoc.updatedAt, changesDoc.updatedAt, bansDoc.updatedAt]
  .filter(Boolean)
  .sort()
  .at(-1) || answer.checkedAt;

const cssSource = await readFile(join(ASSETS, "css", "signal.css"), "utf8");
const jsSource = await readFile(join(ASSETS, "js", "signal.js"), "utf8");
const cssPlaceholder = "__S2_CSS__";
const cssFile = cssPlaceholder;
const jsFile = `signal.${sha(jsSource)}.js`;

const ctx = {
  site,
  answer,
  firmwareDoc,
  projectsDoc,
  gamesDoc,
  buildsDoc,
  bansDoc,
  changesDoc,
  sources: sourcesDoc,
  firmware,
  projects,
  projectsSorted,
  games,
  gamesSorted,
  builds,
  bans,
  bansSorted,
  changes,
  changesSorted,
  builtAt,
  lastUpdated,
  builtLabel: site.seed ? "Seed build — not live" : "Production build",
  cssFile,
  jsFile,
};

const gameBySlug = new Map(games.map((game) => [game.slug, game]));
const projectBySlug = new Map(projects.map((project) => [project.slug, project]));
const imageFor = (game) => imageBySlug.get(game.slug) || "";

const uniqueEvidence = (list) => {
  const seen = new Set();
  return (list || []).filter((item) => {
    if (!item) return false;
    const key = `${item.tier}|${item.url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const gameEvidence = (game) =>
  uniqueEvidence([...(game.switchLane.evidence || []), ...(game.pcLane.evidence || []), ...(game.physical.evidence || [])]);

const changesTouching = (href) => changesSorted.filter((entry) => (entry.touches || []).some((touch) => touch.href === href));

const findProjectByName = (name) => projects.find((project) => project.name.toLowerCase() === String(name || "").toLowerCase());

/* -------------------------------------------------------------------------
   Output helpers
   ------------------------------------------------------------------------- */

const pages = [];
const pageOutputs = [];

const writePage = async (route, html) => {
  pageOutputs.push({ route, html });
  pages.push(route);
};

const writePageFile = async (route, html) => {
  const relative = route === "/" ? "index.html" : `${route.replace(/^\//, "")}index.html`;
  const file = join(DIST, relative);
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, html, "utf8");
};

const writeDist = async (route, content) => {
  const file = join(DIST, route.replace(/^\//, ""));
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, content, "utf8");
};

/* -------------------------------------------------------------------------
   Reusable answer panels
   ------------------------------------------------------------------------- */

const boolWord = (value) => (value ? "Yes" : "No");

const firmwarePanel = (release, options = {}) => {
  const { version, state, summary, works, needs, risk, persistence, coldboot, breaksOnUpdate, evidence } = release;
  const isDefault = options.default || false;
  const updateLabel = options.updateLabel || "What changes if I update?";
  const headingId = `fw-title-${version.replace(/\./g, "-")}`;
  const howHref = version === "23.0.1" ? "/projects/kaihen/" : "/projects/";
  const howLabel = version === "23.0.1" ? "How this path works" : "What the scene is trying";
  return `<div class="fw-panel" data-fw-panel="${esc(version)}"${isDefault ? "" : " hidden"} aria-labelledby="${esc(headingId)}">
    <div class="result-head">
      ${stateTag(state)}
      <h3 class="result-title" id="${esc(headingId)}">${esc(summary)}</h3>
    </div>
    <p class="result-summary">${esc(works)}</p>
    <dl class="result-grid">
      <div class="result-cell"><dt>Works</dt><dd>${esc(works)}</dd></div>
      <div class="result-cell"><dt>Needs</dt><dd>${esc(needs)}</dd></div>
      <div class="result-cell"><dt>Survives reboot</dt><dd>${persistence ? "Yes" : "No — reboot clears it"}</dd></div>
      <div class="result-cell"><dt>Coldboot</dt><dd>${coldboot ? "Yes" : "No — needs a first boot"}</dd></div>
      <div class="result-cell"><dt>Risk</dt><dd>${esc(risk)}</dd></div>
      <div class="result-cell"><dt>Entry</dt><dd>${esc(release.entry)} + ${esc(release.homebrew)}</dd></div>
    </dl>
    <p class="update-note"><strong>${esc(updateLabel)}</strong> ${esc(breaksOnUpdate)}</p>
    <div class="result-foot">
      <span class="result-evidence">${checkedLine(answer.checkedAt, ctx, { freshnessHours: answer.freshnessHours })}</span>
      <a class="lane-how" href="${howHref}">${esc(howLabel)} ${icon("arrow", 13)}</a>
    </div>
    ${evidenceDrawer(evidence, { label: "Evidence" })}
  </div>`;
};

const notSurePanel = (options = {}) => `<div class="fw-panel" data-fw-panel="not-sure"${options.default ? "" : " hidden"}>
  <div class="result-head">
    <span class="state-tag is-unknown">Unknown</span>
    <h3 class="result-title">Find the version first.</h3>
  </div>
  <p class="result-summary">Open the system menu and read the number. Do not update until you have written it down: an update can close the 23.0.1 path.</p>
  <ol class="not-sure-steps">
    <li>Open <strong>Settings</strong>, then <strong>System</strong>.</li>
    <li>Open <strong>System Update</strong>, then <strong>System Information</strong>.</li>
    <li>Read the version. It looks like <code>23.x.x</code>. Compare it with the three choices above.</li>
  </ol>
  <p class="update-note">Nintendo’s menu labels can differ by region. Match the number, not the label.</p>
  <div class="result-foot">
    <span class="result-evidence">${checkedLine(answer.checkedAt, ctx, { freshnessHours: answer.freshnessHours })}</span>
    <a class="lane-how" href="#check">Back to the choices ${icon("arrow", 13)}</a>
  </div>
</div>`;

const firmwareGroup = (options = {}) => {
  const mode = options.mode || "hash";
  const defaultValue = options.defaultValue || firmware[0]?.version || "23.0.1";
  const large = options.large ? " fw-choices--large" : "";
  return `<div class="fw-group" data-fw-group data-fw-mode="${esc(mode)}">
    <div class="fw-choices${large}" role="group" aria-label="Firmware version">
      ${firmware
        .map(
          (release) => `<button class="fw-key${options.large ? " fw-choice-large" : ""}" type="button" data-fw="${esc(release.version)}" aria-pressed="${release.version === defaultValue ? "true" : "false"}" tabindex="${release.version === defaultValue ? "0" : "-1"}">
            <span class="${options.large ? "fw-name" : ""}">${esc(release.version)}</span>
            <span class="${options.large ? "fw-word" : "fw-note"}">${esc(STATE_WORDS[release.state] || release.state)}</span>
          </button>`
        )
        .join("")}
      <button class="fw-key${options.large ? " fw-choice-large" : ""}" type="button" data-fw="not-sure" aria-pressed="false" tabindex="-1">
        <span class="${options.large ? "fw-name" : ""}">Not sure</span>
        <span class="${options.large ? "fw-word" : "fw-note"}">Find it</span>
      </button>
    </div>
    <div class="quick-result" data-fw-result aria-live="polite"${options.focusable ? ' tabindex="-1"' : ""}>
      ${firmware.map((release) => firmwarePanel(release, { default: release.version === defaultValue })).join("")}
      ${notSurePanel({ default: defaultValue === "not-sure" })}
    </div>
  </div>`;
};

/* -------------------------------------------------------------------------
   Home
   ------------------------------------------------------------------------- */

const topProjects = projectsSorted.slice(0, 5);
const homeChanges = changesSorted.slice(0, 8);
const latestBans = bansSorted.slice(0, 2);
const activeBans = bans.filter((event) => event.state === "active").length;
const leadProject = projectsSorted.find((project) => project.slug === "kaihen") || topProjects[0];
const popularGames = featuredGames
  .slice(0, 8)
  .map((item) => gameBySlug.get(item.slug))
  .filter(Boolean);

const homeBody = `<div class="page-shell">
  <section class="hero-verdict" aria-labelledby="home-h1">
    <div class="console-art" aria-hidden="true">
      <div class="art-grid"></div>
      <div class="art-glow"></div>
      <div class="art-scan"></div>
      <svg class="art-orbits" viewBox="0 0 600 600" fill="none">
        <circle cx="420" cy="300" r="86" stroke="currentColor" stroke-opacity=".14"/>
        <circle cx="420" cy="300" r="166" stroke="currentColor" stroke-opacity=".1" stroke-dasharray="2 7"/>
        <circle cx="420" cy="300" r="246" stroke="currentColor" stroke-opacity=".07"/>
        <circle cx="420" cy="134" r="4" fill="var(--accent)"/>
        <circle cx="420" cy="134" r="13" fill="var(--accent)" fill-opacity=".14"/>
        <path d="M420 54v492" stroke="currentColor" stroke-opacity=".05"/>
        <path d="M174 300h492" stroke="currentColor" stroke-opacity=".05"/>
      </svg>
      <span class="art-coord">39.9°N / 125.7°E</span>
      <span class="art-corner">Signal console</span>
    </div>
    <div class="verdict-copy">
      <div class="social-row">
        <span class="social-pill watching-pill" data-watching-pill title="Online in the r/switch2hacks Discord" hidden><span class="live-dot" aria-hidden="true"></span><span data-watching-count>Watching now</span></span>
        <a class="social-pill star-pill" href="https://github.com/SwitchHack-Community/switchhack" target="_blank" rel="noopener">${icon("star", 14)} <span>Star on GitHub</span> <span class="social-count" data-github-stars hidden></span></a>
        <a class="social-pill" href="https://discord.com/invite/switch2hacks" target="_blank" rel="noopener">Join Discord</a>
      </div>
      <h1 id="home-h1">Is the Switch 2 hacked yet?</h1>
      <p class="answer-word tone-${esc(answer.state)}">${esc(answer.label)}</p>
      <p class="catch-line">${esc(answer.headline)}<span class="catch-sub">${esc(answer.catch)}</span></p>
      <p class="proof-line">
        <span class="live-dot" aria-hidden="true"></span>
        Updated ${esc(humanAge(lastUpdated, builtAt))}
        <span class="dot-mid" aria-hidden="true"></span>
        <a href="#answer-evidence">${answer.evidence.length} evidence links</a>
      </p>
      <div class="action-row">
        <a class="button button-primary" href="#check">${icon("console", 17)} Check my console</a>
        <a class="button button-secondary" href="/projects/">See what works ${icon("arrow", 17)}</a>
      </div>
      <nav class="answer-index" aria-label="Answers at a glance">
        <a class="answer-index-item" href="#check">
          <span class="ai-label">My console</span>
          <span class="ai-value">${esc(answer.bestFirmware)} = yes</span>
        </a>
        <a class="answer-index-item" href="/projects/">
          <span class="ai-label">Scene progress</span>
          <span class="ai-value">${esc(leadProject ? `${leadProject.name} · ${leadProject.score}/100` : "8 projects")}</span>
        </a>
        <a class="answer-index-item" href="#bans">
          <span class="ai-label">Bans</span>
          <span class="ai-value">${esc(activeBans ? `${activeBans} active report${activeBans === 1 ? "" : "s"}` : "No active wave")}</span>
        </a>
        <a class="answer-index-item" href="/games/">
          <span class="ai-label">Games</span>
          <span class="ai-value">${games.length} tracked</span>
        </a>
      </nav>
    </div>
    <aside class="signal-panel" aria-label="Quick facts">
      <div class="signal-panel-head">
        <span class="signal-channel"><span class="live-dot" aria-hidden="true"></span>Live readout</span>
        <span class="mono-meta">CH 02</span>
      </div>
      <svg class="signal-wave" viewBox="0 0 280 54" preserveAspectRatio="none" aria-hidden="true">
        <polyline points="0,27 20,27 28,12 36,42 44,20 52,27 76,27 84,6 92,48 100,27 124,27 132,17 140,36 148,24 156,27 184,27 192,9 200,45 208,27 240,27 250,21 260,31 280,27" fill="none" stroke="currentColor" stroke-width="1.5"/>
      </svg>
      <div class="fact-cell">
        <span class="fact-label">Best firmware</span>
        <span class="fact-value is-accent">${esc(answer.facts.bestFirmware)}</span>
      </div>
      <div class="fact-cell">
        <span class="fact-label">Survives reboot?</span>
        <span class="fact-value">${esc(answer.facts.persistence)}</span>
      </div>
      <div class="fact-cell">
        <span class="fact-label">Donor game needed?</span>
        <span class="fact-value">${esc(answer.facts.donorGame)}</span>
      </div>
      ${evidenceDrawer(answer.evidence, { label: "Evidence", id: "answer-evidence" })}
      <div class="signal-foot">
        <span>Signal lock</span>
        <span class="signal-bars" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></span>
      </div>
    </aside>
  </section>

  <section class="quick-check" id="check" aria-labelledby="quick-check-title">
    <div class="quick-check-head">
      <h2 id="quick-check-title">Which firmware are you on?</h2>
    </div>
    ${firmwareGroup({ mode: "hash", defaultValue: "23.0.1" })}
  </section>

  <section class="page-band" id="scene" aria-labelledby="scene-title">
    ${sectionHead(
      "",
      `<span id="scene-title">Scene</span>`,
      "",
      `<a class="band-link" href="/projects/">All 8 projects ${icon("arrow", 15)}</a>`
    )}
    <div class="project-grid project-grid--preview">
      ${topProjects.map((project) => projectTile(project, ctx)).join("")}
    </div>
  </section>

  <section class="page-band" id="bans" aria-labelledby="bans-title">
    ${sectionHead(
      "",
      `<span id="bans-title">Bans</span>`,
      "",
      ""
    )}
    ${
      latestBans.length
        ? `<div class="ban-strip">${latestBans.map((event) => banMini(event, ctx)).join("")}</div>`
        : `<div class="empty-slab">${icon("shield")}<h3>No active waves recorded</h3><p>Last checked ${esc(fmtDate(answer.checkedAt))}.</p></div>`
    }
    <p class="source-note" style="border-top:0;margin-top:10px">Community reports. ${esc(fmtNumber(bans.length))} events in the ledger. Last updated ${esc(fmtDate(answer.checkedAt))}.</p>
  </section>

  <section class="page-band" id="games" aria-labelledby="search-title">
    ${sectionHead(
      "",
      `<span id="search-title">Games</span>`,
      "",
      `<a class="band-link" href="/games/">All ${games.length} games ${icon("arrow", 15)}</a>`
    )}
    <div class="search-shell">
      <label class="visually-hidden" for="home-game-search">Search games</label>
      <div class="search-box">
        ${icon("search", 18)}
        <input class="search-input search-input--large" id="home-game-search" type="search" placeholder="Search a game…" autocomplete="off" spellcheck="false" data-game-search role="combobox" aria-haspopup="listbox" aria-controls="home-game-results" aria-expanded="false" aria-autocomplete="list">
      </div>
      <div class="popular-row">
        <span class="popular-label">Popular</span>
        ${popularGames.map((game) => `<a class="popular-key" href="/games/${esc(game.slug)}/">${esc(game.name)}</a>`).join("")}
      </div>
      <p class="search-status" data-search-status aria-live="polite"></p>
      <div class="search-results" id="home-game-results" data-game-results role="listbox" aria-label="Game results" hidden></div>
      <noscript><p class="search-status">JavaScript is off. The popular links above still open each game page.</p></noscript>
    </div>
  </section>

  <section class="page-band" id="changes" aria-labelledby="changes-title">
    ${sectionHead(
      "",
      `<span id="changes-title">Recent changes</span>`,
      "",
      ""
    )}
    <div class="change-list">
      ${homeChanges.map((entry) => changeItem(entry, ctx)).join("")}
    </div>
  </section>

  <section class="page-band" aria-labelledby="method-title">
    <div class="method-note">
      <div>
        <h2 class="band-title" id="method-title">Every answer is dated and sourced.</h2>
        <p class="band-intro">No files are hosted. No claim is presented without a date and a source. When two sources disagree, both stay on the page.</p>
        <div class="action-row">
          <a class="button button-primary" href="/method/">Read the method</a>
        </div>
      </div>
      <div class="tier-list">
        ${Object.entries(sourcesDoc.tiers)
          .sort((a, b) => Number(a[0]) - Number(b[0]))
          .slice(0, 4)
          .map(
            ([tier, text]) => `<div class="tier-item"><span class="tier-badge t${esc(tier)}">T${esc(tier)}</span><p><strong>${tier === "0" ? "Primary" : tier === "1" ? "Project docs" : "Community"}</strong>${esc(text)}</p></div>`
          )
          .join("")}
      </div>
    </div>
  </section>
</div>`;

const homeHtml = layout(ctx, {
  title: "S2 Signal — Is the Switch 2 hacked yet?",
  description: `A dated answer to “Is the Switch 2 hacked yet?”. Current state: ${answer.label} Best firmware ${answer.bestFirmware}. Updated ${fmtDate(lastUpdated)} with ${answer.evidence.length} sources.`,
  path: "/",
  body: homeBody,
  jsonLd: {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: site.name,
    url: `${site.origin}/`,
    description: site.description,
    publisher: { "@type": "Organization", name: site.name, url: `${site.origin}/` },
  },
});

/* -------------------------------------------------------------------------
   Games index
   ------------------------------------------------------------------------- */

const years = [...new Set(games.map((game) => fmtYear(game.releasedOn)))].sort((a, b) => Number(b) - Number(a));
const physicalFormats = ["complete", "key-card", "download-required", "unknown"];
const pcStates = ["perfect", "playable", "ingame", "intro", "loads", "nothing", "unknown"];

const filterKey = (group, value, label, pressed = false) =>
  `<button class="rail-key" type="button" data-filter="${esc(group)}" data-value="${esc(value)}" aria-pressed="${pressed ? "true" : "false"}">${esc(label)}</button>`;

const gameCard = (game, index = 0) => {
  const image = imageFor(game);
  return `<a class="game-card" href="/games/${esc(game.slug)}/" data-game-row
    data-name="${esc(game.name)}"
    data-aliases="${esc((game.aliases || []).join(" "))}"
    data-switch="${esc(game.switchLane.state)}"
    data-pc="${esc(game.pcLane.state)}"
    data-physical="${esc(game.physical.format)}"
    data-year="${esc(fmtYear(game.releasedOn))}"
    data-sales="${esc(game.sales || 0)}"
    data-checked="${esc(game.checkedAt)}">
    <span class="game-card-art">
      ${image ? `<img src="${esc(image)}" alt="" loading="${index < 8 ? "eager" : "lazy"}" decoding="async" referrerpolicy="no-referrer">` : `<span class="game-card-fallback">${esc(game.name.slice(0, 1))}</span>`}
      <span class="game-card-tags">${stateTag(game.switchLane.state, "answer")}</span>
    </span>
    <span class="game-card-body">
      <span class="game-card-title">${esc(game.name)}</span>
      <span class="game-card-meta">${esc(fmtYear(game.releasedOn))} · ${esc(game.publisher)}</span>
      <span class="game-card-lanes">
        <span class="game-lane"><span class="cell-label">Switch 2</span>${stateTag(game.switchLane.state, "answer")}</span>
        <span class="game-lane"><span class="cell-label">PC</span>${stateTag(game.pcLane.state, "game")}</span>
      </span>
    </span>
  </a>`;
};

const gamesIndexBody = `<div class="page-shell">
  <header class="index-hero">
    <h1 class="page-title">Games</h1>
    <div class="index-meta">
      <span class="mono-meta">${games.length} tracked</span>
      <span class="meta-row"><span class="sep"></span>Updated ${esc(humanAge(answer.checkedAt, builtAt))}</span>
    </div>
  </header>
  <div class="index-body" data-games-index>
    <div class="filter-rail" role="search" aria-label="Filter games">
      <div class="rail-search-row">
        <div class="search-box">
          ${icon("search", 18)}
          <label class="visually-hidden" for="games-search">Search games</label>
          <input class="search-input" id="games-search" type="search" placeholder="Search games" autocomplete="off" spellcheck="false" data-games-search>
        </div>
        <button class="filters-toggle" type="button" data-filters-toggle aria-expanded="false" aria-controls="games-filter-body">
          ${icon("filter", 15)} Filters <span class="count-bubble" data-filter-count hidden>0</span>
        </button>
      </div>
      <div class="rail-body" id="games-filter-body">
        <div class="rail-group">
          <span class="rail-label">Switch 2</span>
          <div class="rail-keys">
            ${filterKey("switch", "all", "All", true)}
            ${filterKey("switch", "yes", "Yes")}
            ${filterKey("switch", "partly", "Partly")}
            ${filterKey("switch", "unverified", "Unverified")}
          </div>
        </div>
        <div class="rail-group">
          <span class="rail-label">PC</span>
          <div class="rail-keys">
            ${filterKey("pc", "all", "All", true)}
            ${["perfect", "playable", "ingame", "intro", "unknown"].map((state) => filterKey("pc", state, GAME_LABELS[state])).join("")}
          </div>
        </div>
      </div>
      <div class="rail-meta">
        <span class="result-count" data-games-count>Showing <strong>${games.length}</strong> games</span>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <label class="visually-hidden" for="games-sort">Sort games</label>
          <select class="order-select" id="games-sort" data-games-sort>
            <option value="popular">Popular</option>
            <option value="name">Name</option>
          </select>
        </div>
      </div>
    </div>

    <div class="game-grid" data-game-table data-view="cards">
      <h2 class="visually-hidden">Games</h2>
      ${gamesSorted.map((game, index) => gameCard(game, index)).join("")}
    </div>

    <div class="empty-slab" data-games-empty hidden>
      ${icon("search")}
      <h3>No games match those filters.</h3>
      <p data-empty-query>Try a shorter title or clear the filters.</p>
      <button class="button button-secondary" type="button" data-clear-games>Clear filters</button>
    </div>

    <p class="game-index-foot">Unknown stays unknown. Updated ${esc(fmtDate(answer.checkedAt))}.</p>
    ${sourceNote(ctx)}
  </div>
</div>`;

const gamesIndexHtml = layout(ctx, {
  title: "Games — Switch 2 and PC answers | S2 Signal",
  description: `Switch 2 and PC answers for ${games.length} games, with a dated source on each. Unknown stays unknown.`,
  path: "/games/",
  body: gamesIndexBody,
  jsonLd: {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Switch 2 game compatibility",
    numberOfItems: games.length,
    itemListElement: gamesSorted.slice(0, 100).map((game, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: game.name,
      url: `${site.origin}/games/${game.slug}/`,
    })),
  },
});

/* -------------------------------------------------------------------------
   Game pages
   ------------------------------------------------------------------------- */

const lanePanel = (game, lane, ctx) => {
  if (lane === "switch") {
    const data = game.switchLane;
    const how = data.state === "yes" || data.state === "partly";
    return `<article class="lane-panel" aria-labelledby="switch-lane-title">
      <div class="lane-top">
        <span class="lane-kicker">On Switch</span>
        ${stateTag(data.state)}
      </div>
      <h2 class="lane-headline" id="switch-lane-title">${esc(data.summary)}</h2>
      <p class="lane-summary">${esc(data.notes)}</p>
      <dl class="lane-facts">
        <div class="lane-fact"><dt>Firmware</dt><dd><strong>${esc(data.firmware)}</strong></dd></div>
        <div class="lane-fact"><dt>Method</dt><dd>${esc(data.method)}</dd></div>
        <div class="lane-fact"><dt>Ban risk</dt><dd>${esc(data.banRisk)}</dd></div>
        <div class="lane-fact"><dt>Persistence</dt><dd>No — reboot clears it</dd></div>
      </dl>
      <div class="lane-foot">
        ${checkedLine(game.checkedAt, ctx, { freshnessHours: answer.freshnessHours })}
        <a class="lane-how" href="#switch-recipe">${how ? "How to play on Switch" : "Recipe status"} ${icon("arrow", 13)}</a>
      </div>
      ${evidenceDrawer(data.evidence, { label: "Switch evidence" })}
    </article>`;
  }
  const data = game.pcLane;
  const how = data.state === "playable" || data.state === "perfect";
  const enoughReports = Number(data.reports) >= 5;
  return `<article class="lane-panel is-pc" aria-labelledby="pc-lane-title">
    <div class="lane-top">
      <span class="lane-kicker">On PC</span>
      ${stateTag(data.state, "game")}
    </div>
    <h2 class="lane-headline" id="pc-lane-title">${esc(data.summary)}</h2>
    <p class="lane-summary">${esc(data.notes)}</p>
    <dl class="lane-facts">
      <div class="lane-fact"><dt>Best build</dt><dd>${data.best.project ? `<strong>${esc(data.best.project)}</strong> ${esc(data.best.build)}` : "Unknown"}</dd></div>
      <div class="lane-fact"><dt>GPU</dt><dd>${esc(data.best.gpu || "Unknown")}</dd></div>
      <div class="lane-fact"><dt>FPS band</dt><dd>${enoughReports ? esc(data.best.fps || "Unknown") : "Withheld — fewer than 5 reports"}</dd></div>
      <div class="lane-fact"><dt>Confidence</dt><dd>${esc(data.confidence)} · ${esc(fmtNumber(data.reports))} reports</dd></div>
    </dl>
    <div class="lane-foot">
      ${checkedLine(game.checkedAt, ctx, { freshnessHours: answer.freshnessHours })}
      <a class="lane-how" href="#pc-recipe">${how ? "How to play on PC" : "Recipe status"} ${icon("arrow", 13)}</a>
    </div>
    ${evidenceDrawer(data.evidence, { label: "PC evidence" })}
  </article>`;
};

const recipePanel = (game, lane) => {
  const isSwitch = lane === "switch";
  const data = isSwitch ? game.switchLane : game.pcLane;
  const best = game.pcLane.best || {};
  const pcProject = best.project ? findProjectByName(best.project) : null;
  const link = isSwitch ? "/projects/kaihen/" : pcProject ? `/projects/${pcProject.slug}/` : "/projects/";
  const linkLabel = isSwitch ? "Closest project: kaiHEN" : pcProject ? `Closest project: ${pcProject.name}` : "Scene board";
  const stateValue = isSwitch ? data.state : data.state;
  const noLane = stateValue === "unknown" && !isSwitch;
  const prereqs = isSwitch
    ? [
        data.firmware ? `Firmware ${data.firmware}` : "Firmware unknown",
        data.method || "Method unknown",
        "Donor game",
        "PC",
      ]
    : [
        best.project ? `${best.project} ${best.build || ""}`.trim() : "Build unknown",
        best.gpu || "GPU unknown",
        enoughReportsFor(game) ? `FPS ${best.fps || "unknown"}` : "FPS not reported",
        `${fmtNumber(game.pcLane.reports)} reports`,
      ];
  const known = isSwitch
    ? [
        `Start from firmware ${data.firmware}. A later update can close the path.`,
        `Use ${data.method}. The first boot also needs a PC.`,
        `Expect a donor game requirement and no persistence.`,
        `Checked ${fmtDate(game.checkedAt)}. Public steps are still being verified.`,
      ]
    : [
        `Use ${best.project || "the current public build"}${best.build ? ` build ${best.build}` : ""}.`,
        `Reported GPU tier: ${best.gpu || "unknown"}.`,
        `Reported band: ${enoughReportsFor(game) ? best.fps || "unknown" : "withheld (fewer than 5 reports)"}.`,
        `Checked ${fmtDate(game.checkedAt)}. Public steps are still being verified.`,
      ];
  const copyText = `${isSwitch ? "Switch" : "PC"} — ${game.name}\n${known.join("\n")}`;
  return `<article class="recipe-panel${isSwitch ? "" : " is-pc"}" id="${isSwitch ? "switch" : "pc"}-recipe">
    <div class="lane-top">
      <span class="lane-kicker">${isSwitch ? "On Switch" : "On PC"}</span>
      ${stateTag(isSwitch ? data.state : data.state, isSwitch ? "answer" : "game")}
    </div>
    <h3 class="block-title">${isSwitch ? "Switch recipe" : "PC recipe"}</h3>
    <div class="recipe-status">
      <span class="state-tag is-${noLane ? "unknown" : "unverified"}">${noLane ? "No lane" : "Draft"}</span>
      <span class="mono-meta">${noLane ? "Not tracked on PC" : "Recipe being verified"}</span>
    </div>
    <p class="lane-summary">${esc(isSwitch ? game.recipe.switch : game.recipe.pc)}</p>
    <div class="recipe-prereq">${prereqs.map((item) => `<span>${esc(item)}</span>`).join("")}</div>
    <ol class="recipe-steps" id="${isSwitch ? "switch" : "pc"}-recipe-text">
      ${known.map((item) => `<li>${esc(item)}</li>`).join("")}
    </ol>
    <div class="recipe-actions">
      ${
        noLane
          ? `<a class="recipe-link" href="${link}">${esc(linkLabel)} ${icon("arrow", 13)}</a>`
          : `<button class="button button-secondary button-small" type="button" data-copy-target="${isSwitch ? "switch" : "pc"}-recipe-text">${icon("copy", 14)} <span data-copy-label>Copy recipe</span></button>
             <a class="recipe-link" href="${link}">${esc(linkLabel)} ${icon("arrow", 13)}</a>`
      }
    </div>
    <p class="form-note">Copy text is derived from the fields above. No file is hosted.</p>
  </article>`;
};

const enoughReportsFor = (game) => Number(game.pcLane.reports) >= 5;

const communityVerdictCopy = {
  works: "reports it runs",
  issues: "reports a problem",
  mixed: "reports mixed results",
  asked: "asks about it",
};

const communityPanel = (game) => {
  const entry = communityBySlug.get(game.slug);
  if (!entry || !entry.mentions) return "";
  const samples = (entry.samples || []).slice(0, 3);
  const windowDays = communityDoc.windowDays || 30;
  const countWord = (value, singular, plural) => `${fmtNumber(value)} ${value === 1 ? singular : plural}`;
  const summary = `${countWord(entry.mentions, "mention", "mentions")} in ${windowDays} days: ${countWord(entry.works, "says", "say")} it runs, ${countWord(entry.issues, "reports", "report")} a problem, ${countWord(entry.asks, "is a question", "are questions")}.`;
  const rows = samples.map((post) => ({
    date: post.createdAt.slice(0, 10),
    type: "community",
    title: post.title,
    diff: `r/switch2hacks · ${fmtNumber(post.score)} points · ${communityVerdictCopy[post.verdict] || "mentions it"}${post.quote ? ` — “${post.quote.slice(0, 200)}${post.quote.length > 200 ? "…" : ""}”` : ""}`,
    touches: [{ label: "Open thread", href: post.url }],
    evidence: [
      {
        id: post.id,
        tier: 2,
        name: "r/switch2hacks thread",
        url: post.url,
        kind: "report",
        observedOn: post.createdAt.slice(0, 10),
      },
    ],
  }));
  return `<section class="answer-band" id="community" aria-labelledby="game-community-title">
      <div class="answer-band-head">
        <h2 id="game-community-title">Community</h2>
        <span class="mono-meta">r/switch2hacks · ${esc(String(windowDays))} days</span>
      </div>
      <p class="lane-summary">${esc(summary)}</p>
      <dl class="detail-grid">
        <div class="detail-cell"><dt>Mentions</dt><dd>${esc(fmtNumber(entry.mentions))}</dd></div>
        <div class="detail-cell"><dt>Runs</dt><dd>${esc(fmtNumber(entry.works))}</dd></div>
        <div class="detail-cell"><dt>Issues</dt><dd>${esc(fmtNumber(entry.issues))}</dd></div>
        <div class="detail-cell"><dt>Last post</dt><dd>${esc(entry.lastSeen ? humanAge(entry.lastSeen, builtAt) : "—")}</dd></div>
      </dl>
      ${rows.length ? `<div class="change-list">${rows.map((row) => changeItem(row, ctx)).join("")}</div>` : ""}
      <p class="source-note">Community reports are tier 2. They date and corroborate the lanes above; they never replace a primary source.</p>
    </section>`;
};

const gamePage = (game) => {
  const switchData = game.switchLane;
  const pcData = game.pcLane;
  const physical = game.physical;
  const evidence = gameEvidence(game);
  const gameChanges = changesTouching(`/games/${game.slug}/`);
  const physicalValues = [
    ["Format", FORMAT_LABELS[physical.format] || physical.format],
    ["Offline play", physical.offline ? "Yes" : "No"],
    ["Download size", physical.downloadSize == null || physical.downloadSize === "unknown" ? "Unknown" : String(physical.downloadSize)],
    ["First launch online", physical.firstLaunchOnline ? "Yes" : "No"],
    ["Resale range", physical.resale == null ? "Unknown" : String(physical.resale)],
  ];
  const switchValues = [
    ["State", STATE_WORDS[switchData.state] || switchData.state],
    ["Required firmware", switchData.firmware || "Unknown"],
    ["Loader / method", switchData.method || "Unknown"],
    ["File type", "Unknown"],
    ["Ban risk", switchData.banRisk || "Unknown"],
    ["Notes", switchData.notes || "Unknown"],
  ];
  const pcValues = [
    ["State", GAME_LABELS[pcData.state] || "Unknown"],
    ["Best build", pcData.best.project ? `${pcData.best.project} ${pcData.best.build || ""}`.trim() : "Unknown"],
    ["GPU tier", pcData.best.gpu || "Unknown"],
    ["FPS band", enoughReportsFor(game) ? pcData.best.fps || "Unknown" : "Withheld — fewer than 5 reports"],
    ["Confidence", `${pcData.confidence} · ${fmtNumber(pcData.reports)} reports`],
    ["Notes", pcData.notes || "Unknown"],
  ];

  const body = `<div class="page-shell">
    <header class="game-hero">
      <div class="game-hero-top">
        <div>
          <h1>${esc(game.name)}</h1>
          <div class="meta-row">
            <span>${esc(fmtYear(game.releasedOn))}</span><span class="sep"></span>
            <span>${esc(game.publisher)}</span><span class="sep"></span>
            <span>${esc(game.aliases && game.aliases.length ? game.aliases.join(", ") : "No aliases")}</span>
          </div>
          <div class="game-hero-meta">
            <span class="mono-meta">Switch 2</span> ${stateTag(switchData.state)}
            <span class="mono-meta">PC</span> ${stateTag(pcData.state, "game")}
            ${formatTag(physical.format)}
          </div>
        </div>
        <div class="game-hero-art">${imageFor(game) ? `<img src="${esc(imageFor(game))}" alt="" loading="eager" decoding="async" referrerpolicy="no-referrer">` : ""}</div>
        <div class="game-hero-side">
          ${checkedLine(game.checkedAt, ctx, { freshnessHours: answer.freshnessHours })}
        </div>
      </div>
      <div class="game-alert">
        <a class="button button-primary" href="#switch-recipe">How to play on Switch</a>
        <a class="button button-secondary" href="#pc-recipe">How to play on PC</a>
        <button class="button button-secondary" type="button" data-alert-toggle aria-controls="game-alert-form" aria-expanded="false">${icon("bell", 16)} Alert me</button>
        <a class="button button-ghost" href="/method/#correction">Report a correction</a>
        <div class="inline-form" id="game-alert-form" hidden>
          <form class="inline-form" data-notify-form>
            <label class="visually-hidden" for="alert-${esc(game.slug)}">Email for alerts</label>
            <input id="alert-${esc(game.slug)}" type="email" placeholder="you@example.com" autocomplete="email">
            <button class="button button-primary button-small" type="submit">Notify me</button>
            <p class="form-note" data-form-status>Alerts are coming soon. No email is sent yet.</p>
          </form>
        </div>
      </div>
    </header>

    <div class="lane-grid">
      ${lanePanel(game, "switch", ctx)}
      ${lanePanel(game, "pc", ctx)}
    </div>

    <details class="sources-inline">
      <summary>Sources (${evidence.length}) — updated ${esc(fmtDate(game.checkedAt))}</summary>
      <div class="sources-grid" style="padding-bottom:16px">${sourceGroups(evidence, ctx)}</div>
    </details>

    <nav class="page-rail" data-page-rail aria-label="On this page">
      <ul>
        <li><a href="#switch">Switch</a></li>
        <li><a href="#pc">PC</a></li>
        <li><a href="#how">How</a></li>
        <li><a href="#physical">Physical</a></li>
        <li><a href="#community">Community</a></li>
        <li><a href="#changes">Changes</a></li>
        <li><a href="#sources">Sources</a></li>
      </ul>
    </nav>

    <section class="answer-band" id="switch" aria-labelledby="switch-detail-title">
      <div class="answer-band-head">
        <h2 id="switch-detail-title">On Switch, in detail</h2>
        ${stateTag(switchData.state)}
      </div>
      <dl class="detail-grid">
        ${switchValues.map(([label, value]) => `<div class="detail-cell"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}
      </dl>
      ${evidenceDrawer(switchData.evidence, { label: "Switch evidence" })}
    </section>

    <section class="answer-band" id="pc" aria-labelledby="pc-detail-title">
      <div class="answer-band-head">
        <h2 id="pc-detail-title">On PC, in detail</h2>
        ${stateTag(pcData.state, "game")}
      </div>
      <dl class="detail-grid">
        ${pcValues.map(([label, value]) => `<div class="detail-cell"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}
      </dl>
      ${evidenceDrawer(pcData.evidence, { label: "PC evidence" })}
    </section>

    <section class="answer-band" id="how" aria-labelledby="how-title">
      <div class="answer-band-head">
        <h2 id="how-title">How</h2>
        <span class="mono-meta">Recipe state: ${esc(game.recipe.state)}</span>
      </div>
      <div class="recipe-grid">
        ${recipePanel(game, "switch")}
        ${recipePanel(game, "pc")}
      </div>
      <p class="source-note">A recipe is only “verified” when every step has a public source. Until then, the page says so.</p>
    </section>

    <section class="answer-band" id="physical" aria-labelledby="physical-title">
      <div class="answer-band-head">
        <h2 id="physical-title">Physical</h2>
        ${formatTag(physical.format)}
      </div>
      <dl class="detail-grid">
        ${physicalValues.map(([label, value]) => `<div class="detail-cell"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}
      </dl>
      ${evidenceDrawer(physical.evidence, { label: "Physical evidence" })}
    </section>

    ${communityPanel(game)}

    <section class="answer-band" id="changes" aria-labelledby="game-changes-title">
      <div class="answer-band-head">
        <h2 id="game-changes-title">Changes</h2>
        <span class="mono-meta">${gameChanges.length} recorded</span>
      </div>
      ${
        gameChanges.length
          ? `<div class="change-list">${gameChanges.map((entry) => changeItem(entry, ctx)).join("")}</div>`
          : `<div class="empty-slab">${icon("clock")}<h3>No recorded changes</h3><p>No dated change for this game yet.</p></div>`
      }
    </section>

    <section class="answer-band" id="sources" aria-labelledby="game-sources-title">
      <div class="answer-band-head">
        <h2 id="game-sources-title">Sources</h2>
        <span class="mono-meta">${evidence.length} links</span>
      </div>
      <div class="sources-grid">${sourceGroups(evidence, ctx)}</div>
      ${sourceNote(ctx)}
    </section>
  </div>`;

  return layout(ctx, {
    title: `${game.name} — Switch 2 and PC | S2 Signal`,
    description: `${game.name}: Switch 2 ${STATE_WORDS[switchData.state] || switchData.state}; PC ${GAME_LABELS[pcData.state] || pcData.state}. ${switchData.summary} Checked ${fmtDate(game.checkedAt)} with ${evidence.length} sources.`,
    path: `/games/${game.slug}/`,
    body,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "VideoGame",
      name: game.name,
      datePublished: game.releasedOn,
      publisher: { "@type": "Organization", name: game.publisher },
      url: `${site.origin}/games/${game.slug}/`,
    },
  });
};

/* -------------------------------------------------------------------------
   Projects index
   ------------------------------------------------------------------------- */

const projectKinds = ["exploit", "homebrew", "backups", "cfw", "modchip", "emulation", "recomp"];
const projectKindCount = (kind) => projects.filter((project) => project.kind === kind).length;

const projectsIndexBody = `<div class="page-shell">
  <header class="index-hero">
    <h1 class="page-title">Scene</h1>
    <div class="index-meta">
      <span class="mono-meta">${projects.length} projects tracked</span>
      <span class="meta-row"><span class="sep"></span>Updated ${esc(fmtDate(projectsDoc.updatedAt))}</span>
    </div>
  </header>

  <div class="index-body" data-project-board>
    <div class="filter-rail" role="group" aria-label="Filter projects">
      <div class="rail-group">
        <span class="rail-label">Kind</span>
        <div class="rail-keys">
          <button class="rail-key" type="button" data-project-filter="all" aria-pressed="true">All</button>
          ${projectKinds
            .map(
              (kind) =>
                `<button class="rail-key" type="button" data-project-filter="${esc(kind)}" aria-pressed="false">${esc(KIND_LABELS[kind])} <span class="key-count">${projectKindCount(kind)}</span></button>`
            )
            .join("")}
        </div>
      </div>
    </div>

    <details class="stage-key">
      <summary>${icon("chip", 15)} Stage key — 8 stages, 0 to 100</summary>
      <div class="stage-key-body">
        ${STAGE_ORDER.map(
          (stage) => `<div class="stage-key-cell"><span class="stage-score">${STAGE_SCORES[stage]}</span><span class="stage-name">${esc(STAGE_LABELS[stage])}</span><p>${esc(STAGE_NOTES[stage])}</p></div>`
        ).join("")}
      </div>
    </details>

    <div class="rail-meta" style="margin-bottom:16px">
      <span class="result-count" data-project-count>Showing <strong>${projects.length}</strong> of ${projects.length} projects</span>
      <span class="mono-meta">Sorted by stage score, then latest change.</span>
    </div>

    <h2 class="visually-hidden">Project board</h2>
    <div class="project-grid">
      ${projectsSorted.map((project) => projectTile(project, ctx)).join("")}
    </div>

    <div class="empty-slab" data-projects-empty hidden>
      ${icon("list")}
      <h3>No projects with that kind.</h3>
      <p>This list does not track a public project in this lane yet.</p>
      <button class="button button-secondary" type="button" data-clear-projects>Show all projects</button>
    </div>

    ${sourceNote(ctx)}
  </div>
</div>`;

const projectsIndexHtml = layout(ctx, {
  title: "Scene board — what the Switch 2 scene is building | S2 Signal",
  description: `Eight projects, eight stages, and a dated public source for every claim. Sorted by demonstrated stage, not by stars.`,
  path: "/projects/",
  body: projectsIndexBody,
  jsonLd: {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Switch 2 scene projects",
    numberOfItems: projects.length,
    itemListElement: projectsSorted.map((project, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: project.name,
      url: `${site.origin}/projects/${project.slug}/`,
    })),
  },
});

/* -------------------------------------------------------------------------
   Project page
   ------------------------------------------------------------------------- */

const projectPage = (project) => {
  const projectBuilds = builds.filter((build) => build.project.toLowerCase() === project.name.toLowerCase());
  const projectChanges = changesTouching(`/projects/${project.slug}/`);

  const timeline = [];
  const push = (item) => {
    const key = `${item.date}|${item.type}|${item.title}`;
    if (!timeline.some((existing) => `${existing.date}|${existing.type}|${existing.title}` === key)) timeline.push(item);
  };

  push({
    date: project.latest.publishedOn,
    type: "release",
    title: `${project.name} ${project.latest.version}`,
    detail: `Latest public release. ${fmtNumber(project.latest.downloads)} downloads.`,
    evidence: (project.evidence || [])[0],
  });
  push({
    date: String(project.momentum.lastCommit).slice(0, 10),
    type: "commit",
    title: "Last commit",
    detail: `The public repo last changed on ${fmtDate(project.momentum.lastCommit)}.`,
    evidence: (project.evidence || [])[0],
  });
  projectBuilds.forEach((build) => {
    push({
      date: build.publishedOn,
      type: "build",
      title: `${build.project} ${build.version}`,
      detail: `${Object.keys(build.results || {}).length} game results recorded. ${fmtNumber(build.downloads)} downloads.`,
      evidence: (build.evidence || [])[0],
    });
  });
  projectChanges.forEach((entry) => {
    push({ date: entry.date, type: "change", title: entry.title, detail: entry.diff, evidence: (entry.evidence || [])[0] });
  });
  (project.claims || []).forEach((claim) => {
    push({ date: project.checkedAt.slice(0, 10), type: "claim", title: "Unverified claim", detail: claim.text, evidence: (claim.evidence || [])[0] });
  });
  timeline.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));

  const stageCells = STAGE_ORDER.map(
    (stage) => `<div class="stage-key-cell"><span class="stage-score">${STAGE_SCORES[stage]}</span><span class="stage-name">${esc(STAGE_LABELS[stage])}</span><p>${esc(STAGE_NOTES[stage])}</p></div>`
  ).join("");

  const repoUrl =
    project.repoUrl ||
    (project.host === "gitlab" ? `https://gitlab.com/${project.repo}` : `https://github.com/${project.repo}`);
  const repoLabel = project.repoStatus === "moved" ? "Open source list" : "Open repo";

  const body = `<div class="page-shell">
    <header class="project-hero">
      <div class="project-hero-top">
        <div>
          <h1>${esc(project.name)}</h1>
          <div class="project-hero-meta">
            ${stageTag(project.stage)}
            <span class="mono-meta">${esc(project.repo)}</span>
            <a class="repo-link" href="${esc(repoUrl)}" target="_blank" rel="noopener">${icon("external", 14)} ${esc(repoLabel)}<span class="visually-hidden"> (opens in a new tab)</span></a>
            ${checkedLine(project.checkedAt, ctx, { freshnessHours: 24 })}
          </div>
        </div>
        <div class="project-hero-side">
          <div class="stage-badge-large">
            <span class="score-num">${esc(project.score)}</span>
            <span class="meta-row">/100</span>
            <span class="score-word">${esc(STAGE_LABELS[project.stage])}</span>
          </div>
        </div>
      </div>
      <p class="band-intro" style="margin-top:18px;max-width:58ch">${esc(project.summary)}</p>
    </header>

    <div class="stage-wrap">
      <div class="stage-wrap-head">
        <span class="mono-label">Stage meter</span>
        <span class="meter-label-current">${esc(STAGE_LABELS[project.stage])} · ${esc(project.score)}/100</span>
      </div>
      ${meter(project.score, { large: true, labels: true })}
      <p class="source-note" style="margin-top:12px">Score is the stage value from the public rubric. Claims are not added. Stars are not added.</p>
    </div>

    <div class="split-body" style="margin-top:32px">
      <div>
        <section aria-labelledby="timeline-title">
          <div class="answer-band-head">
            <h2 class="band-title" id="timeline-title">Timeline</h2>
            <span class="mono-meta">Newest first</span>
          </div>
          ${
            timeline.length
              ? `<div class="timeline">${timeline
                  .map(
                    (item) => `<article class="timeline-item">
                      <time class="timeline-date" datetime="${esc(item.date)}">${esc(fmtDayMonth(item.date))}<br>${esc(fmtYear(item.date))}</time>
                      <div class="timeline-rule" aria-hidden="true"></div>
                      <div class="timeline-body">
                        ${typeTag(item.type)}
                        <h3>${esc(item.title)}</h3>
                        <p>${esc(item.detail)}</p>
                        <div class="meta-row">${
                          item.evidence
                            ? `<a href="${esc(item.evidence.url)}" target="_blank" rel="noopener">${esc(item.evidence.name)}<span class="visually-hidden"> (opens in a new tab)</span></a>`
                            : `<span>No public source</span>`
                        }</div>
                      </div>
                    </article>`
                  )
                  .join("")}</div>`
              : `<div class="empty-slab">${icon("clock")}<h3>No dated events yet</h3><p>This project has a summary but no timeline entries.</p></div>`
          }
        </section>

        ${
          (project.claims || []).length
            ? `<details class="disclosure" style="margin-top:28px">
                <summary>Claims (${project.claims.length}) — unverified, not counted</summary>
                <div class="disclosure-body">
                  ${project.claims
                    .map(
                      (claim) => `<div class="claim-item">
                        <span class="state-tag is-unverified">Unverified</span>
                        <p>${esc(claim.text)}</p>
                        <div class="meta-row">${claim.evidence && claim.evidence.length ? "Public source attached" : "No public source yet"}</div>
                      </div>`
                    )
                    .join("")}
                </div>
              </details>`
            : ""
        }

        <section id="sources" aria-labelledby="project-sources-title" style="margin-top:36px">
          <div class="answer-band-head">
            <h2 class="band-title" id="project-sources-title">Sources</h2>
            <span class="mono-meta">${(project.evidence || []).length} links</span>
          </div>
          <div class="sources-grid">${sourceGroups(project.evidence, ctx)}</div>
          ${sourceNote(ctx)}
        </section>
      </div>

      <aside class="facts-panel" aria-label="Project facts">
        <div class="facts-block">
          <h3>Latest</h3>
          <div class="latest-version"><strong>${/^v/i.test(String(project.latest.version || "")) ? "" : /^\d/.test(String(project.latest.version || "")) ? "v" : ""}${esc(project.latest.version)}</strong><span class="mono-meta">${esc(fmtDate(project.latest.publishedOn))}</span></div>
          <div class="latest-meta">
            <span>Downloads</span><span>${esc(fmtNumber(project.latest.downloads))}</span>
            <span>Stars</span><span>${esc(fmtNumber(project.momentum.stars))}</span>
            <span>Last commit</span><span>${esc(fmtDate(project.momentum.lastCommit))}</span>
            <span>Updated</span><span>${esc(fmtDate(project.checkedAt))}</span>
          </div>
        </div>

        <div class="facts-block">
          <h3>Unlocks</h3>
          <ul class="facts-list">${project.unlocks.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
        </div>

        <div class="facts-block">
          <h3>Does not unlock · blockers</h3>
          <ul class="facts-list is-blocked">${project.blockers.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
        </div>

        <div class="facts-block">
          <h3>Follow</h3>
          <p class="lane-summary">One note when this project crosses a stage. No files, just a link.</p>
          <div class="action-row" style="margin-top:12px">
            <button class="button button-primary button-small" type="button" data-alert-toggle aria-controls="project-alert-${esc(project.slug)}" aria-expanded="false">${icon("bell", 14)} Notify me</button>
          </div>
          <div id="project-alert-${esc(project.slug)}" hidden style="margin-top:10px">
            <form data-notify-form>
              <label class="visually-hidden" for="project-email-${esc(project.slug)}">Email for project alerts</label>
              <input class="search-input" id="project-email-${esc(project.slug)}" type="email" placeholder="you@example.com" autocomplete="email" style="height:44px">
              <button class="button button-secondary button-small" type="submit" style="margin-top:8px">Save</button>
              <p class="form-note" data-form-status>Demo shell. Nothing is sent.</p>
            </form>
          </div>
        </div>
      </aside>
    </div>
  </div>`;

  return layout(ctx, {
    title: `${project.name} — stage ${STAGE_LABELS[project.stage]} | S2 Signal`,
    description: `${project.name}: ${KIND_LABELS[project.kind] || project.kind} project at ${STAGE_LABELS[project.stage]} (${project.score}/100). ${project.summary}`,
    path: `/projects/${project.slug}/`,
    body,
  });
};

/* -------------------------------------------------------------------------
   Check page
   ------------------------------------------------------------------------- */

const checkBody = `<div class="page-shell check-shell">
  ${breadcrumb([{ label: "Home", href: "/" }, { label: "Check" }])}
  <header class="check-hero">
    <p class="mono-label">Console check / one question</p>
    <h1>Can I hack my Switch 2?</h1>
    <p class="band-intro">Find your firmware. Read the answer. No files are hosted and no console is changed here.</p>
    <h2 class="check-question" id="check-question">Which firmware is your console on?</h2>
  </header>

  <section aria-labelledby="check-question">
    <div class="fw-group" data-fw-group data-fw-mode="query">
      <div class="fw-choices fw-choices--large" role="group" aria-label="Firmware version">
        ${firmware
          .map(
            (release) => `<button class="fw-key fw-choice-large" type="button" data-fw="${esc(release.version)}" aria-pressed="${release.version === "23.0.1" ? "true" : "false"}" tabindex="${release.version === "23.0.1" ? "0" : "-1"}">
              <span class="fw-name">${esc(release.version)}</span>
              <span class="fw-word">${esc(STATE_WORDS[release.state] || release.state)}</span>
            </button>`
          )
          .join("")}
        <button class="fw-key fw-choice-large" type="button" data-fw="not-sure" aria-pressed="false" tabindex="-1">
          <span class="fw-name">Not sure</span>
          <span class="fw-word">Find it</span>
        </button>
      </div>

      <div class="quick-result check-result" data-fw-result aria-live="polite" tabindex="-1">
        ${firmware.map((release) => firmwarePanel(release, { default: release.version === "23.0.1", updateLabel: "What breaks if I update?" })).join("")}
        <div class="fw-panel" data-fw-panel="not-sure" hidden>
          <div class="check-panel">
            <div class="result-head">
              <span class="state-tag is-unknown">Unknown</span>
              <h3 class="result-title">Find it in Settings.</h3>
            </div>
            <p class="result-summary">Do not update while you look. An update can burn a fuse and close the 23.0.1 path.</p>
            <div class="settings-path" aria-label="Settings path">
              <span>Settings</span><span class="arrow">→</span><span>System</span><span class="arrow">→</span><span>System Update</span><span class="arrow">→</span><span>System Information</span>
            </div>
            <ol class="not-sure-steps">
              <li>Open <strong>System Information</strong> and read the version. It looks like <code>23.x.x</code>.</li>
              <li>Write it down before changing anything. A later firmware may not go back.</li>
              <li>Return here and choose the matching version. If it is not listed, choose the closest lower number and read the caveat.</li>
            </ol>
            <p class="update-note">Menu labels differ by region. Match the number, not the label.</p>
            <div class="result-foot">
              <span class="result-evidence">${checkedLine(answer.checkedAt, ctx, { freshnessHours: answer.freshnessHours })}</span>
              <a class="lane-how" href="/method/#definitions">What “hack” means here ${icon("arrow", 13)}</a>
            </div>
          </div>
        </div>
      </div>

      <div class="check-actions">
        <button class="button button-secondary" type="button" data-start-over>${icon("target", 15)} Start over</button>
        <a class="button button-ghost" href="/method/#verdicts">How states are decided</a>
      </div>
    </div>
  </section>

  <section class="check-note" aria-labelledby="check-note-title">
    <h2 id="check-note-title">What this does not mean</h2>
    <ul>
      <li>It does not host a file, a key, or a backup. Every step points to a public project.</li>
      <li>It does not guarantee a console will boot after a NAND write.</li>
      <li>It does not make online play safe. A ban can arrive later.</li>
      <li>It does not turn a “partly” into a permanent hack. Most paths end at reboot.</li>
    </ul>
    <p class="source-note">Updated ${esc(humanAge(answer.checkedAt, builtAt))}. ${answer.evidence.length} sources. Not a live console test.</p>
  </section>
</div>`;

const checkHtml = layout(ctx, {
  title: "Can I hack my Switch 2? — console check | S2 Signal",
  description: `Choose firmware 23.0.1, 23.5.0, 23.6.0, or “Not sure” and get a dated answer for each. Best path: ${answer.bestFirmware}. No files hosted.`,
  path: "/check/",
  body: checkBody,
});

/* -------------------------------------------------------------------------
   Bans
   ------------------------------------------------------------------------- */

const activeWaves = bans.filter((event) => event.state === "active").length;
const reversedWaves = bans.filter((event) => event.state === "reversed").length;
const warnings = bans.filter((event) => event.kind === "warning").length;

const bansBody = `<div class="page-shell">
  ${breadcrumb([{ label: "Home", href: "/" }, { label: "Bans" }])}
  <header class="index-hero">
    <p class="mono-label">Ban ledger / community reports</p>
    <h1 class="page-title">Who is banned, and what broke?</h1>
    <p class="band-intro">Every event is dated, labelled, and tied to a source. Community reports are never presented as official.</p>
    <div class="index-rule"></div>
  </header>

  <div class="index-body" data-bans>
    <div class="summary-strip" aria-label="Ledger summary">
      <div class="summary-cell"><span class="summary-num is-danger">${activeWaves}</span><span class="mono-label">Active waves</span></div>
      <div class="summary-cell"><span class="summary-num is-good">${reversedWaves}</span><span class="mono-label">Reversed waves</span></div>
      <div class="summary-cell"><span class="summary-num">${warnings}</span><span class="mono-label">Warnings</span></div>
      <div class="summary-cell"><span class="summary-num" style="font-size:clamp(20px,2.4vw,30px);letter-spacing:-0.03em">${esc(fmtDate(bansDoc.updatedAt))}</span><span class="mono-label">Last checked</span></div>
    </div>

    <form class="search-shell" data-ban-lookup style="margin-bottom:16px" role="search" aria-label="Error-code lookup">
      <label class="mono-label" for="ban-code" style="display:block;margin-bottom:8px">Error-code lookup</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <div class="search-box" style="flex:1 1 240px">
          ${icon("search", 18)}
          <input class="search-input" id="ban-code" type="search" inputmode="numeric" placeholder="Try 2124 or 2811-1007" autocomplete="off" spellcheck="false" data-ban-code>
        </div>
        <button class="button button-primary" type="submit">Look up</button>
      </div>
      <p class="form-note" style="margin-top:8px">Exact code or prefix match. Codes are reported by users, not issued by this site.</p>
    </form>

    <div class="filter-rail" role="group" aria-label="Filter events">
      <div class="rail-group">
        <span class="rail-label">Show</span>
        <div class="rail-keys">
          <button class="rail-key" type="button" data-ban-filter="all" aria-pressed="true">All</button>
          <button class="rail-key" type="button" data-ban-filter="ban" aria-pressed="false">Bans</button>
          <button class="rail-key" type="button" data-ban-filter="active" aria-pressed="false">Active</button>
          <button class="rail-key" type="button" data-ban-filter="reversed" aria-pressed="false">Reversed</button>
          <button class="rail-key" type="button" data-ban-filter="episodic" aria-pressed="false">Episodic</button>
        </div>
      </div>
      <div class="rail-meta">
        <span class="result-count" data-bans-count>Showing <strong>${bans.length}</strong> of ${bans.length} events</span>
        <span class="mono-meta">${bans.length} events · checked ${esc(fmtDate(bansDoc.updatedAt))}</span>
      </div>
    </div>

    <h2 class="visually-hidden">Event ledger</h2>
    <div class="ledger-panel">
      <div class="ledger-head" aria-hidden="true">
        <span>Date</span><span>Code</span><span>Firmware</span><span>Scope</span><span>Status</span><span>Summary</span><span></span>
      </div>
      ${bansSorted.map((event) => ledgerRow(event, ctx)).join("")}
    </div>

    <div class="empty-slab" data-bans-empty hidden style="margin-top:16px">
      ${icon("search")}
      <h3>No events match that code.</h3>
      <p data-bans-empty-text>Try a shorter code or show all.</p>
      <button class="button button-secondary" type="button" data-clear-bans>Show all</button>
    </div>

    <p class="source-note">Community reports are labelled and never presented as official. Active means a report exists now; it does not mean every console is affected. Bricks are not counted here: brick reports are self-selected, so the reported rate is not a real rate.</p>
  </div>
</div>`;

const bansHtml = layout(ctx, {
  title: "Ban ledger — bans and warnings | S2 Signal",
  description: `${bans.length} dated Switch 2 ban and warning reports with error codes, firmware, scope, and status. Community reports, clearly labelled.`,
  path: "/bans/",
  body: bansBody,
  jsonLd: {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Switch 2 ban ledger",
    numberOfItems: bans.length,
  },
});

/* -------------------------------------------------------------------------
   Physical index
   ------------------------------------------------------------------------- */

const physicalSorted = physicalTitles
  .slice()
  .sort((a, b) => a.title.localeCompare(b.title));

const physicalRow = (title) => {
  const href = title.gameId ? `/games/${title.gameId}/` : null;
  const row = `<span class="game-main">
      <span class="game-title">${esc(title.title)}</span>
      <span class="game-meta">${esc(title.publisher || "Publisher unknown")}${title.releasedOn ? ` · ${esc(fmtYear(title.releasedOn))}` : ""}</span>
    </span>
    <span class="game-lane"><span class="cell-label">Format</span>${formatTag(title.format)}</span>
    <span class="game-lane"><span class="cell-label">Offline</span><span>${title.offline ? "Yes" : "No — download"}</span></span>
    <span class="game-lane"><span class="cell-label">First launch</span><span>${title.firstLaunchOnline ? "Online" : "Offline"}</span></span>
    <span class="game-checked"><span>${href ? "Game page" : "No game page"}</span><span>${esc(title.evidence[0]?.name || "Source")}</span></span>`;
  const attrs = `data-physical-row data-physical-format="${esc(title.format)}" data-physical-offline="${title.offline ? "yes" : "no"}" data-name="${esc(title.title)}"`;
  return href
    ? `<a class="game-row" href="${esc(href)}" ${attrs}>${row}</a>`
    : `<div class="game-row" ${attrs}>${row}</div>`;
};

const physicalBody = `<div class="page-shell">
  ${breadcrumb([{ label: "Home", href: "/" }, { label: "Physical" }])}
  <header class="index-hero">
    <p class="mono-label">Physical / on the cart</p>
    <h1 class="page-title">Is the game actually on the card?</h1>
    <p class="band-intro">A key card needs a download. A complete release plays from the cartridge. ${physicalTitles.length} titles are tracked from public physical-release lists.</p>
    <div class="index-meta">
      <span class="mono-meta">${physicalTitles.length} titles</span>
      <span class="meta-row"><span class="sep"></span>${physicalTitles.filter((item) => item.format === "complete").length} complete · ${physicalTitles.filter((item) => item.format === "key-card").length} key card</span>
      ${seedTag(site)}
    </div>
    <div class="index-rule"></div>
  </header>

  <div class="index-body" data-physical-index>
    <div class="filter-rail" role="group" aria-label="Filter physical releases">
      <div class="rail-group">
        <span class="rail-label">Format</span>
        <div class="rail-keys">
          <button class="rail-key" type="button" data-physical-filter="format" data-value="all" aria-pressed="true">All</button>
          ${physicalFormats.map((format) => `<button class="rail-key" type="button" data-physical-filter="format" data-value="${esc(format)}" aria-pressed="false">${esc(FORMAT_LABELS[format])}</button>`).join("")}
        </div>
      </div>
      <div class="rail-group">
        <span class="rail-label">Offline</span>
        <div class="rail-keys">
          <button class="rail-key" type="button" data-physical-filter="offline" data-value="all" aria-pressed="true">All</button>
          <button class="rail-key" type="button" data-physical-filter="offline" data-value="yes" aria-pressed="false">Plays offline</button>
          <button class="rail-key" type="button" data-physical-filter="offline" data-value="no" aria-pressed="false">Needs download</button>
        </div>
      </div>
      <div class="rail-meta">
        <span class="result-count" data-physical-count>Showing <strong>${physicalTitles.length}</strong> of ${physicalTitles.length} titles</span>
      </div>
    </div>

    <div class="game-table" data-physical-table data-view="rows">
      <h2 class="visually-hidden">Physical release results</h2>
      <div class="game-head" aria-hidden="true">
        <span>Game</span><span>Format</span><span>Offline</span><span>First launch</span><span>Source</span>
      </div>
      ${physicalSorted.map((title) => physicalRow(title)).join("")}
    </div>

    <div class="empty-slab" data-physical-empty hidden>
      ${icon("search")}
      <h3>No titles match those filters.</h3>
      <p>Try another format or show all titles.</p>
      <button class="button button-secondary" type="button" data-clear-physical>Clear filters</button>
    </div>

    <p class="source-note">Physical lists are tier-1 sources. A missing title stays missing; it is not guessed. We host no files.</p>
  </div>
</div>`;

const physicalHtml = layout(ctx, {
  title: "Physical releases — is the game on the card? | S2 Signal",
  description: `A dated index of ${physicalTitles.length} Switch 2 physical releases: full game on the card, Game Key Card, offline play and first-launch status.`,
  path: "/physical/",
  body: physicalBody,
  jsonLd: {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Switch 2 physical releases",
    numberOfItems: physicalTitles.length,
    itemListElement: physicalTitles.slice(0, 50).map((title, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: title.title,
    })),
  },
});

/* -------------------------------------------------------------------------
   Changelog
   ------------------------------------------------------------------------- */

const changeTypes = ["firmware", "project", "game", "ban", "physical", "price"];
const typeLabel = (type) => (type === "firmware" ? "Firmware" : type === "project" ? "Project" : type === "game" ? "Game" : type === "ban" ? "Ban" : type === "physical" ? "Physical" : type === "price" ? "Price" : "Site");

const changelogBody = `<div class="page-shell">
  ${breadcrumb([{ label: "Home", href: "/" }, { label: "Log" }])}
  <header class="index-hero">
    <p class="mono-label">Change log / newest first</p>
    <h1 class="page-title">What changed?</h1>
    <p class="band-intro">Builds, firmware, bans, physical releases, and prices. Every entry keeps its date and source.</p>
    <div class="index-meta">
      <span class="mono-meta">${changesSorted.length} entries</span>
      <a class="button button-secondary button-small" href="/feed.xml">${icon("rss", 14)} Subscribe by RSS</a>
      ${seedTag(site)}
    </div>
    <div class="index-rule"></div>
  </header>

  <div class="index-body" data-changelog>
    <div class="filter-rail" role="group" aria-label="Filter changelog">
      <div class="rail-group">
        <span class="rail-label">Type</span>
        <div class="rail-keys">
          <button class="rail-key" type="button" data-log-filter="all" aria-pressed="true">All</button>
          ${changeTypes.map((type) => `<button class="rail-key" type="button" data-log-filter="${esc(type)}" aria-pressed="false">${esc(typeLabel(type))}</button>`).join("")}
        </div>
      </div>
      <div class="rail-meta">
        <span class="result-count" data-log-count>Showing <strong>${changesSorted.length}</strong> of ${changesSorted.length} entries</span>
        <span class="mono-meta">Checked ${esc(fmtDate(changesDoc.updatedAt))}</span>
      </div>
    </div>

    <h2 class="visually-hidden">Dated entries</h2>
    <div class="log-list">
      ${changesSorted.map((entry) => changeItem(entry, ctx)).join("")}
    </div>

    <div class="empty-slab" data-log-empty hidden>
      ${icon("list")}
      <h3>No entries of that type.</h3>
      <p>No dated entry in this filter yet.</p>
      <button class="button button-secondary" type="button" data-clear-log>Show all entries</button>
    </div>

    <p class="source-note">The feed carries the newest 30 entries. ${ctx.site.seed ? "Seed entries are plausible, not live." : ""}</p>
  </div>
</div>`;

const changelogHtml = layout(ctx, {
  title: "Changelog — firmware, projects, bans, prices | S2 Signal",
  description: `${changesSorted.length} dated Switch 2 scene changes, newest first, with a public source on each entry.`,
  path: "/changelog/",
  body: changelogBody,
  jsonLd: {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "S2 Signal changelog",
    description: "Dated Switch 2 firmware, project, game, physical and ban changes with public sources.",
    url: `${site.origin}/changelog/`,
    dateModified: answer.checkedAt,
  },
});

/* -------------------------------------------------------------------------
   Method
   ------------------------------------------------------------------------- */

const methodBody = `<div class="page-shell">
  <header class="index-hero">
    <h1 class="page-title">Method</h1>
    <div class="index-meta">
      <span class="mono-meta">Updated ${esc(humanAge(lastUpdated, builtAt))}</span>
    </div>
  </header>

  <div class="methodbook-layout">
    <div class="methodbook-body">
      <section class="methodbook-block" id="about">
        <h2>About</h2>
        <div class="prose">
          <p>S2 Signal is a fan-made answer engine for the Switch 2 scene. It hosts no files. It links to public projects, releases, and reports. Every state on the site belongs to a dated, sourced answer.</p>
          <p>A value leaves draft only when a real source URL and an observation date replace it. Unknown stays unknown.</p>
          <p>There are seven questions: is it hacked, how far along, can my console do it, what is the scene building, who is banned, can I play this game, and how.</p>
        </div>
      </section>

      <section class="methodbook-block" id="verdicts">
        <h2>The verdict ladder</h2>
        <div class="verdict-scale">
          <div class="scale-item"><span class="state-tag is-yes">Yes</span><p>Works today for the stated firmware and hardware, with a caveat written on the page.</p></div>
          <div class="scale-item"><span class="state-tag is-partly">Partly</span><p>Works only on some firmware, only until reboot, or only inside a game.</p></div>
          <div class="scale-item"><span class="state-tag is-no">No</span><p>No public method is known for this firmware or model.</p></div>
          <div class="scale-item"><span class="state-tag is-wait">Wait</span><p>A release is expected, or the answer is not confirmed yet.</p></div>
          <div class="scale-item"><span class="state-tag is-unverified">Unverified</span><p>A claim exists but has no public, reproducible source. It is never counted as progress.</p></div>
        </div>
        <p class="source-note">A “yes” always exposes a path to the How answer. A “playable” PC answer always links to a build or a recipe status.</p>
      </section>

      <section class="methodbook-block" id="stages">
        <h2>Project stage rubric</h2>
        <div class="rubric-wrap">
          <table class="rubric-table">
            <thead><tr><th scope="col">Stage</th><th scope="col">Score</th></tr></thead>
            <tbody>
              ${STAGE_ORDER.map(
                (stage) => `<tr><td><strong>${esc(STAGE_LABELS[stage])}</strong><br><span style="color:var(--muted);font-size:12px">${esc(STAGE_NOTES[stage])}</span></td><td>${STAGE_SCORES[stage]}</td></tr>`
              ).join("")}
            </tbody>
          </table>
        </div>
        <p class="source-note">A project score is the stage value. There is no bonus. Stars, downloads, and claims do not move the score.</p>
      </section>

      <section class="methodbook-block" id="games">
        <h2>The game ladder</h2>
        <div class="rubric-wrap">
          <table class="rubric-table">
            <thead><tr><th scope="col">State</th><th scope="col">Score</th></tr></thead>
            <tbody>
              <tr><td><strong>Nothing</strong><br><span style="color:var(--muted);font-size:12px">No frame, no menu.</span></td><td>0</td></tr>
              <tr><td><strong>Loads</strong><br><span style="color:var(--muted);font-size:12px">A frame appears, then stops.</span></td><td>10</td></tr>
              <tr><td><strong>Intro</strong><br><span style="color:var(--muted);font-size:12px">Logos or menus only.</span></td><td>25</td></tr>
              <tr><td><strong>In-game</strong><br><span style="color:var(--muted);font-size:12px">Gameplay starts, not yet stable.</span></td><td>50</td></tr>
              <tr><td><strong>Playable</strong><br><span style="color:var(--muted);font-size:12px">Playable at 30 FPS or better with caveats.</span></td><td>75</td></tr>
              <tr><td><strong>Perfect</strong><br><span style="color:var(--muted);font-size:12px">Holds 60 FPS with no major glitch.</span></td><td>100</td></tr>
            </tbody>
          </table>
        </div>
        <p class="source-note">The Switch lane uses the verdict ladder, not this one. The two lanes never average into one word.</p>
      </section>

      <section class="methodbook-block" id="confidence">
        <h2>Confidence and decay</h2>
        <div class="prose">
          <h3>Report count</h3>
          <p>Five to nine reports is <strong>low</strong>. Ten to twenty-nine is <strong>medium</strong>. Thirty or more is <strong>high</strong>. Fewer than five is <strong>unknown</strong> unless a tier-0 source confirms the result. When confidence is low, the FPS band is shown with the report count beside it.</p>
          <h3>Recency</h3>
          <p>Older builds decay. A result from build 196 does not describe build 212. The game page names the build it is describing, and the answer page carries an updated date. A stale answer keeps its last known word and adds a stale tag; it does not disappear.</p>
          <h3>Freshness window</h3>
          <p>The answer is fresh for ${esc(answer.freshnessHours)} hours. After that, the page shows the last known answer with an amber “stale” tag. This build was assembled at ${esc(fmtDateTime(builtAt))}.</p>
        </div>
      </section>

      <section class="methodbook-block" id="sources">
        <h2>Source tiers</h2>
        <div class="tier-list">
          ${Object.entries(sourcesDoc.tiers)
            .sort((a, b) => Number(a[0]) - Number(b[0]))
            .map(
              ([tier, text]) => `<div class="tier-item"><span class="tier-badge t${esc(tier)}">T${esc(tier)}</span><p><strong>Tier ${esc(tier)}</strong>${esc(text)}</p></div>`
            )
            .join("")}
        </div>
        <h3>Conflict rule</h3>
        <div class="prose"><p>When two sources disagree, show both. Do not average. Do not pick the friendlier number. State which source is tier 0 and which is community.</p></div>
        <h3>Registry</h3>
        <div class="rubric-wrap" style="margin-top:10px">
          <table class="rubric-table">
            <thead><tr><th scope="col">Source</th><th scope="col">Cadence</th></tr></thead>
            <tbody>
              ${sourcesDoc.registry
                .slice()
                .sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name))
                .map(
                  (source) => `<tr><td><strong><a href="${esc(source.url)}" target="_blank" rel="noopener" style="text-decoration:underline;text-underline-offset:3px">${esc(source.name)}<span class="visually-hidden"> (opens in a new tab)</span></a></strong><br><span style="color:var(--muted);font-size:12px">T${esc(source.tier)} · ${esc(source.kind)}</span></td><td>${esc(source.cadence)}</td></tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
        <p class="source-note">Registry entries are the canonical source list. Each link opens in a new tab. <a href="/data/source-health.json">Current source health</a> is generated by the refresh job.</p>
      </section>

      <section class="methodbook-block" id="cadence">
        <h2>Update cadence</h2>
        <div class="rubric-wrap">
          <table class="rubric-table">
            <thead><tr><th scope="col">Surface</th><th scope="col">Target</th></tr></thead>
            <tbody>
              <tr><td><strong>Answer</strong><br><span style="color:var(--muted);font-size:12px">State, catch line, proof</span></td><td>12 h</td></tr>
              <tr><td><strong>Firmware rows</strong></td><td>24 h</td></tr>
              <tr><td><strong>Project releases</strong></td><td>30 min</td></tr>
              <tr><td><strong>Game lanes</strong></td><td>12 h</td></tr>
              <tr><td><strong>Ban ledger</strong></td><td>6 h</td></tr>
              <tr><td><strong>Changes</strong></td><td>every build</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="methodbook-block" id="correction">
        <h2>Send a correction</h2>
        <p class="band-intro">Name the page, say what is wrong, and attach a public link. A screenshot is not a source; the URL is.</p>
        <form class="correction-form" data-correction-form style="margin-top:16px">
          <label>Page or URL
            <input type="text" name="page" placeholder="/games/mario-kart-world/" required>
          </label>
          <label>What is wrong
            <textarea name="wrong" placeholder="The PC state says playable, but build 212 only reaches the menu." required></textarea>
          </label>
          <label>Evidence URL
            <input type="url" name="evidence" placeholder="https://" required>
          </label>
          <label>Email (optional)
            <input type="email" name="email" placeholder="you@example.com" autocomplete="email">
          </label>
          <button class="button button-primary" type="submit">Send correction</button>
          <p class="form-status" data-form-status aria-live="polite"></p>
          <p class="form-note">This shell has no form endpoint. The fields are here to prove the flow.</p>
        </form>
      </section>

      <section class="methodbook-block" id="definitions">
        <h2>Definitions</h2>
        <dl class="definition-list">
          <div class="definition-item"><dt>Hack</dt><dd>Any method that runs code Nintendo did not intend on the console. “Jailbreak” is a loose word for the same idea; this site uses “hack”.</dd></div>
          <div class="definition-item"><dt>CFW</dt><dd>Custom firmware: a modified system firmware, not merely a userland program. A homebrew environment is not automatically CFW.</dd></div>
          <div class="definition-item"><dt>Homebrew</dt><dd>A program made outside the official SDK or store. Homebrew can run without persistence.</dd></div>
          <div class="definition-item"><dt>Backup</dt><dd>A copy of a game loaded from storage instead of the cartridge. A backup loader is not a CFW.</dd></div>
          <div class="definition-item"><dt>Emulator</dt><dd>Software that runs console code on a PC. The PC lane describes emulator maturity, not console progress.</dd></div>
          <div class="definition-item"><dt>Recomp</dt><dd>Translating console code into native PC code. It is not emulation and it is not a console hack.</dd></div>
          <div class="definition-item"><dt>Persistence</dt><dd>The hack survives a normal reboot. Without it, the environment is gone after power-off.</dd></div>
          <div class="definition-item"><dt>Coldboot</dt><dd>The hack starts from a fully powered-off console, without a donor game or a PC in the chain.</dd></div>
        </dl>
      </section>

      <section class="methodbook-block" id="legal">
        <h2>Legal</h2>
        <div class="prose">
          <p>Fan-made. Not affiliated with Nintendo. No files are hosted. Game names and console names belong to their owners and are used for identification.</p>
          <p>Every answer is a report about public sources, not a guarantee. A NAND write can brick a console. Online use can lead to a ban. You accept the risk if you follow a project’s steps.</p>
        </div>
      </section>

      <section class="methodbook-block" id="dmca">
        <h2>DMCA</h2>
        <div class="prose">
          <p>This site hosts no game files, keys, or ROMs. If a link or a short quote is wrong, use the correction form with the page and the public source. A rights holder can request a link removal through the same form.</p>
        </div>
      </section>
    </div>

    <aside class="methodbook-toc" aria-label="Contents">
      <p class="mono-label">Contents</p>
      <ol>
        <li><a href="#about">About</a></li>
        <li><a href="#verdicts">Verdicts</a></li>
        <li><a href="#stages">Project stages</a></li>
        <li><a href="#games">Game ladder</a></li>
        <li><a href="#confidence">Confidence</a></li>
        <li><a href="#sources">Sources</a></li>
        <li><a href="#cadence">Cadence</a></li>
        <li><a href="#correction">Correction</a></li>
        <li><a href="#definitions">Definitions</a></li>
        <li><a href="#legal">Legal</a></li>
        <li><a href="#dmca">DMCA</a></li>
      </ol>
    </aside>
  </div>
</div>`;

const methodHtml = layout(ctx, {
  title: "Method — how the answers are made | S2 Signal",
  description: "The verdict ladder, stage rubric, game ladder, confidence rule, source tiers, cadence, correction form, and definitions behind every S2 Signal answer.",
  path: "/method/",
  body: methodBody,
});

/* -------------------------------------------------------------------------
   Generated files
   ------------------------------------------------------------------------- */

const statusJson = {
  state: answer.state,
  label: answer.label,
  bestFirmware: answer.bestFirmware,
  headline: answer.headline,
  checkedAt: answer.checkedAt,
  url: `${site.origin}/`,
  builtAt,
};

const badgeColor =
  answer.state === "yes"
    ? "#5b8cff"
    : answer.state === "partly"
      ? "#ffb020"
      : answer.state === "no"
        ? "#ff5c7a"
        : "#7bd7ff";

const badgeSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="316" height="64" viewBox="0 0 316 64" role="img" aria-labelledby="t d">
  <title id="t">S2 Signal status</title>
  <desc id="d">${esc(answer.label)} Best firmware ${esc(answer.bestFirmware)}. Checked ${esc(fmtDate(answer.checkedAt))}.</desc>
  <rect width="316" height="64" rx="10" fill="#0b0c12"/>
  <rect x="0.5" y="0.5" width="315" height="63" rx="10" fill="none" stroke="#262838"/>
  <rect x="14" y="16" width="32" height="32" rx="7" fill="#7a5cff"/>
  <path d="M21 21h11l6 6v13H21z" fill="#ffffff"/>
  <rect x="26" y="29" width="6" height="1.8" fill="#7a5cff"/>
  <rect x="26" y="33" width="8" height="1.8" fill="#7a5cff"/>
  <text x="58" y="28" fill="#eceef3" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="12" font-weight="700" letter-spacing="1.6">S2 SIGNAL</text>
  <text x="58" y="44" fill="#9297a7" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="8.5" letter-spacing="1.1">SWITCH 2 STATUS</text>
  <text x="196" y="29" fill="${badgeColor}" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="15" font-weight="700" letter-spacing="0.5">${esc(answer.label)}</text>
  <text x="196" y="44" fill="#c9ccd6" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="9" letter-spacing="0.4">best ${esc(answer.bestFirmware)}</text>
</svg>`;

const rssDate = (value) => {
  const date = new Date(`${value}T09:00:00Z`);
  return Number.isNaN(date.getTime()) ? new Date(builtAt).toUTCString() : date.toUTCString();
};

const feedItems = changesSorted
  .slice(0, 30)
  .map((entry) => {
    const touch = (entry.touches || [])[0];
    const link = touch && String(touch.href).startsWith("/") ? `${site.origin}${touch.href}` : `${site.origin}/#changes`;
    const source = (entry.evidence || [])[0];
    const description = `${entry.diff}${source ? ` Source: ${source.name} — ${source.url}` : ""}`;
    return `<item>
      <title>${esc(entry.title)}</title>
      <link>${esc(link)}</link>
      <guid isPermaLink="false">${esc(`${site.origin}/#changes-${entry.date}-${entry.type}-${entry.title}`)}</guid>
      <pubDate>${rssDate(entry.date)}</pubDate>
      <category>${esc(entry.type)}</category>
      <description>${esc(description)}</description>
    </item>`;
  })
  .join("\n    ");

const feedXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${esc(site.name)} — changes</title>
    <link>${esc(`${site.origin}/#changes`)}</link>
    <description>${esc(site.description)}</description>
    <language>en</language>
    <lastBuildDate>${new Date(builtAt).toUTCString()}</lastBuildDate>
    <atom:link xmlns:atom="http://www.w3.org/2005/Atom" href="${esc(`${site.origin}/feed.xml`)}" rel="self" type="application/rss+xml"/>
    ${feedItems}
  </channel>
</rss>
`;

const allRoutes = [
  "/",
  "/games/",
  ...gamesSorted.map((game) => `/games/${game.slug}/`),
  "/projects/",
  ...projectsSorted.map((project) => `/projects/${project.slug}/`),
  "/method/",
];

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${allRoutes
  .map(
    (route) => `  <url>
    <loc>${esc(`${site.origin}${route}`)}</loc>
    <lastmod>${esc(builtAt.slice(0, 10))}</lastmod>
    <changefreq>${route === "/" || route === "/changelog/" ? "daily" : "weekly"}</changefreq>
    <priority>${route === "/" ? "1.0" : route.endsWith("/games/") || route.endsWith("/projects/") ? "0.8" : "0.6"}</priority>
  </url>`
  )
  .join("\n")}
</urlset>
`;

const robotsTxt = `User-agent: *
Allow: /

Sitemap: ${site.origin}/sitemap.xml
`;

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#7a5cff"/><stop offset="1" stop-color="#ff2e7e"/></linearGradient></defs>
  <rect width="64" height="64" rx="14" fill="url(#g)"/>
  <path d="M16 12h24l10 10v30H16z" fill="#ffffff"/>
  <rect x="24" y="26" width="14" height="3.5" fill="#7a5cff"/>
  <rect x="24" y="34" width="20" height="3.5" fill="#7a5cff"/>
</svg>`;

const ogSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${esc(`${site.name} — ${answer.label} Best firmware ${answer.bestFirmware}`)}">
  <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#7a5cff"/><stop offset=".55" stop-color="#ff2e7e"/><stop offset="1" stop-color="#ff8a3d"/></linearGradient></defs>
  <rect width="1200" height="630" fill="#0b0c12"/>
  <rect x="64" y="64" width="1072" height="502" rx="28" fill="#12131c" stroke="#262838"/>
  <rect x="64" y="64" width="10" height="502" rx="5" fill="url(#g)"/>
  <text x="120" y="170" fill="#9297a7" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="28" letter-spacing="3">S2 SIGNAL / SWITCHHACK.COM</text>
  <text x="120" y="300" fill="url(#g)" font-family="Inter Tight, Inter, ui-sans-serif, system-ui, sans-serif" font-size="104" font-weight="800">${esc(answer.label)}</text>
  <text x="120" y="380" fill="#eceef3" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="42" font-weight="600">Best firmware ${esc(answer.bestFirmware)}</text>
  <text x="120" y="455" fill="#c9ccd6" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="30">${esc(answer.headline.slice(0, 82))}${answer.headline.length > 82 ? "…" : ""}</text>
  <text x="120" y="525" fill="#6d7283" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="24">Every answer dated and sourced · No files hosted</text>
</svg>`;

/* -------------------------------------------------------------------------
   CSS: page-template scoping, variable compaction, minification
   ------------------------------------------------------------------------- */

const templateFor = (route) => {
  if (route === "/") return "home";
  if (route === "/games/") return "games";
  if (route.startsWith("/games/")) return "game";
  if (route === "/projects/") return "projects";
  if (route.startsWith("/projects/")) return "project";
  if (route === "/check/") return "check";
  if (route === "/bans/") return "bans";
  if (route === "/physical/") return "physical";
  if (route === "/changelog/") return "changelog";
  if (route === "/method/") return "method";
  return "home";
};

const DYNAMIC_CLASSES = [
  "js",
  "is-active",
  "is-open",
  "is-scrolled",
  "is-live",
  "is-current",
  "is-stale",
  "search-result",
  "search-result-title",
  "search-empty",
  "is-yes",
  "is-partly",
  "is-no",
  "is-wait",
  "is-unverified",
  "is-unknown",
  "is-perfect",
  "is-playable",
  "is-ingame",
  "is-intro",
  "is-loads",
  "is-nothing",
  "is-complete",
  "is-key-card",
  "is-download-required",
  "t0",
  "t1",
  "t2",
  "t3",
  "tone-yes",
  "tone-partly",
  "tone-no",
  "tone-wait",
  "tone-unverified",
  "reached",
];

const topLevelBlocks = (css) => {
  const blocks = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < css.length; index += 1) {
    const char = css[index];
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        blocks.push(css.slice(start, index + 1));
        start = index + 1;
      }
    }
  }
  if (css.slice(start).trim()) blocks.push(css.slice(start));
  return blocks;
};

const filterCss = (css, used) => {
  const output = [];
  for (const raw of topLevelBlocks(css)) {
    const block = raw.trim();
    if (!block) continue;
    if (/^@media\s+print/i.test(block)) continue;
    if (/^@(media|supports)\b/i.test(block)) {
      const open = block.indexOf("{");
      const close = block.lastIndexOf("}");
      const inner = block.slice(open + 1, close);
      const filtered = filterCss(inner, used);
      if (filtered.trim()) output.push(`${block.slice(0, open)}{${filtered}}`);
      continue;
    }
    if (block.startsWith("@")) {
      output.push(block);
      continue;
    }
    const open = block.indexOf("{");
    const selector = block.slice(0, open);
    const classes = [...selector.matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g)].map((match) => match[1]);
    if (!classes.length || classes.some((name) => used.has(name))) output.push(block);
  }
  return output.join("");
};

const cssNoComments = cssSource.replace(/\/\*[\s\S]*?\*\//g, "");

const varNames = [
  ...new Set([
    ...[...cssSource.matchAll(/(?:^|[;{])\s*(--[a-z][a-z0-9-]*)\s*:/g)].map((match) => match[1]),
    ...[...cssSource.matchAll(/var\((--[a-z][a-z0-9-]*)/g)].map((match) => match[1]),
  ]),
]
  .filter((name) => name !== "--value")
  .sort((a, b) => b.length - a.length);
const alphabet = "abcdefghijklmnopqrstuvwxyz";
const varMap = new Map();
varNames.forEach((name, index) => {
  const short = index < 26 ? `--${alphabet[index]}` : `--${alphabet[Math.floor(index / 26) - 1]}${alphabet[index % 26]}`;
  varMap.set(name, short);
});

const renameCssVars = (css) => {
  let output = css;
  for (const [longName, shortName] of varMap) output = output.split(longName).join(shortName);
  return output;
};

const renameHtmlVars = (html) =>
  html.replace(/var\((--[a-z0-9-]+)([,)])/g, (match, name, tail) => `var(${varMap.get(name) || name}${tail}`);

const minifyCss = (css) =>
  css
    .replace(/\s+/g, " ")
    .replace(/\s*([{}:;,>])\s*/g, "$1")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\s*\*\s*/g, "*")
    .replace(/(^|[^\d])0\.(\d)/g, "$1.$2")
    .replace(/(^|[^\w.-])0px/g, (match, prefix) => `${prefix}0`)
    .replace(/@media\s+/g, "@media")
    .replace(/@supports\s+/g, "@supports")
    .replace(/transparent/g, "#0000")
    .replace(/;}/g, "}")
    .trim();

let cssFiles = new Map();

const buildScopedCss = () => {
  const usedByTemplate = new Map();
  for (const { route, html } of pageOutputs) {
    const template = templateFor(route);
    if (!usedByTemplate.has(template)) usedByTemplate.set(template, new Set(DYNAMIC_CLASSES));
    const used = usedByTemplate.get(template);
    for (const match of html.matchAll(/class="([^"]*)"/g)) {
      match[1]
        .split(/\s+/)
        .filter(Boolean)
        .forEach((name) => used.add(name));
    }
  }

  const next = new Map();
  for (const [template, used] of usedByTemplate.entries()) {
    const filtered = minifyCss(renameCssVars(filterCss(cssNoComments, used)));
    const filename = template === "home" ? `signal.${sha(filtered)}.css` : `signal-${template}.${sha(filtered)}.css`;
    next.set(template, { filename, css: filtered });
  }
  cssFiles = next;
};

/* -------------------------------------------------------------------------
   Build
   ------------------------------------------------------------------------- */

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST, { recursive: true });

await writePage("/", homeHtml);
await writePage("/games/", gamesIndexHtml);
for (const game of gamesSorted) {
  await writePage(`/games/${game.slug}/`, gamePage(game));
}
await writePage("/projects/", projectsIndexHtml);
for (const project of projectsSorted) {
  await writePage(`/projects/${project.slug}/`, projectPage(project));
}
await writePage("/method/", methodHtml);

buildScopedCss();
await writeDist("/api/status.json", `${JSON.stringify(statusJson, null, 2)}\n`);
await writeDist("/badge.svg", badgeSvg);
await writeDist("/feed.xml", feedXml);
await writeDist("/sitemap.xml", sitemapXml);
await writeDist("/robots.txt", robotsTxt);
await writeDist("/favicon.svg", faviconSvg);
await writeDist("/og.svg", ogSvg);

/* Legacy route redirects, plus removed game pages. */
const gameRedirects = allGames
  .filter((game) => !featuredSlugs.has(game.slug))
  .map((game) => ({
    from: `/games/${game.slug}/`,
    to: "/games/",
    label: `${game.name} is no longer in the featured game list.`,
  }));
for (const entry of [...redirects, ...gameRedirects]) {
  if (!entry?.from || !entry?.to) continue;
  const from = entry.from.endsWith("/") ? entry.from : `${entry.from}/`;
  const target = entry.to.startsWith("/") ? entry.to : `/${entry.to}`;
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,follow">
  <meta http-equiv="refresh" content="0; url=${esc(target)}">
  <link rel="canonical" href="${esc(`${site.origin}${target}`)}">
  <title>Redirecting — ${esc(site.name)}</title>
  <style>body{font:16px/1.5 ui-sans-serif,system-ui,sans-serif;background:#0b0c12;color:#eceef3;margin:0;display:grid;place-items:center;min-height:100vh}main{max-width:34rem;padding:2rem}a{color:#7a5cff}</style>
</head>
<body>
  <main>
    <p>${esc(entry.label || "This page moved.")}</p>
    <p><a href="${esc(target)}">Continue to ${esc(target)}</a></p>
  </main>
</body>
</html>`;
  await writeDist(`${from.replace(/^\//, "")}index.html`, html);
}

/* Data copies */
await mkdir(join(DIST, "data"), { recursive: true });
const dataFiles = await readdir(DATA_DIR);
for (const file of dataFiles.filter((name) => name.endsWith(".json"))) {
  await cp(join(DATA_DIR, file), join(DIST, "data", file));
}

/* Hashed assets + fonts */
await mkdir(join(DIST, "assets", "css"), { recursive: true });
await mkdir(join(DIST, "assets", "js"), { recursive: true });
await mkdir(join(DIST, "assets", "fonts"), { recursive: true });
for (const { filename, css } of cssFiles.values()) {
  await writeFile(join(DIST, "assets", "css", filename), css, "utf8");
}
await writeFile(join(DIST, "assets", "js", jsFile), jsSource, "utf8");
for (const file of await readdir(join(ASSETS, "fonts"))) {
  await cp(join(ASSETS, "fonts", file), join(DIST, "assets", "fonts", file));
}
await mkdir(join(DIST, "assets", "games"), { recursive: true });
for (const file of await readdir(join(ASSETS, "games"))) {
  await cp(join(ASSETS, "games", file), join(DIST, "assets", "games", file));
}

/* Pages last, so each one can name its scoped stylesheet. */
for (const { route, html } of pageOutputs) {
  const filename = cssFiles.get(templateFor(route)).filename;
  const finalHtml = renameHtmlVars(html).replaceAll(cssPlaceholder, filename);
  await writePageFile(route, finalHtml);
}

const pageCount = pages.length;
const htmlBytes = (await Promise.all(pages.map((route) => readFile(join(DIST, route === "/" ? "index.html" : `${route.replace(/^\//, "")}index.html`))))).reduce(
  (sum, buffer) => sum + buffer.byteLength,
  0
);
const cssSizes = [...cssFiles.values()].map(({ css }) => Buffer.byteLength(css));
const cssMin = Math.min(...cssSizes);
const cssMax = Math.max(...cssSizes);

console.log(`S2 Signal built at ${fmtDateTime(builtAt)}`);
console.log(`  pages: ${pageCount}`);
console.log(`  games: ${games.length}, projects: ${projects.length}, changes: ${changesSorted.length}, bans: ${bans.length}`);
console.log(`  HTML: ${(htmlBytes / 1024).toFixed(1)} KB across pages`);
console.log(`  CSS:  ${cssFiles.size} page-scoped files, ${(cssMin / 1024).toFixed(1)}–${(cssMax / 1024).toFixed(1)} KB each`);
console.log(`  JS:   ${jsFile} (${(Buffer.byteLength(jsSource) / 1024).toFixed(1)} KB)`);
console.log(`  output: ${DIST}`);
