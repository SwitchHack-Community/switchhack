import { validateBenchmark } from "./lib/scene-score.mjs";
import { applyPcResults } from "./lib/pc-results.mjs";
import { readFile, access } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA = join(ROOT, "data");
const DIST = join(ROOT, "dist");

const errors = [];
const warnings = [];
const fail = (message) => errors.push(message);
const warn = (message) => warnings.push(message);

const REQUIRED = ["play-evidence", "site", "answer", "firmware", "projects", "readiness", "games", "bans", "changes", "sources", "physical", "featured", "redirects", "compat", "news", "discords", "pulse", "meter", "scene-benchmark", "scene-scores"];
/* Private research: checked when present, absent on GitHub. Download history starts empty. */
const OPTIONAL = ["pc-evidence", "community", "gbatemp", "discoveries", "art", "downloads"];
const data = {};

for (const name of [...REQUIRED, ...OPTIONAL]) {
  try {
    const raw = await readFile(join(DATA, `${name}.json`), "utf8");
    data[name] = JSON.parse(raw);
  } catch (error) {
    if (error.code === "ENOENT" && OPTIONAL.includes(name)) continue;
    fail(`${name}.json: missing or not valid JSON (${error.message})`);
  }
}

if (errors.length) {
  console.error("Data validation failed before shape checks:");
  errors.forEach((message) => console.error(`  ✗ ${message}`));
  process.exit(1);
}

/* -------------------------------------------------------------------------
   Helpers
   ------------------------------------------------------------------------- */

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
const isDateTime = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
const isText = (value) => typeof value === "string" && value.trim().length > 0;
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isArray = (value) => Array.isArray(value);

const STATES = new Set(["yes", "partly", "no", "wait", "unverified"]);
const GAME_STATES = new Set(["perfect", "playable", "ingame", "intro", "loads", "nothing", "unknown"]);
const PHYSICAL = new Set(["complete", "key-card", "download-required", "unknown"]);
const CONFIDENCE = new Set(["low", "medium", "high", "unknown"]);
const KINDS = new Set(["exploit", "homebrew", "backups", "cfw", "modchip", "emulation", "recomp", "other"]);
const STAGES = new Map([
  ["announced", 0],
  ["proof", 10],
  ["entry", 25],
  ["homebrew", 40],
  ["backups", 55],
  ["persistence", 70],
  ["coldboot", 85],
  ["daily", 100],
]);
const BAN_KINDS = new Set(["ban", "brick", "warning"]);
const BAN_SCOPES = new Set(["mass", "isolated", "unknown"]);
const BAN_STATES = new Set(["active", "reversed", "episodic", "brick"]);
const CHANGE_TYPES = new Set(["firmware", "project", "game", "ban", "physical", "price", "site"]);
const RECIPE_STATES = new Set(["verified", "draft", "none"]);

const requireField = (object, key, where) => {
  if (!isObject(object) || object[key] === undefined || object[key] === null || object[key] === "") {
    fail(`${where}: missing required field “${key}”`);
    return false;
  }
  return true;
};

const checkEnum = (value, allowed, where, field) => {
  if (!allowed.has(value)) fail(`${where}: ${field} “${value}” is outside the allowed set`);
};

const checkEvidence = (evidence, where, { allowEmpty = false } = {}) => {
  if (!isArray(evidence)) {
    fail(`${where}: evidence must be an array`);
    return;
  }
  if (!allowEmpty && evidence.length === 0) fail(`${where}: evidence must contain at least one entry`);
  evidence.forEach((item, index) => {
    const at = `${where}.evidence[${index}]`;
    if (!isObject(item)) {
      fail(`${at}: evidence entry must be an object`);
      return;
    }
    if (!Number.isInteger(item.tier) || item.tier < 0 || item.tier > 3) fail(`${at}: tier must be 0–3`);
    if (!isText(item.url) || !item.url.startsWith("https://")) fail(`${at}: URL must start with https://`);
    if (!isText(item.id)) fail(`${at}: missing id`);
    if (!isText(item.name)) fail(`${at}: missing name`);
    if (!isText(item.kind)) fail(`${at}: missing kind`);
    if (!isDate(item.observedOn)) fail(`${at}: observedOn is not a parseable date`);
  });
};

const evidenceHasTier0 = (evidence) => isArray(evidence) && evidence.some((item) => item && item.tier === 0);

/* -------------------------------------------------------------------------
   site.json
   ------------------------------------------------------------------------- */

const site = data.site;
requireField(site, "name", "site");
requireField(site, "origin", "site");
requireField(site, "description", "site");
if (!isText(site.origin) || !site.origin.startsWith("https://")) fail("site.origin must be a non-empty https URL");
if (!isArray(site.nav) || site.nav.length === 0) fail("site.nav must be a non-empty array");
else
  site.nav.forEach((item, index) => {
    if (!isText(item.label)) fail(`site.nav[${index}]: missing label`);
    if (!isText(item.href) || !item.href.startsWith("/")) fail(`site.nav[${index}]: href must be root-relative`);
  });

/* -------------------------------------------------------------------------
   answer.json
   ------------------------------------------------------------------------- */

const answer = data.answer;
const featured = data.featured;
["state", "label", "headline", "catch", "bestFirmware", "checkedAt", "evidence"].forEach((field) =>
  requireField(answer, field, "answer")
);
if (answer.state) checkEnum(answer.state, STATES, "answer", "state");
if (!isDateTime(answer.checkedAt)) fail("answer.checkedAt is not a parseable timestamp");
if (!isArray(answer.evidence) || answer.evidence.length === 0) fail("answer.evidence must contain at least one entry");
checkEvidence(answer.evidence, "answer");

const ageHours = (Date.now() - Date.parse(answer.checkedAt)) / 3600000;
if (Number.isFinite(ageHours) && ageHours > 72) warn(`answer.checkedAt is ${Math.round(ageHours)}h old (warning only)`);

/* -------------------------------------------------------------------------
   firmware.json
   ------------------------------------------------------------------------- */

const firmware = data.firmware;
if (!isArray(firmware.releases) || firmware.releases.length < 3) fail("firmware.releases must contain at least 3 rows");
else
  firmware.releases.forEach((release, index) => {
    const where = `firmware.releases[${index}]`;
    ["version", "releasedOn", "state", "entry", "homebrew", "works", "needs", "risk", "summary", "evidence"].forEach((field) =>
      requireField(release, field, where)
    );
    if (!isDate(release.releasedOn)) fail(`${where}: releasedOn is not a parseable date`);
    checkEnum(release.state, STATES, where, "state");
    checkEvidence(release.evidence, `${where}`);
  });
if (isArray(firmware.releases)) {
  const versions = new Set();
  for (const row of firmware.releases) {
    if (!/^\d+\.\d+\.\d+$/.test(row.version) || versions.has(row.version)) fail("Invalid or repeated firmware version " + row.version);
    versions.add(row.version);
  }
}
if (isArray(firmware.releases) && !firmware.releases.some((release) => release.version === answer.bestFirmware))
  fail("answer.bestFirmware does not match any firmware row");

/* -------------------------------------------------------------------------
   projects.json
   ------------------------------------------------------------------------- */

const projects = data.projects;
for (const [slug, item] of Object.entries(data.readiness || {})) {
  if (!projects.projects.some(p => p.slug === slug) || ![1, 2, 3, 4].includes(item.quarters) ||
      !isDate(item.reviewedOn) || !isText(item.reason) || !isArray(item.evidence) || !item.evidence.length ||
      !item.evidence.every(url => /^https:\/\//.test(url))) fail("Invalid readiness review for " + slug);
}
if (!isArray(projects.projects) || projects.projects.length < 5) fail("projects.projects must contain at least 5 projects");
else {
  const slugs = new Set();
  projects.projects.forEach((project, index) => {
    const where = `projects.projects[${index}]`;
    ["slug", "name", "kind", "stage", "score", "unlocks", "blockers", "summary", "checkedAt", "evidence", "latest", "momentum"].forEach(
      (field) => requireField(project, field, where)
    );
    if (isText(project.slug)) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.slug)) fail(`${where}: slug must be lowercase kebab-case`);
      if (slugs.has(project.slug)) fail(`${where}: duplicate project slug “${project.slug}”`);
      slugs.add(project.slug);
    }
    if (project.momentum?.stars != null && (!Number.isSafeInteger(project.momentum.stars) || project.momentum.stars < 0)) {
      fail(`${where}: stars must be a nonnegative integer or null`);
    }
    checkEnum(project.kind, KINDS, where, "kind");
    checkEnum(project.stage, new Set(STAGES.keys()), where, "stage");
    if (!isNumber(project.score)) fail(`${where}: score must be a number`);
    else {
      const base = STAGES.get(project.stage);
      if (typeof base === "number") {
        const bonus = project.score - base;
        if (bonus < 0 || bonus > 8) fail(`${where}: score must be the stage value plus at most 8`);
        if (bonus > 0 && !isText(project.scoreNote)) fail(`${where}: a score bonus requires scoreNote`);
      }
    }
    if (!isArray(project.unlocks) || project.unlocks.length === 0) fail(`${where}: unlocks must be a non-empty array`);
    if (!isArray(project.blockers)) fail(`${where}: blockers must be an array`);
    for (const item of [project.upstream, project.previewRelease].filter(Boolean)) {
      if (!isText(item.version) || !isDate(item.publishedOn) || !Number.isSafeInteger(item.downloads) || item.downloads < 0) {
        fail(where + ": invalid upstream release");
      }
    }
    if (!isDateTime(project.checkedAt)) fail(`${where}: checkedAt is not a parseable timestamp`);
    if (!isDateTime(project.momentum?.lastCommit)) fail(`${where}: momentum.lastCommit is not a parseable timestamp`);
    if (!isDate(project.latest?.publishedOn)) fail(`${where}: latest.publishedOn is not a parseable date`);
    if (!isText(project.latest?.version)) fail(`${where}: latest.version is missing`);
    checkEvidence(project.evidence, where);
    if (isArray(project.claims)) {
      project.claims.forEach((claim, claimIndex) => {
        const at = `${where}.claims[${claimIndex}]`;
        if (!isText(claim.text)) fail(`${at}: missing text`);
        checkEnum(claim.state, new Set(["verified", "unverified"]), at, "state");
        if (!isArray(claim.evidence)) fail(`${at}: evidence must be an array`);
        else checkEvidence(claim.evidence, at, { allowEmpty: true });
      });
    }
  });
}

/* -------------------------------------------------------------------------
   games.json
   ------------------------------------------------------------------------- */

const games = applyPcResults(data.games, data.projects, data["pc-evidence"]);
if (!isArray(games.games) || games.games.length < 40) fail("games.games must contain at least 40 games");
else {
  const slugs = new Set();
  games.games.forEach((game, index) => {
    const where = `games.games[${index}]`;
    ["slug", "name", "releasedOn", "publisher", "switchLane", "pcLane", "physical", "checkedAt"].forEach((field) =>
      requireField(game, field, where)
    );
    if (isText(game.slug)) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(game.slug)) fail(`${where}: slug must be lowercase kebab-case`);
      if (slugs.has(game.slug)) fail(`${where}: duplicate game slug “${game.slug}”`);
      slugs.add(game.slug);
    }
    if (!isDate(game.releasedOn)) fail(`${where}: releasedOn is not a parseable date`);
    if (!isDateTime(game.checkedAt)) fail(`${where}: checkedAt is not a parseable timestamp`);

    const sw = game.switchLane;
    ["state", "firmware", "method", "summary", "banRisk", "notes", "evidence"].forEach((field) =>
      requireField(sw, field, `${where}.switchLane`)
    );
    checkEnum(sw?.state, STATES, `${where}.switchLane`, "state");
    checkEvidence(sw?.evidence, `${where}.switchLane`);

    const pc = game.pcLane;
    if (pc.reviewedOn !== undefined && (!isDate(pc.reviewedOn) || pc.reviewedOn > new Date().toISOString().slice(0,10))) {
      fail(where + ": invalid PC review date");
    }
    ["state", "best", "confidence", "reports", "summary", "notes", "evidence"].forEach((field) =>
      requireField(pc, field, `${where}.pcLane`)
    );
    checkEnum(pc?.state, GAME_STATES, `${where}.pcLane`, "state");
    checkEnum(pc?.confidence, CONFIDENCE, `${where}.pcLane`, "confidence");
    if (!isNumber(pc?.reports)) fail(`${where}.pcLane: reports must be a number`);
    checkEvidence(pc?.evidence, `${where}.pcLane`);

    const physical = game.physical;
    ["format", "offline", "firstLaunchOnline", "evidence"].forEach((field) =>
      requireField(physical, field, `${where}.physical`)
    );
    checkEnum(physical?.format, PHYSICAL, `${where}.physical`, "format");
    checkEvidence(physical?.evidence, `${where}.physical`);

    if (!isObject(game.recipe)) fail(`${where}: missing recipe`);
    else {
      checkEnum(game.recipe.state, RECIPE_STATES, `${where}.recipe`, "state");
      if (!isText(game.recipe.switch)) fail(`${where}.recipe: missing switch text`);
      if (!isText(game.recipe.pc)) fail(`${where}.recipe: missing pc text`);
    }
    if (!isArray(game.mods)) fail(`${where}: mods must be an array`);

    if (sw?.state === "yes" && !evidenceHasTier0(sw.evidence)) {
      fail(`${where}.switchLane: a YES answer needs tier-0 evidence`);
    }
    if (["playable", "perfect"].includes(pc?.state) && Number(pc?.reports) < 5 && !evidenceHasTier0(pc.evidence)) {
      fail(`${where}.pcLane: playable/perfect with fewer than 5 reports needs tier-0 evidence`);
    }
  });
}

/* -------------------------------------------------------------------------
   physical.json
   ------------------------------------------------------------------------- */

const physical = data.physical;
if (!isArray(physical.titles) || physical.titles.length < 100) fail("physical.titles must contain at least 100 rows");
else {
  const slugs = new Set();
  physical.titles.forEach((title, index) => {
    const where = `physical.titles[${index}]`;
    ["slug", "title", "format", "offline", "firstLaunchOnline", "checkedAt", "evidence"].forEach((field) =>
      requireField(title, field, where)
    );
    if (isText(title.slug)) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(title.slug)) fail(`${where}: slug must be lowercase kebab-case`);
      if (slugs.has(title.slug)) fail(`${where}: duplicate physical slug “${title.slug}”`);
      slugs.add(title.slug);
    }
    checkEnum(title.format, PHYSICAL, where, "format");
    if (typeof title.offline !== "boolean") fail(`${where}: offline must be a boolean`);
    if (typeof title.firstLaunchOnline !== "boolean") fail(`${where}: firstLaunchOnline must be a boolean`);
    if (title.releasedOn && !isDate(title.releasedOn)) fail(`${where}: releasedOn is not a parseable date`);
    if (!isDateTime(title.checkedAt)) fail(`${where}: checkedAt is not a parseable timestamp`);
    checkEvidence(title.evidence, where);
  });
}

/* -------------------------------------------------------------------------
   community.json — r/switch2hacks signal
   ------------------------------------------------------------------------- */

if (data.community) {
  const community = data.community;
  if (!isDateTime(community.updatedAt)) fail("community.updatedAt is not a parseable timestamp");
  if (!isText(community.subreddit)) fail("community.subreddit is missing");
  if (!isText(community.url) || !community.url.startsWith("https://")) fail("community.url must be an https URL");
  if (!isNumber(community.windowDays) || community.windowDays <= 0) fail("community.windowDays must be a positive number");
  if (!isArray(community.games)) fail("community.games must be an array");
  else {
    const GAME_SIGNALS = new Set(["works", "issues", "mixed", "asked", "mentioned", "unknown"]);
    const seenSlugs = new Set();
    community.games.forEach((entry, index) => {
      const where = `community.games[${index}]`;
      ["slug", "name", "signal", "mentions", "works", "issues", "asks", "samples"].forEach((field) =>
        requireField(entry, field, where)
      );
      if (isText(entry.slug)) {
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.slug)) fail(`${where}: slug must be lowercase kebab-case`);
        if (seenSlugs.has(entry.slug)) fail(`${where}: duplicate game slug “${entry.slug}”`);
        seenSlugs.add(entry.slug);
        if (!(games.games || []).some((game) => game.slug === entry.slug)) {
          warn(`${where}: “${entry.slug}” is not in games.json`);
        }
      }
      checkEnum(entry.signal, GAME_SIGNALS, where, "signal");
      ["mentions", "works", "issues", "asks"].forEach((field) => {
        if (!isNumber(entry[field])) fail(`${where}: ${field} must be a number`);
      });
      if (entry.lastSeen && !isDateTime(entry.lastSeen)) fail(`${where}: lastSeen is not a parseable timestamp`);
      if (!isArray(entry.samples)) fail(`${where}: samples must be an array`);
      else
        entry.samples.forEach((sample, sampleIndex) => {
          const at = `${where}.samples[${sampleIndex}]`;
          ["id", "title", "url", "createdAt"].forEach((field) => requireField(sample, field, at));
          if (!isText(sample.url) || !sample.url.startsWith("https://")) fail(`${at}: url must be https`);
          if (!isDateTime(sample.createdAt)) fail(`${at}: createdAt is not a parseable timestamp`);
        });
    });
  }
  if (!isArray(community.feed)) fail("community.feed must be an array");
if (community.subreddits !== undefined) {
  if (!isArray(community.subreddits)) fail("community.subreddits must be an array");
  else
    community.subreddits.forEach((sub, index) => {
      const where = `community.subreddits[${index}]`;
      ["name", "url", "transport"].forEach((field) => requireField(sub, field, where));
      if (isText(sub.url) && !sub.url.startsWith("https://")) fail(`${where}: url must be https`);
      if (!isNumber(sub.posts)) fail(`${where}: posts must be a number`);
    });
}
}

/* -------------------------------------------------------------------------
   discords.json — public invite pulse
   ------------------------------------------------------------------------- */

const discords = data.discords;
if (!isDateTime(discords.updatedAt)) fail("discords.updatedAt is not a parseable timestamp");
if (!isArray(discords.servers)) fail("discords.servers must be an array");
else
  discords.servers.forEach((server, index) => {
    const where = `discords.servers[${index}]`;
    ["name", "code"].forEach((field) => requireField(server, field, where));
    if (server.invite !== null && (!isText(server.invite) || server.invite !== "https://discord.gg/" + server.code)) fail(`${where}: invite must be a discord.gg URL`);
    if (server.members !== undefined && !isNumber(server.members)) fail(`${where}: members must be a number`);
    if (server.online !== undefined && !isNumber(server.online)) fail(`${where}: online must be a number`);
  });

/* -------------------------------------------------------------------------
   pulse.json — the interpreted community signal
   ------------------------------------------------------------------------- */

const pulse = data.pulse;
if (!isDateTime(pulse.updatedAt)) fail("pulse.updatedAt is not a parseable timestamp");
if (!isObject(pulse.stats)) fail("pulse.stats must be an object");
else
  ["posts", "subreddits", "threads", "servers", "members", "online"].forEach((field) => {
    if (!isNumber(pulse.stats[field])) fail(`pulse.stats.${field} must be a number`);
  });

const checkPulseSample = (sample, where) => {
  if (!sample) return;
  if (!isObject(sample)) {
    fail(`${where}: sample must be an object`);
    return;
  }
  if (!isText(sample.title)) fail(`${where}: sample.title is missing`);
  if (!isText(sample.url) || !sample.url.startsWith("https://")) fail(`${where}: sample.url must be https`);
};

if (!isArray(pulse.topics)) fail("pulse.topics must be an array");
else
  pulse.topics.forEach((topic, index) => {
    const where = `pulse.topics[${index}]`;
    ["key", "name"].forEach((field) => requireField(topic, field, where));
    if (!isNumber(topic.mentions) || !isNumber(topic.score) || !isNumber(topic.comments)) fail(`${where}: mentions, score and comments must be numbers`);
    if (topic.match !== null && topic.match !== undefined) {
      if (!["game", "project", "tool"].includes(topic.match.type)) fail(`${where}: match.type is invalid`);
      if (topic.match.href && (!isText(topic.match.href) || !topic.match.href.startsWith("/"))) fail(`${where}: match.href must be root-relative`);
    }
    checkPulseSample(topic.sample, where);
  });

if (!isArray(pulse.hot)) fail("pulse.hot must be an array");
else pulse.hot.forEach((post, index) => checkPulseSample(post, `pulse.hot[${index}]`));

if (pulse.pcGames !== undefined) {
  if (!isArray(pulse.pcGames)) fail("pulse.pcGames must be an array");
  else
    pulse.pcGames.forEach((game, index) => {
      const where = `pulse.pcGames[${index}]`;
      ["slug", "name", "signal"].forEach((field) => requireField(game, field, where));
      ["mentions", "works", "issues", "asks"].forEach((field) => {
        if (!isNumber(game[field])) fail(`${where}: ${field} must be a number`);
      });
      if (!isArray(game.samples)) fail(`${where}: samples must be an array`);
      else game.samples.forEach((sample, sampleIndex) => checkPulseSample(sample, `${where}.samples[${sampleIndex}]`));
    });
}

if (!isArray(pulse.blindSpots)) fail("pulse.blindSpots must be an array");
else
  pulse.blindSpots.forEach((spot, index) => {
    const where = `pulse.blindSpots[${index}]`;
    requireField(spot, "name", where);
    if (!isNumber(spot.mentions)) fail(`${where}: mentions must be a number`);
    checkPulseSample(spot.sample, where);
  });

if (!isArray(pulse.threads)) fail("pulse.threads must be an array");
else
  pulse.threads.forEach((thread, index) => {
    const where = `pulse.threads[${index}]`;
    requireField(thread, "title", where);
    if (!isText(thread.url) || !thread.url.startsWith("https://")) fail(`${where}: url must be https`);
    if (!isNumber(thread.replies)) fail(`${where}: replies must be a number`);
  });

if (pulse.discord) {
  if (!isNumber(pulse.discord.members) || !isNumber(pulse.discord.servers)) fail("pulse.discord: members and servers must be numbers");
  if (!isArray(pulse.discord.rooms)) fail("pulse.discord.rooms must be an array");
  else
    pulse.discord.rooms.forEach((room, index) => {
      requireField(room, "name", `pulse.discord.rooms[${index}]`);
      if (!isNumber(room.members)) fail(`pulse.discord.rooms[${index}]: members must be a number`);
      if (room.invite && !/^https:\/\/(discord\.gg|discord\.com)\//.test(room.invite)) fail(`pulse.discord.rooms[${index}]: invite must be a Discord URL`);
    });
}

/* -------------------------------------------------------------------------
   compat.json — maintainer compatibility list
   ------------------------------------------------------------------------- */

// The derived file is tracked for clean CI builds. Never persist private
// channel IDs, author information or free-form discussion in the signals.
const play = data["play-evidence"];
if (!isObject(play?.samples) || !isArray(play?.signals) || !isArray(play?.leads) ||
    !isObject(play?.wiki) || !isObject(play?.native)) fail("Invalid play evidence snapshot");
for (const signal of [...(play.signals || []), ...(play.leads || [])]) {
  if (Object.keys(signal).some(k => !["slug","key","source","build","mode","issue","day","url"].includes(k)) ||
      !isDate(signal.day) || !/^[a-z0-9-]+$/.test(signal.key) || !/^[a-z0-9-]+$/.test(signal.slug) ||
      (signal.source === "Discord" && signal.url) ||
      (signal.url && !/^https:\/\/(?:www\.reddit\.com|reddit\.com|github\.com|gbatemp\.net)\//.test(signal.url)))
    fail("Unexpected private field or unsafe play signal");
}
for (const sample of Object.values(play.samples || {})) {
  if (!sample.failed && (!isDateTime(sample.verifiedAt) || !Array.isArray(sample.rows) || !sample.rows.length))
    fail("Missing play sample date or report rows");
  for (const row of sample.rows || []) {
    if (!isDate(row.date) || !/^[a-f0-9-]{36}$/.test(row.id) || (row.build && !/^\d+$/.test(row.build)))
      fail("Invalid public compatibility report");
  }
}
const compat = data.compat;
if (!isDateTime(compat.updatedAt)) fail("compat.updatedAt is not a parseable timestamp");
if (!isArray(compat.sources) || compat.sources.length === 0) fail("compat.sources must list the maintainer tables");
else
  compat.sources.forEach((source, index) => {
    const where = `compat.sources[${index}]`;
    ["id", "name", "url"].forEach((field) => requireField(source, field, where));
    if (!isText(source.url) || !source.url.startsWith("https://")) fail(`${where}: url must be https`);
    if (source.tier !== 0) warn(`${where}: maintainer tables should be tier 0`);
  });
if (!isArray(compat.rows)) fail("compat.rows must be an array");
else {
  const LANES = new Set(["switch2", "switch1"]);
  compat.rows.forEach((row, index) => {
    const where = `compat.rows[${index}]`;
    ["title", "lane", "status", "state"].forEach((field) => requireField(row, field, where));
    checkEnum(row.lane, LANES, where, "lane");
    checkEnum(row.state, STATES, where, "state");
    if (row.version !== undefined && typeof row.version !== "string") fail(`${where}: version must be a string`);
  });
}

/* -------------------------------------------------------------------------
   gbatemp.json — forum thread index
   ------------------------------------------------------------------------- */

if (data.gbatemp) {
  const gbatemp = data.gbatemp;
  if (!isDateTime(gbatemp.updatedAt)) fail("gbatemp.updatedAt is not a parseable timestamp");
  if (!isObject(gbatemp.source) || !isText(gbatemp.source.url)) fail("gbatemp.source must name the forum URL");
  if (!isArray(gbatemp.threads)) fail("gbatemp.threads must be an array");
  else
    gbatemp.threads.forEach((thread, index) => {
      const where = `gbatemp.threads[${index}]`;
      ["id", "title", "url", "replies"].forEach((field) => requireField(thread, field, where));
      if (!isText(thread.url) || !thread.url.startsWith("https://")) fail(`${where}: url must be https`);
      if (!isNumber(thread.replies)) fail(`${where}: replies must be a number`);
      if (thread.startedAt && !isDateTime(thread.startedAt)) fail(`${where}: startedAt is not a parseable timestamp`);
      if (thread.lastPostAt && !isDateTime(thread.lastPostAt)) fail(`${where}: lastPostAt is not a parseable timestamp`);
    });
}

/* -------------------------------------------------------------------------
   downloads.json — daily download counts kept by the refresh
   ------------------------------------------------------------------------- */

if (data.downloads) {
  const { days } = data.downloads;
  if (!isDateTime(data.downloads.updatedAt)) fail("downloads.updatedAt is not a parseable timestamp");
  if (!isObject(days)) fail("downloads.days must be an object of dates");
  else
    Object.entries(days).forEach(([date, counts]) => {
      if (!isDate(date)) fail(`downloads.days: “${date}” is not a date`);
      if (!isObject(counts)) return fail(`downloads.days.${date} must be an object of projects`);
      Object.entries(counts).forEach(([slug, count]) => {
        if (!isText(count?.version) || !isNumber(count?.downloads) || count.downloads < 0) {
          fail(`downloads.days.${date}.${slug} needs a version and a download count`);
        }
      });
    });
}

/* -------------------------------------------------------------------------
   redirects.json
   ------------------------------------------------------------------------- */
const redirects = data.redirects;
if (!isArray(redirects)) fail("redirects must be an array");
else {
  const seen = new Set();
  redirects.forEach((entry, index) => {
    const where = `redirects[${index}]`;
    if (!isText(entry.from) || !/^\/(?:[a-z0-9-]+\/)+$|^\/[a-z0-9-]+\.html$/.test(entry.from)) {
      fail(`${where}: from must be a directory route or legacy .html file`);
    }
    if (!isText(entry.to) || !entry.to.startsWith("/")) fail(`${where}: to must be a root-relative path`);
    if (isText(entry.from)) {
      if (seen.has(entry.from)) fail(`${where}: duplicate redirect from ${entry.from}`);
      seen.add(entry.from);
    }
  });
}

/* -------------------------------------------------------------------------
   bans.json
   ------------------------------------------------------------------------- */

const bans = data.bans;
if (!isArray(bans.events) || bans.events.length < 4) warn("bans.events has fewer than 4 events");
if (isArray(bans.events))
  bans.events.forEach((event, index) => {
    const where = `bans.events[${index}]`;
    ["id", "kind", "date", "code", "firmware", "scope", "state", "summary", "notes", "evidence"].forEach((field) =>
      requireField(event, field, where)
    );
    if (!isDate(event.date)) fail(`${where}: date is not a parseable date`);
    checkEnum(event.kind, BAN_KINDS, where, "kind");
    checkEnum(event.scope, BAN_SCOPES, where, "scope");
    checkEnum(event.state, BAN_STATES, where, "state");
    checkEvidence(event.evidence, where);
  });

/* -------------------------------------------------------------------------
   changes.json
   ------------------------------------------------------------------------- */

const changes = data.changes;
if (!isArray(changes.entries) || changes.entries.length < 18) fail("changes.entries must contain at least 18 entries");
else
  changes.entries.forEach((entry, index) => {
    const where = `changes.entries[${index}]`;
    ["date", "type", "title", "diff", "touches", "evidence"].forEach((field) => requireField(entry, field, where));
    if (!isDate(entry.date)) fail(`${where}: date is not a parseable date`);
    checkEnum(entry.type, CHANGE_TYPES, where, "type");
    checkEvidence(entry.evidence, where);
    if (!isArray(entry.touches) || entry.touches.length === 0) fail(`${where}: touches must be a non-empty array`);
    else {
      const evidenceUrls = new Set((entry.evidence || []).map((item) => item.url));
      entry.touches.forEach((touch, touchIndex) => {
        const at = `${where}.touches[${touchIndex}]`;
        if (!isText(touch.label)) fail(`${at}: missing label`);
        if (!isText(touch.href)) fail(`${at}: missing href`);
        if (isText(touch.href) && touch.href.startsWith("http") && !evidenceUrls.has(touch.href)) {
          fail(`${at}: external href is not an evidence link for this entry`);
        }
      });
    }
  });

/* -------------------------------------------------------------------------
   sources.json
   ------------------------------------------------------------------------- */

const sources = data.sources;
if (!isObject(sources.tiers)) fail("sources.tiers must be an object");
else
  ["0", "1", "2", "3"].forEach((tier) => {
    if (!isText(sources.tiers[tier])) fail(`sources.tiers["${tier}"] is missing`);
  });
if (!isArray(sources.registry) || sources.registry.length < 8) warn("sources.registry has fewer than 8 entries");
else
  sources.registry.forEach((source, index) => {
    const where = `sources.registry[${index}]`;
    ["id", "tier", "name", "url", "kind", "cadence", "checkedAt"].forEach((field) => requireField(source, field, where));
    if (!Number.isInteger(source.tier) || source.tier < 0 || source.tier > 3) fail(`${where}: tier must be 0–3`);
    if (!isText(source.url) || !source.url.startsWith("https://")) fail(`${where}: URL must start with https://`);
    if (!isDateTime(source.checkedAt)) fail(`${where}: checkedAt is not a parseable timestamp`);
  });

/* -------------------------------------------------------------------------
   Featured games and local box art
   ------------------------------------------------------------------------- */

{
  const list = featured.games;
  if (!isArray(list) || list.length === 0) {
    fail("featured.json: games must be a non-empty array");
  } else {
    if (list.length !== 20) warn(`featured.json: ${list.length} games are featured (expected 20)`);
    const seen = new Set();
    list.forEach((item, index) => {
      const where = `featured.games[${index}]`;
      if (!isObject(item)) {
        fail(`${where}: must be an object`);
        return;
      }
      if (!isText(item.slug)) fail(`${where}: missing slug`);
      else if (seen.has(item.slug)) fail(`${where}: duplicate slug “${item.slug}”`);
      else {
        seen.add(item.slug);
        if (!(games.games || []).some((game) => game.slug === item.slug)) fail(`${where}: slug “${item.slug}” is not in games.json`);
      }
      if (!isText(item.image) || !item.image.startsWith("/assets/games/")) fail(`${where}: image must be a local /assets/games/ path`);
      else if (!item.imageSource || !String(item.imageSource).startsWith("https://")) warn(`${where}: imageSource should record the public Nintendo URL`);
    });
  }
}

/* -------------------------------------------------------------------------
   news.json: the hand-picked story in the home page hero
   ------------------------------------------------------------------------- */

const news = data.news;
for (const field of ["title", "note"]) if (!isText(news[field])) fail(`news.json: missing ${field}`);
if (!isDate(news.date)) fail("news.json: date must be YYYY-MM-DD");
if (!isText(news.href) || !news.href.startsWith("/")) fail("news.json: href must be root-relative");
if (!isText(news.image) || !news.image.startsWith("/assets/")) fail("news.json: image must be a local /assets/ path");

/* -------------------------------------------------------------------------
   Built output check (only when dist exists)
   ------------------------------------------------------------------------- */

const statusPath = join(DIST, "api", "status.json");
try {
  await access(statusPath);
  const status = JSON.parse(await readFile(statusPath, "utf8"));
  if (status.state !== answer.state) fail("api/status.json state does not match answer.json");
  if (status.label !== answer.label) fail("api/status.json label does not match answer.json");
  if (status.bestFirmware !== answer.bestFirmware) fail("api/status.json bestFirmware does not match answer.json");
  if (status.checkedAt !== answer.checkedAt) fail("api/status.json checkedAt does not match answer.json");
  if (!isDateTime(status.checkedAt)) fail("api/status.json checkedAt is not parseable");
  if (status.builtAt && Date.parse(status.builtAt) < Date.parse(answer.checkedAt)) {
    fail("api/status.json is stale relative to the answer date (built before the answer)");
  }
  if (status.url !== `${site.origin}/`) fail("api/status.json URL does not match site.origin");
} catch (error) {
  if (error.code !== "ENOENT") fail(`api/status.json is not valid JSON (${error.message})`);
  else warn("dist/api/status.json not built yet (run npm run build)");
}

/* -------------------------------------------------------------------------
   Report
   ------------------------------------------------------------------------- */

/* ------------------------------------------------------------------------
   meter.json — the home progress bars
   ------------------------------------------------------------------------ */
{
  const meter = data.meter;
  if (!isDate(meter.updatedAt)) fail("meter.updatedAt must be YYYY-MM-DD");
  if (!isDate(meter.launch)) fail("meter.launch must be YYYY-MM-DD");
  if (!(firmware.releases || []).some((release) => release.version === meter.cutoff)) fail(`meter.cutoff ${meter.cutoff} is not in firmware.json`);
  const ids = new Set();
  (meter.bars || []).forEach((bar) => {
    if (!isText(bar.title) || !isArray(bar.parts) || bar.parts.length === 0) fail(`meter: bar ${bar.id} needs a title and parts`);
    (bar.parts || []).forEach((part) => {
      if (!isText(part.title) || !isArray(part.lines) || part.lines.length === 0) fail(`meter: a part of ${bar.id} needs a title and lines`);
      (part.lines || []).forEach((line) => {
        if (!isText(line.id) || ids.has(line.id)) fail(`meter: line ids must be unique (${line.id})`);
        ids.add(line.id);
        if (!isText(line.text) || typeof line.done !== "boolean") fail(`meter.${line.id}: needs text and a true/false done`);
        /* A green line is a claim, so it needs a public source. */
        if (line.done && !(isText(line.source) && line.source.startsWith("https://"))) fail(`meter.${line.id}: a done line needs an https source`);
      });
    });
  });
  (meter.up || []).forEach((item) => (item.ticks || []).forEach((id) => ids.has(id) || fail(`meter.up "${item.text}": unknown line ${id}`)));
}

try {
  const benchmark = data["scene-benchmark"], scores = data["scene-scores"];
  validateBenchmark(benchmark, new Date().toISOString().slice(0, 10));
  if (scores.version !== benchmark.version || scores.asOf !== benchmark.asOf ||
      !scores.rows.length || new Set(scores.rows.map(r => r.id)).size !== scores.rows.length)
    fail("Scene score snapshot has a different benchmark. Recalculate with --only=scores.");
  if (scores.bars.map(b => b.id).join(",") !== "pc,console" || !scores.history?.length || scores.history.length > 30)
    fail("Invalid scene score history or bar IDs");
  for (const bar of scores.bars) {
    if (!Number.isFinite(bar.points) || bar.points < 0 || bar.points > 100 ||
        bar.points !== scores.history[0].scores[bar.id] ||
        Math.abs(bar.parts.reduce((n, p) => n + p.weight, 0) - 100) > 1e-9 ||
        Math.abs(bar.parts.reduce((n, p) => n + p.points, 0) - bar.points) > 1e-9)
      fail("Invalid scene score totals for " + bar.id);
    for (const part of bar.parts) {
      const unit = 100 / bar.parts.flatMap(p => p.inputs).length;
      const earned = part.inputs.reduce((n, i) => n + i.credit * unit, 0);
      if (!part.inputs.length || part.inputs.some(i => !Number.isFinite(i.credit) || i.credit < 0 || i.credit > 1 ||
          (i.id !== "breadth" && ![0, 1].includes(i.credit))) || part.weight !== unit * part.inputs.length ||
          Math.abs(earned - part.points) > 1e-9) fail("Invalid contributions for " + part.id);
    }
  }
} catch (error) {
  fail("Scene scores: " + error.message);
}

const counts = {
  games: games.games?.length || 0,
  projects: projects.projects?.length || 0,
  firmware: firmware.releases?.length || 0,
  changes: changes.entries?.length || 0,
  bans: bans.events?.length || 0,
  sources: sources.registry?.length || 0,
  physical: physical.titles?.length || 0,
};

console.log("SwitchHack data check");
console.log(
  `  ${counts.games} games · ${counts.projects} projects · ${counts.firmware} firmware rows · ${counts.changes} changes · ${counts.bans} ban events · ${counts.sources} sources · ${counts.physical} physical`
);

if (warnings.length) {
  console.log("\nWarnings:");
  warnings.forEach((message) => console.log(`  ! ${message}`));
}

if (errors.length) {
  console.error("\nErrors:");
  errors.forEach((message) => console.error(`  ✗ ${message}`));
  console.error(`\nValidation failed: ${errors.length} error${errors.length === 1 ? "" : "s"}.`);
  process.exit(1);
}

console.log("\nValidation passed.");
