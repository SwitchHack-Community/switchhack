import { createHash } from "node:crypto";

/* -------------------------------------------------------------------------
   Small formatting utilities
   ------------------------------------------------------------------------- */

export const esc = (value) =>
  String(value == null ? "" : value).replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });

export const attr = esc;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const asDate = (value) => {
  if (!value) return null;
  const raw = String(value);
  const date = new Date(raw.length === 10 ? `${raw}T00:00:00Z` : raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const fmtDate = (value) => {
  const date = asDate(value);
  if (!date) return "Unknown";
  return `${String(date.getUTCDate()).padStart(2, "0")} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};

export const fmtDayMonth = (value) => {
  const date = asDate(value);
  if (!date) return "—";
  return `${String(date.getUTCDate()).padStart(2, "0")} ${MONTHS[date.getUTCMonth()]}`;
};

export const fmtYear = (value) => {
  const date = asDate(value);
  return date ? String(date.getUTCFullYear()) : "—";
};

export const fmtDateTime = (value) => {
  const date = asDate(value);
  if (!date) return "Unknown";
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mi = String(date.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi} UTC`;
};

export const fmtNumber = (value) => {
  if (value == null || value === "") return "Unknown";
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return number.toLocaleString("en-US");
};

export const hoursBetween = (earlier, later) => {
  const a = asDate(earlier);
  const b = asDate(later);
  if (!a || !b) return null;
  return (b.getTime() - a.getTime()) / 3600000;
};

export const humanAge = (iso, nowIso) => {
  const hours = hoursBetween(iso, nowIso);
  if (hours == null) return "Unknown age";
  if (hours < 1) return "under an hour ago";
  if (hours < 24) return `${Math.round(hours)}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
};

/* -------------------------------------------------------------------------
   Vocabulary
   ------------------------------------------------------------------------- */

export const STATE_LABELS = {
  yes: "Yes",
  partly: "Partly",
  no: "No",
  wait: "Wait",
  unverified: "Unverified",
};

export const STATE_WORDS = {
  yes: "YES",
  partly: "PARTLY",
  no: "NO",
  wait: "WAIT",
  unverified: "UNVERIFIED",
};

export const GAME_LABELS = {
  perfect: "Perfect",
  playable: "Playable",
  ingame: "In-game",
  intro: "Intro",
  loads: "Loads",
  nothing: "Nothing",
  unknown: "Unknown",
};

export const FORMAT_LABELS = {
  complete: "Complete on cart",
  "key-card": "Key card",
  "download-required": "Download required",
  unknown: "Unknown",
};

export const KIND_LABELS = {
  exploit: "Exploit",
  homebrew: "Homebrew",
  backups: "Backups",
  cfw: "CFW",
  modchip: "Modchip",
  emulation: "Emulation",
  recomp: "Recomp",
  other: "Other",
};

export const STAGE_ORDER = ["announced", "proof", "entry", "homebrew", "backups", "persistence", "coldboot", "daily"];

export const STAGE_SCORES = {
  announced: 0,
  proof: 10,
  entry: 25,
  homebrew: 40,
  backups: 55,
  persistence: 70,
  coldboot: 85,
  daily: 100,
};

export const STAGE_LABELS = {
  announced: "Announced",
  proof: "Proof",
  entry: "Entry",
  homebrew: "Homebrew",
  backups: "Backups",
  persistence: "Persistence",
  coldboot: "Coldboot",
  daily: "Daily driver",
};

export const STAGE_NOTES = {
  announced: "A name and a claim.",
  proof: "One public demonstration.",
  entry: "A repeatable way in.",
  homebrew: "Userland homebrew runs.",
  backups: "Backup loading works.",
  persistence: "Survives a reboot.",
  coldboot: "Starts from power-off.",
  daily: "A normal-use path.",
};

export const BAN_KIND_LABELS = { ban: "Ban", brick: "Brick", warning: "Warning" };
export const BAN_STATE_LABELS = { active: "Active", reversed: "Reversed", episodic: "Episodic", brick: "Brick" };
export const BAN_SCOPE_LABELS = { mass: "Mass", isolated: "Isolated", unknown: "Unknown" };

/* -------------------------------------------------------------------------
   Icons — simple primitives, drawn for this project
   ------------------------------------------------------------------------- */

const ICONS = {
  arrow: '<path d="M5 12h13M13 6l6 6-6 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  warn: '<path d="M12 4.5l8.5 15h-17z"/><path d="M12 10v4"/><circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none"/>',
  link: '<path d="M10.5 13.5a4 4 0 005.6 0l2.8-2.8a4 4 0 10-5.6-5.6l-1.4 1.4"/><path d="M13.5 10.5a4 4 0 00-5.6 0l-2.8 2.8a4 4 0 105.6 5.6l1.4-1.4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  console: '<rect x="3" y="7" width="18" height="10" rx="2.5"/><path d="M7 12h4M9 10v4"/><circle cx="16" cy="11" r=".9" fill="currentColor" stroke="none"/><circle cx="18.2" cy="13.2" r=".9" fill="currentColor" stroke="none"/>',
  chip: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
  shield: '<path d="M12 3l7 3v6c0 4-2.9 6.4-7 8-4.1-1.6-7-4-7-8V6z"/><path d="M9 12l2 2 4-4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z"/>',
  theme: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16a8 8 0 000-16" fill="currentColor" stroke="none"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7a2 2 0 002 2h3"/>',
  rss: '<path d="M5 19h.01"/><path d="M5 12a7 7 0 017 7"/><path d="M5 5a14 14 0 0114 14"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M19 13v5a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2h5"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>',
  rows: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8" fill="currentColor" stroke="none"/>',
  docs: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h6"/>',
  flag: '<path d="M5 21V4"/><path d="M5 5h11l-2 3 2 3H5"/>',
  ban: '<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/>',
  bell: '<path d="M6 9a6 6 0 1112 0c0 4 1.5 5.5 1.5 5.5h-15S6 13 6 9z"/><path d="M10 18.5a2.2 2.2 0 004 0"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
};

export const icon = (name, size = 24, className = "") => {
  const body = ICONS[name] || ICONS.link;
  return `<svg class="${className}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
};

export const mark = (size = 20) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none"><path d="M5 4h9l5 5v11H5z" fill="currentColor"/><rect x="8" y="9" width="7" height="1.8" fill="var(--accent)"/><rect x="8" y="13" width="10" height="1.8" fill="var(--accent)"/></svg>`;

/* -------------------------------------------------------------------------
   Tags
   ------------------------------------------------------------------------- */

export const stateTag = (state, kind = "answer") => {
  const label = kind === "game" ? GAME_LABELS[state] || "Unknown" : STATE_LABELS[state] || "Unknown";
  return `<span class="state-tag is-${esc(state)}">${esc(label)}</span>`;
};

export const formatTag = (format) =>
  `<span class="format-tag is-${esc(format)}">${esc(FORMAT_LABELS[format] || "Unknown")}</span>`;

export const stageTag = (stage) => `<span class="stage-tag">${esc(STAGE_LABELS[stage] || stage)}</span>`;

export const typeTag = (type) => `<span class="type-tag is-${esc(type)}">${esc(type)}</span>`;

export const seedTag = (site) => (site.seed ? `<span class="seed-note">Seed data</span>` : "");

/* -------------------------------------------------------------------------
   Evidence
   ------------------------------------------------------------------------- */

export const evidenceDrawer = (evidence, options = {}) => {
  const list = Array.isArray(evidence) ? evidence : [];
  const label = options.label || "Evidence";
  const id = options.id ? ` id="${esc(options.id)}"` : "";
  const open = options.open ? " open" : "";
  const extra = options.className ? ` ${options.className}` : "";
  const items = list.length
    ? `<ol class="evidence-list">${list
        .map(
          (item, index) => `<li>
            <span class="ev-index">${String(index + 1).padStart(2, "0")}</span>
            <span>
              <a href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.name)}<span class="visually-hidden"> (opens in a new tab)</span></a>
              <span class="ev-meta">T${esc(item.tier)} · ${esc(item.kind)} · ${esc(fmtDate(item.observedOn))}</span>
            </span>
          </li>`
        )
        .join("")}</ol>`
    : `<p class="evidence-empty">No public source recorded yet.</p>`;
  return `<details class="evidence-drawer${extra}"${id}${open}>
    <summary><span class="drawer-plus" aria-hidden="true"></span>${esc(label)} <span class="mono-meta">${list.length}</span></summary>
    ${items}
  </details>`;
};

export const sourceGroups = (evidence, ctx, headingLevel = 3) => {
  if (!evidence || !evidence.length) {
    return `<div class="empty-slab">${icon("link")}<h3>No sources yet</h3><p>This answer is waiting on a public source.</p></div>`;
  }
  const seen = new Set();
  const tiers = new Map();
  evidence.forEach((item) => {
    const key = `${item.tier}|${item.url}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (!tiers.has(item.tier)) tiers.set(item.tier, []);
    tiers.get(item.tier).push(item);
  });
  const heading = `h${headingLevel}`;
  return [...tiers.entries()]
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([tier, items]) => {
      const tierName = ctx.sources.tiers[String(tier)] || `Tier ${tier}`;
      return `<div class="source-group">
        <${heading}><span class="tier-badge t${esc(tier)}">T${esc(tier)}</span> ${esc(tierName)}</${heading}>
        <ul>${items
          .sort((a, b) => String(a.name).localeCompare(String(b.name)))
          .map(
            (item) => `<li>
              <span class="tier-badge t${esc(item.tier)}">T${esc(item.tier)}</span>
              <span>
                <a href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.name)}<span class="visually-hidden"> (opens in a new tab)</span></a>
                <span class="src-date">${esc(item.kind)} · observed ${esc(fmtDate(item.observedOn))}</span>
              </span>
            </li>`
          )
          .join("")}</ul>
      </div>`;
    })
    .join("");
};

/* -------------------------------------------------------------------------
   Meter
   ------------------------------------------------------------------------- */

export const meter = (score, options = {}) => {
  const value = Math.max(0, Math.min(100, Number(score) || 0));
  const large = options.large ? " meter--large" : "";
  const ticks = STAGE_ORDER.map((stage) => `<span style="left:${STAGE_SCORES[stage]}%"></span>`).join("");
  const labels = options.labels
    ? `<div class="meter-labels" aria-hidden="true">${STAGE_ORDER.map(
        (stage) => `<span class="${STAGE_SCORES[stage] <= value ? "reached" : ""}" title="${esc(STAGE_LABELS[stage])} ${STAGE_SCORES[stage]}">${esc(STAGE_LABELS[stage])}</span>`
      ).join("")}</div>`
    : "";
  return `<div class="meter${large}" role="img" aria-label="Stage score ${value} out of 100">
    <div class="meter-track"><div class="meter-fill" style="--value:${value}%"></div></div>
    <div class="meter-ticks" aria-hidden="true">${ticks}</div>
  </div>${labels}`;
};

/* -------------------------------------------------------------------------
   Checked line
   ------------------------------------------------------------------------- */

export const checkedLine = (checkedAt, ctx, options = {}) => {
  const windowHours = options.freshnessHours || 24;
  const age = hoursBetween(checkedAt, ctx.builtAt);
  const stale = age != null && age > windowHours;
  return `<span class="checked-line${stale ? " is-stale" : ""}">${icon("clock", 13)} Updated ${esc(humanAge(checkedAt, ctx.builtAt))}</span>${
    stale ? `<span class="state-tag is-partly" title="The answer is older than this page's freshness window">Stale — checked ${esc(humanAge(checkedAt, ctx.builtAt))}</span>` : ""
  }`;
};

/* -------------------------------------------------------------------------
   Shell
   ------------------------------------------------------------------------- */

const isActive = (href, path) => (href === "/" ? path === "/" : path === href || path.startsWith(href));

const header = (ctx, path) => {
  const { site, answer } = ctx;
  const checked = fmtDateTime(ctx.lastUpdated || answer.checkedAt).replace(" UTC", " UTC");
  return `<header class="site-header" data-site-header>
    <div class="header-inner">
      <a class="wordmark" href="/" aria-label="${esc(site.name)} home">
        <span class="wordmark-mark" aria-hidden="true">S2</span>
        <span class="wordmark-text"><span class="wordmark-name">SIGNAL</span><span class="wordmark-sub">SWITCH 2</span></span>
      </a>
      <nav class="nav-rail" aria-label="Primary">
        ${site.nav
          .map(
            (item) =>
              `<a class="nav-link" href="${esc(item.href)}"${isActive(item.href, path) ? ' aria-current="page"' : ""}>${esc(item.label)}</a>`
          )
          .join("")}
      </nav>
      <div class="header-tools">
        <span class="freshness" title="Answer updated ${esc(checked)}"><span class="live-dot" aria-hidden="true"></span>Updated ${esc(humanAge(ctx.lastUpdated || answer.checkedAt, ctx.builtAt))}</span>
        <details class="theme-switch" data-theme-switch>
          <summary aria-label="Choose color theme" title="Choose color theme">${icon("theme", 18)}</summary>
          <div class="theme-menu" role="group" aria-label="Color theme">
            <button class="theme-option" type="button" data-theme-choice="light" aria-pressed="true">Light <span class="tick" aria-hidden="true"></span></button>
            <button class="theme-option" type="button" data-theme-choice="dark" aria-pressed="false">Dark <span class="tick" aria-hidden="true"></span></button>
            <button class="theme-option" type="button" data-theme-choice="system" aria-pressed="false">System <span class="tick" aria-hidden="true"></span></button>
          </div>
        </details>
        <a class="button button-primary header-cta" href="/#check">${icon("console", 16)}<span class="cta-long">Check my console</span><span class="cta-short">Check</span></a>
      </div>
    </div>
  </header>`;
};

const footer = (ctx) => {
  const { site } = ctx;
  return `<footer class="site-footer">
    <div class="footer-inner">
      <div class="footer-brand">
        <a class="wordmark" href="/" aria-label="${esc(site.name)} home">
          <span class="wordmark-mark" aria-hidden="true">${mark(18)}</span>
          <span class="wordmark-text"><span class="wordmark-name">SIGNAL</span><span class="wordmark-sub">SWITCH 2</span></span>
        </a>
        <p class="disclaimer">${esc(site.disclaimer)}</p>
        <p class="no-files">No files hosted. Facts and links only. ${seedTag(site)}</p>
      </div>
      <div class="footer-meta">
        <nav class="footer-links" aria-label="Footer">
          <a href="/games/">Games</a>
          <a href="/projects/">Scene</a>
          <a href="/method/">Method</a>
          <a href="/method/#sources">Sources</a>
          <a href="/method/#legal">Legal</a>
          <a href="/api/status.json">API</a>
          <a href="/feed.xml">RSS</a>
          <a href="https://github.com/SwitchHack-Community/switchhack" target="_blank" rel="noopener">GitHub</a>
        </nav>
        <p class="footer-build">Built ${esc(fmtDateTime(ctx.builtAt))}<br>${esc(ctx.builtLabel)} · Theme is stored on this device. <a href="/sitemap.xml">Sitemap</a></p>
      </div>
    </div>
  </footer>`;
};

export const layout = (ctx, options) => {
  const { site } = ctx;
  const path = options.path || "/";
  const canonical = `${site.origin}${path}`;
  const css = `/assets/css/${ctx.cssFile}`;
  const js = `/assets/js/${ctx.jsFile}`;
  const title = options.title;
  const description = options.description;
  const robots = options.robots || "index,follow";
  const bodyClass = options.bodyClass ? ` class="${esc(options.bodyClass)}"` : "";
  const jsonLd = options.jsonLd
    ? `<script type="application/ld+json">${JSON.stringify(options.jsonLd).replace(/</g, "\\u003c")}</script>`
    : "";
  const themeBoot = `(function(){var d=document.documentElement;try{var p=localStorage.getItem("s2s-theme")||"light";var m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches;var t=p==="system"?(m?"light":"dark"):p;d.dataset.theme=t;d.dataset.themePref=p;d.style.colorScheme=t;}catch(e){}d.classList.add("js");})();`;

  return `<!doctype html>
<html lang="en" data-theme="light" data-theme-pref="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(canonical)}">
  <meta name="robots" content="${esc(robots)}">
  <meta name="theme-color" content="#ffffff">
  <meta name="color-scheme" content="dark light">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${esc(site.name)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:image" content="${esc(`${site.origin}/og.svg`)}">
  <meta property="og:image:alt" content="${esc(`${site.name} — ${site.tagline}`)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${esc(`${site.origin}/og.svg`)}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="alternate" type="application/rss+xml" title="${esc(site.name)} changelog" href="/feed.xml">
  <link rel="preload" href="/assets/fonts/inter-tight-latin-var.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="${css}">
  <script>${themeBoot}</script>
  ${jsonLd}
</head>
<body${bodyClass}>
  <a class="skip-link" href="#main">Skip to content</a>
  ${header(ctx, path)}
  <main id="main">
    <noscript><div class="page-shell"><p class="no-script-note">JavaScript is off. The static answers are still readable; filtering, search, and the firmware switcher are disabled.</p></div></noscript>
    ${options.body}
  </main>
  ${footer(ctx)}
  <script type="module" src="${js}"></script>
</body>
</html>
`;
};

/* -------------------------------------------------------------------------
   Shared blocks
   ------------------------------------------------------------------------- */

export const breadcrumb = (items) => `<nav class="breadcrumb" aria-label="Breadcrumb">${items
  .map((item, index) => {
    const last = index === items.length - 1;
    if (last) return `<span aria-current="page">${esc(item.label)}</span>`;
    return `<a href="${esc(item.href)}">${esc(item.label)}</a><span class="crumb-sep" aria-hidden="true">/</span>`;
  })
  .join("")}</nav>`;

export const projectTile = (project, ctx) => {
  const unlockList = project.unlocks || [];
  const unlocks = unlockList.length
    ? `${unlockList.slice(0, 3).join(", ")}${unlockList.length > 3 ? ` +${unlockList.length - 3} more` : ""}`
    : "Nothing public yet.";
  const blocker = (project.blockers && project.blockers[0]) || "No blocker listed.";
  return `<article class="project-tile" data-project-kind="${esc(project.kind)}">
    <div class="project-tile-head">
      <div>
        <h3><a href="/projects/${esc(project.slug)}/">${esc(project.name)}</a></h3>
        <span class="project-kind">${esc(KIND_LABELS[project.kind] || project.kind)} · ${esc(project.host || "repo")}</span>
      </div>
      ${stageTag(project.stage)}
    </div>
    <div class="score-line">
      <span class="score-num">${esc(project.score)}</span>
      <span class="score-denom">/100</span>
      <span class="score-word">${esc(STAGE_LABELS[project.stage] || project.stage)}</span>
    </div>
    ${meter(project.score)}
    <p class="unlock-line"><span class="mono-label">Unlocks</span><span>${esc(unlocks)}</span></p>
    <p class="blocker-line"><span class="mono-label">Blocker</span><span>${esc(blocker)}</span></p>
    <div class="project-tile-foot">
      <span>${/^v/i.test(String(project.latest.version || "")) ? "" : /^\d/.test(String(project.latest.version || "")) ? "v" : ""}${esc(project.latest.version)} · ${esc(fmtNumber(project.latest.downloads))} dl<span class="tile-meta">Released ${esc(fmtDate(project.latest.publishedOn))} · changed ${esc(fmtDate(project.momentum.lastCommit))} · checked ${esc(fmtDate(project.checkedAt))}</span></span>
      <a class="tile-relative" href="/projects/${esc(project.slug)}/#sources">Evidence</a>
    </div>
  </article>`;
};

export const gameRow = (game) => {
  const year = fmtYear(game.releasedOn);
  const evidenceCount = (game.switchLane.evidence || []).length + (game.pcLane.evidence || []).length + (game.physical.evidence || []).length;
  return `<a class="game-row" href="/games/${esc(game.slug)}/" data-game-row
    data-name="${esc(game.name)}"
    data-aliases="${esc((game.aliases || []).join(" "))}"
    data-switch="${esc(game.switchLane.state)}"
    data-pc="${esc(game.pcLane.state)}"
    data-physical="${esc(game.physical.format)}"
    data-year="${esc(year)}"
    data-checked="${esc(game.checkedAt)}">
    <span class="game-main">
      <span class="game-title">${esc(game.name)}</span>
      <span class="game-meta">${esc(year)} · ${esc(game.publisher)}</span>
    </span>
    <span class="game-lane"><span class="cell-label">Switch 2</span>${stateTag(game.switchLane.state, "answer")}</span>
    <span class="game-lane"><span class="cell-label">PC</span>${stateTag(game.pcLane.state, "game")}</span>
    <span class="game-lane"><span class="cell-label">Physical</span>${formatTag(game.physical.format)}</span>
    <span class="game-checked"><span>Checked ${esc(fmtDate(game.checkedAt))}</span><span>${evidenceCount} sources</span></span>
  </a>`;
};

export const changeItem = (entry, ctx) => {
  const touches = (entry.touches || [])
    .map((touch) =>
      String(touch.href || "").startsWith("http")
        ? `<a class="touch-link" href="${esc(touch.href)}" target="_blank" rel="noopener">${esc(touch.label)}</a>`
        : `<a class="touch-link" href="${esc(touch.href)}">${esc(touch.label)}</a>`
    )
    .join("");
  const firstEvidence = (entry.evidence || [])[0];
  const evidence = firstEvidence
    ? `<a class="change-evidence" href="${esc(firstEvidence.url)}" target="_blank" rel="noopener">${icon("external", 12)} ${esc(firstEvidence.name)}<span class="visually-hidden"> (opens in a new tab)</span></a>`
    : `<span class="change-evidence">No source</span>`;
  return `<article class="change-item" data-change-type="${esc(entry.type)}">
    <time class="change-date" datetime="${esc(entry.date)}"><strong>${esc(fmtDayMonth(entry.date))}</strong>${esc(fmtYear(entry.date))}</time>
    <div class="change-rule" aria-hidden="true"></div>
    <div class="change-body">
      ${typeTag(entry.type)}
      <h3 class="change-title">${esc(entry.title)}</h3>
      <p class="change-diff">${esc(entry.diff)}</p>
      <div class="change-touches">${touches}${evidence}</div>
    </div>
  </article>`;
};

export const banMini = (event, ctx) => {
  const evidence = (event.evidence || [])[0];
  return `<article class="ban-mini${event.state === "active" ? " is-active" : ""}">
    <time class="ban-mini-date" datetime="${esc(event.date)}">${esc(fmtDate(event.date))}</time>
    <span class="ban-code">${event.code === "unknown" ? "code unknown" : `Code ${esc(event.code)}`}</span>
    <p>${esc(event.summary)}<span>Firmware ${esc(event.firmware)} · ${esc(BAN_SCOPE_LABELS[event.scope] || event.scope)}</span></p>
    <div class="ban-mini-side">
      <span class="state-tag is-${event.kind === "brick" ? "no" : event.state === "reversed" ? "yes" : event.state === "active" ? "partly" : "wait"}">${esc(BAN_STATE_LABELS[event.state] || event.state)}</span>
      ${evidence ? `<a class="ledger-src" href="${esc(evidence.url)}" target="_blank" rel="noopener" aria-label="${esc(evidence.name)} (opens in a new tab)">${icon("external", 14)}</a>` : ""}
    </div>
  </article>`;
};

export const ledgerRow = (event, ctx) => {
  const evidence = (event.evidence || [])[0];
  const stateClass = event.kind === "brick" ? "no" : event.state === "reversed" ? "yes" : event.state === "active" ? "partly" : "wait";
  return `<article class="ledger-row" data-ban-row data-kind="${esc(event.kind)}" data-state="${esc(event.state)}" data-code="${esc(event.code)}">
    <span class="ledger-date"><span class="cell-label">Date</span><strong>${esc(fmtDayMonth(event.date))}</strong>${esc(fmtYear(event.date))}</span>
    <span class="ledger-code${event.code === "unknown" ? " is-unknown" : ""}"><span class="cell-label">Code</span>${event.code === "unknown" ? "Unknown" : esc(event.code)}</span>
    <span class="ledger-fw"><span class="cell-label">Firmware</span>${esc(event.firmware)}</span>
    <span class="ledger-scope"><span class="cell-label">Scope</span>${esc(BAN_SCOPE_LABELS[event.scope] || event.scope)}</span>
    <span><span class="cell-label">Status</span><span class="state-tag is-${stateClass}">${esc(BAN_STATE_LABELS[event.state] || event.state)}</span></span>
    <span class="ledger-summary">${esc(event.summary)}<span class="ledger-note">${esc(event.notes)}</span></span>
    ${evidence ? `<a class="ledger-src" href="${esc(evidence.url)}" target="_blank" rel="noopener" aria-label="${esc(evidence.name)} (opens in a new tab)">${icon("external", 14)}</a>` : `<span></span>`}
  </article>`;
};

/* -------------------------------------------------------------------------
   Shared page bits
   ------------------------------------------------------------------------- */

export const sectionHead = (eyebrow, title, intro, link) => `<div class="band-head">
  <div class="band-head-copy">
    ${eyebrow ? `<p class="mono-label">${esc(eyebrow)}</p>` : ""}
    <h2 class="band-title"${eyebrow ? ' style="margin-top:10px"' : ""}>${title}</h2>
    ${intro ? `<p class="band-intro">${intro}</p>` : ""}
  </div>
  ${link || ""}
</div>`;

export const sourceNote = (ctx, href = "/method/#sources") =>
  `<p class="source-note">Every claim links to a source. Last build ${esc(fmtDateTime(ctx.builtAt))}. <a href="${href}">How sources are tiered</a>. ${ctx.site.seed ? "Seed data: values are plausible, not live." : ""}</p>`;

export const sha = (value) => createHash("sha256").update(value).digest("hex").slice(0, 8);
