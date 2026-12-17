import { needsPcReview } from "./selection.mjs";
import { normalizeTitle } from "./refresh-utils.mjs";

// Older releases need a separate Switch 2 test to distinguish the edition.
const SWITCH_2_LAUNCH = "2025-06-05";
const desktop = ["desktop", "launcher", "modestHardware", "native", "completion", "repeatable"];
const consoleFeatures = ["fileMods", "personalCopy", "systemServices", "backup", "restore"];
const date = s => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s);
const playable = state => ["perfect", "playable"].includes(state);
const titleKey = title => normalizeTitle(String(title).replace(/\s+v?\d+\.\d+(?:\.\d+)*$/i, ""));

export function validateBenchmark(b, today) {
  if (!Number.isSafeInteger(b.version) || b.version < 2 || !["preview", "active"].includes(b.display) ||
      !date(b.asOf) || b.asOf > today || !date(b.reviewOn) || b.reviewOn <= b.asOf || "games" in b)
    throw Error("Invalid scene method version, dates or fixed game roster");
  for (const c of b.capabilities) {
    if (![...desktop, ...consoleFeatures].includes(c.key) || !c.project || !/^\d+$/.test(c.identity) ||
        !/^https:\/\//.test(c.source) || !date(c.reviewedOn) || c.reviewedOn > today ||
        (["native", "completion", "repeatable"].includes(c.key) && !c.game) ||
        (consoleFeatures.includes(c.key) && !c.firmware))
      throw Error("Invalid capability review for " + c.key);
  }
}

// Identity aliases are not a membership list. Keep different editions separate
// unless both sources explicitly identify the same Switch 2 release.
const aliases = new Map([
  ["pokopia", "pokemon pokopia"],
  ["switch sports resort 2", "nintendo switch sports resort"],
  ["super mario bros wonder meetup in bellabel park", "super mario bros wonder"],
  ["kirby and the forgotten land star crossed world", "kirby and the forgotten land"],
]);
function keyFor(title) {
  const key = titleKey(title.replace(/\s*\(nintendo switch 2 edition.*\)$/i, "").replace(/\s*[–—-] switch 2 edition$/i, ""));
  return aliases.get(key) || key;
}

function pcResult(g, active) {
  const lane = g?.pcLane;
  if (!lane || needsPcReview(lane) || !active.some(p => p.name === lane.best?.project && ["emulation","recomp"].includes(p.kind))) return;
  const evidence = lane.evidence.find(e => (e.tier <= 1 && ["wiki", "report", "repo"].includes(e.kind)) ||
    (e.id === "lichii-" + g.slug && lane.attributed && lane.reports >= 5));
  if (evidence && lane.state !== "unknown") return { state: lane.state, source: evidence.url };
}

// The workload comes from published Switch 2 tests, including unsuccessful
// attempts and games with no SwitchHack page. Never import Switch 1 rows.
function attempts(reports, games, compat, active, today) {
  const groups = new Map();
  const catalog = new Map(games.map(g => [g.slug, g]));
  const byName = new Map();
  for (const g of games) {
    const key = keyFor(g.name);
    byName.set(key, byName.has(key) ? null : g);
  }
  function group(title, game) {
    const key = keyFor(title);
    if (!key || game?.releasedOn > today) return;
    if (!groups.has(key)) groups.set(key, { id: key, name: title, game, reports: new Set(), tests: [] });
    return groups.get(key);
  }
  for (const r of reports) {
    if (!(r.reports > 0) || !r.title || !r.url || !date(r.latestAt?.slice(0, 10)) || r.latestAt.slice(0, 10) > today) continue;
    const g = catalog.get(r.slug) || byName.get(keyFor(r.title));
    group(r.title, g)?.reports.add(r.url);
  }

  const sources = new Map(compat.sources.filter(s => s.tier === 0 && s.status === 200).map(s => [s.id, s.url]));
  for (const t of compat.rows) {
    if (t.lane !== "switch2" || t.stale || !sources.has(t.source) || !["yes","partly","no"].includes(t.state)) continue;
    const g = byName.get(keyFor(t.title));
    group(t.title, g)?.tests.push({ state: t.state, source: sources.get(t.source) });
  }

  // Titles with a specific, sourced grade can enter immediately, including
  // README results. Physical listings, dates and generic news never qualify.
  for (const g of games) {
    if (!date(g.releasedOn) || g.releasedOn > today || g.releasedOn < SWITCH_2_LAUNCH) continue;
    const sw = g.switchLane;
    const explicit = sw.firmware && sw.firmware !== "unknown" && !/^Donor game/i.test(sw.method)
      && sw.state !== "unverified" && sw.evidence.find(e => e.tier === 0 && ["repo","release"].includes(e.kind));
    if (explicit) group(g.name, g).tests.push({ state: sw.state, source: explicit.url });
    if (pcResult(g, active)) group(g.name, g);
  }

  const rows = [];
  for (const { id, name, game, reports, tests } of groups.values()) {
    const pc = game && date(game.releasedOn) && game.releasedOn <= today &&
      (game.releasedOn >= SWITCH_2_LAUNCH || reports.size) ? pcResult(game, active) : null;
    const states = new Set(tests.map(t => t.state));
    rows.push({
      id, slug: game?.slug || null, name, attempts: [...reports].sort(), pc: pc?.state || "unknown",
      console: states.size === 1 ? [...states][0] : "unverified", conflict: states.size > 1,
      pcSource: pc?.source || null, consoleSources: [...new Set(tests.map(t => t.source))].sort(),
    });
  }
  if (!rows.length) throw Error("No usable game attempt data");
  return rows.sort((a,b) => a.id.localeCompare(b.id));
}

// A separate concentration check answers "where is the interest?" without
// confusing submissions with unique players or votes for compatibility.
function attention(reports, rows) {
  const indexed = new Map(reports.map(r => [r.url, r.reports]));
  const titles = rows.filter(r => r.attempts.length).map(row => ({
    name: row.name, count: row.attempts.reduce((n, url) => n + indexed.get(url), 0),
    covered: playable(row.pc),
  })).sort((a,b) => b.count - a.count || a.name.localeCompare(b.name));
  if (!titles.length) return null;
  const total = list => list.reduce((n, r) => n + r.count, 0);
  return {
    titles: titles.length, reports: total(titles), mostReported: titles[0],
    coveredTitles: titles.filter(t => t.covered).length,
    coveredReports: total(titles.filter(t => t.covered)),
  };
}

const check = (id, name, passed) => ({ id, name, credit: Number(Boolean(passed)) });
export const targeted = (row, lane) => lane === "pc"
  ? row.attempts.length > 0 || row.pc !== "unknown" : row.consoleSources.length > 0;

function breadth(rows, lane, eligible) {
  const attempted = rows.filter(r => targeted(r, lane));
  const successes = attempted.filter(r => lane === "pc" ? playable(r.pc) : r.console === "yes");
  return { id: "breadth", name: "Breadth of working results", credit: eligible && attempted.length ? successes.length / attempted.length : 0,
    demonstrated: successes.length, attempted: attempted.length, eligible };
}

// One unit per user-facing test. Only the breadth test can earn fractional
// credit. Adding data sources, titles, projects or versions adds no tests.
function bar(id, title, parts) {
  const count = parts.reduce((n, p) => n + p.inputs.length, 0);
  const weight = 100 / count;
  for (const part of parts) {
    part.points = part.inputs.reduce((s, i) => s + i.credit * weight, 0);
    part.weight = weight * part.inputs.length;
  }
  return { id, title, points: Math.min(100, parts.reduce((s, p) => s + p.points, 0)), parts };
}
const part = (id, name, rule, ...inputs) => ({ id, name, rule, inputs });

export function sceneScore({ benchmark: b, games, projects, firmware, pcEvidence, compat, today }) {
  validateBenchmark(b, today);
  const active = projects.projects.filter(p => !p.archived && !p.repoStatus && p.repositoryIdentity);
  const reviewed = firmware.releases.filter(r => ["yes", "no", "partly"].includes(r.state) &&
    r.releasedOn <= today && r.evidence?.some(e => e.tier === 0))
    .sort((a,b) => a.version.localeCompare(b.version, "en", { numeric: true }));
  if (!reviewed.length) throw Error("No reviewed firmware");
  const full = reviewed.filter(r => r.state === "yes");
  const current = reviewed.at(-1);
  const capabilities = b.capabilities.filter(c => active.some(p =>
    p.slug === c.project && p.repositoryIdentity.id === c.identity) &&
    (!c.firmware || full.some(r => r.version === c.firmware)));
  const has = (key, match = () => true) => capabilities.some(c => c.key === key && match(c));
  const rows = attempts(pcEvidence.reports, games.games, compat, active, today);
  const general = active.filter(p => p.kind === "emulation" && has("desktop", c => c.project === p.slug));
  const simple = general.some(p => ["launcher", "modestHardware"].every(k => has(k, c => c.project === p.slug)));
  const wins = new Set(rows.filter(r => playable(r.pc)).map(r => r.slug));
  const completed = capabilities.filter(c => c.key === "completion" && wins.has(c.game) &&
    games.games.some(g => g.slug === c.game && active.some(p => p.slug === c.project && p.name === g.pcLane.best?.project)));
  const pc = bar("pc", "On PC", [
    part("setup", "PC setup", "A launcher for one game helps that game alone. The easier setup test requires both capabilities on the same emulator.",
      check("desktop", "Public desktop emulator", general.length),
      check("simple", "Guided setup on modest hardware", simple)),
    part("access", "Access to game files", "Each result needs direct evidence of access to a personal copy. A release date or console loader result cannot establish this.",
      check("copy", "A documented route on supported hardware", has("personalCopy")),
      check("current", "A route on the latest reviewed firmware", has("personalCopy", c => c.firmware === current.version))),
    part("play", "Playing games", "Playable or Perfect qualifies. Menus, first scenes and in-game tests remain visible without implying normal play.",
      check("example", "A released game is playable", wins.size), breadth(rows, "pc", true)),
    part("reliability", "Finishing games", "A high frame rate or a compatibility label cannot prove an entire playthrough. Repeat tests must cover the same game and project.",
      check("finish", "A documented start-to-finish test", completed.length),
      check("repeat", "Completion reproduced across PC configurations", completed.some(c =>
        has("repeatable", d => c.project === d.project && c.game === d.game)))),
  ]);

  // No mixing a donor-free route on one version with a PC-free route on another.
  const easy = [...full].sort((a, b) => requirements(a) - requirements(b))[0];
  function requirements(r) { return Number(r.donorGameRequired !== false) + Number(r.pcRequired !== false); }
  const homebrew = full.length > 0;
  const console = bar("console", "On the console", [
    part("firmware", "Homebrew access", "Check the best supported setup and the latest reviewed firmware. Code confined to a game does not provide a full homebrew menu.",
      check("entry", "Homebrew can run inside a game", reviewed.some(r => r.state !== "no")),
      check("best", "A full homebrew menu is available", homebrew),
      check("latest", "The latest reviewed version supports it", current.state === "yes")),
    part("requirements", "Setup requirements", "Both answers describe the same supported setup with the fewest requirements.",
      check("donor", "No specific entry game required", easy?.donorGameRequired === false),
      check("computer", "No PC required for setup", easy?.pcRequired === false)),
    part("games", "Playing games", "A working Switch 2 result needs an available homebrew route. Entry games, Switch 1 rows and partial results do not establish a working game.",
      check("example", "A working Switch 2 game", homebrew && rows.some(r => r.console === "yes")),
      breadth(rows, "console", homebrew)),
    part("tools", "Control over the system", "Game file changes and system-wide services are separate capabilities.",
      check("mods", "Game file modifications", has("fileMods")),
      check("services", "System-wide services", has("systemServices"))),
    part("reliability", "Restart and recovery", "A way to restart homebrew manually does not count as persistence. A recovery result requires a full backup and a tested restore for the same firmware.",
      check("restart", "Homebrew survives restart", full.some(r => r.persistence === true || r.coldboot === true)),
      check("restore", "Full system backup and tested restore", full.some(r =>
        ["backup", "restore"].every(k => has(k, c => c.firmware === r.version))))),
  ]);
  const systems = reviewed.map(({ version, state, persistence }) => ({ version, state, persistence }));
  return { version: b.version, asOf: b.asOf, rows, systems, capabilities, attention: attention(pcEvidence.reports, rows), bars: [pc, console] };
}
