import { resolvePc } from "../lib/pc-results.mjs";
import { repository } from "../lib/repository.mjs";
import { GAME_ALIASES } from "../lib/aliases.mjs";
import { fetchJson, logStep, normalizeTitle, readJson, todayIso, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

const lichii = "https://lichii.zortos.me";
const outcomes = ["Perfect", "Playable", "Runs", "Loads", "Unplayable"];

// Do not use fuzzy discussion aliases ("Xenoblade", "Metroid") for verdicts.
export function matchGame(title, games) {
  const key = normalizeTitle(title);
  if (!key) return null;
  const matches = games.filter(g => normalizeTitle(g.name) === key ||
    [...(g.aliases || []), ...(GAME_ALIASES[g.slug] || []).filter(alias => alias.length <= 4)]
      .some(alias => normalizeTitle(alias) === key));
  return matches.length === 1 ? matches[0].slug : null;
}

const clean = s => s.replace(/!\[.*?\]\(.*?\)/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
  .replace(/<[^>]+>/g, "").replace(/[*_]/g, "").trim();
const doubtful = /\b(no|not|never|cannot|can['’]?t|doesn['’]?t|fails?|broken|crash\w*|unplayable|except|planned|future|might|may|should|if|hope|reportedly|untested|targeting|but|without)\b|\?/i;

// Accept explicit positive compatibility statements, not arbitrary mentions.
// A coordinated subject shares a predicate. Separate clauses keep their own.
export function readmeClaims(markdown, games) {
  const rows = new Map();
  const add = (title, state, speed = false) => {
    const slug = matchGame(title, games);
    if (slug) rows.set(slug, { slug, state, speed });
  };
  let section = false, target = null, fenced = false;
  for (const raw of markdown.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/)) {
    if (/^\s*(?:~~~|```)/.test(raw)) { fenced = !fenced; continue; }
    if (fenced || /^\s*>/.test(raw)) continue;
    const line = clean(raw).replace(/^[-+]\s+/, "");
    if (/^#+ /.test(line)) {
      section = /^#+ (?:game )?(?:compatibility|supported games|game status|tested games)\b/i.test(line);
      target = null;
      continue;
    }
    if (line.startsWith("|")) {
      const [label, result = ""] = line.slice(1).split("|").map(s => s.trim());
      if (/^game$/i.test(label)) target = result.split(/,\s*v\d/i)[0];
      if (target && /^status$/i.test(label) && /^boots, plays the opening\b/i.test(result)) add(target, "intro");
      if (section && /^(playable|in-?game|boots|loads|intro)$/i.test(result)) {
        add(label, /playable/i.test(result) ? "playable" : /game/i.test(result) ? "ingame" :
          /intro/i.test(result) ? "intro" : "loads");
      }
      continue;
    }
    if (!section && !/ (?:is|are) playable[.!]?$/i.test(line)) continue;
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      if (doubtful.test(sentence)) continue;
      const text = sentence.replace(/^(?:the emulator is capable of running|we can run)\s+/i, "");
      for (const clause of text.split(/,\s+|;\s+/)) {
        const match = clause.match(/^(.+?)\s+(?:also\s+)?((?:runs?\s+)?at full speed(?: on most specs)?|(?:runs?|works?) (?:fine|well|perfectly)|(?:is|are) playable)[.!]?$/i);
        if (!match) continue;
        for (const title of match[1].split(/\s+and\s+/i)) add(title, "playable", /full speed/i.test(match[2]));
      }
    }
  }
  return [...rows.values()];
}

async function get(url) {
  const response = await fetchJson(url, { timeoutMs: 12000, headers: { accept: "application/json" } });
  if (response.stale || response.status !== 200) throw Error("Unavailable response " + response.status);
  return response.json;
}

// The public list is paginated by report count. Verify completeness against
// its totals so a partial page or a reordered list cannot erase earlier data.
export async function lichiiResults(games, read = get) {
  const found = new Map();
  let count, total;
  for (let page = 1; page <= 60; page++) {
    const doc = await read(lichii + "/api/games?page=" + page);
    const expected = outcomes.reduce((n, k) => n + doc.counts[k], 0);
    if (!Number.isSafeInteger(expected) || !expected || doc.page !== page ||
        !Number.isSafeInteger(doc.totalReports) || !Array.isArray(doc.games) ||
        (page > 1 && (expected !== count || doc.totalReports !== total))) throw Error("Lichii index changed");
    count = expected;
    total = doc.totalReports;
    for (const g of doc.games) {
      if (g.status === "Untested" && g.reportCount === 0) continue;
      if (!outcomes.includes(g.status) || !outcomes.includes(g.median) ||
          !Number.isSafeInteger(g.reportCount) || g.reportCount < 1 ||
          !/^[a-z0-9-]+$/.test(g.slug) || !g.title || !(Date.parse(g.latestAt) <= Date.now()) ||
          found.has(g.slug)) throw Error("Invalid Lichii row");
      found.set(g.slug, {
        slug: matchGame(g.title, games), title: g.title, url: lichii + "/games/" + g.slug,
        reports: g.reportCount, status: g.status, median: g.median, latestAt: g.latestAt,
      });
    }
    if (found.size === count && [...found.values()].reduce((n, g) => n + g.reports, 0) === total)
      return [...found.values()];
    if (page >= doc.pageCount || found.size >= count) break;
  }
  throw Error("Incomplete Lichii index");
}

async function scan(project, ref, games, old) {
  const github = ref.host === "github";
  const id = project.repositoryIdentity;
  if (!id || !/^\d+$/.test(id.id) || id.provider !== (github ? "api.github.com" : "git.magicbean.dev"))
    throw Error("Unverified repository");
  const root = (github ? "https://github.com/" : "https://git.magicbean.dev/") + ref.repo + "/";
  const doc = await get(github ? "https://api.github.com/repositories/" + id.id + "/readme"
    : "https://git.magicbean.dev/api/v1/repos/" + ref.repo + "/contents/README.md");
  if (doc.encoding !== "base64" || !doc.content || !/^[a-f0-9]{40}$/.test(doc.sha) ||
      !doc.html_url?.toLowerCase().startsWith(root.toLowerCase())) throw Error("Invalid README identity");
  const text = Buffer.from(doc.content, "base64").toString("utf8");
  if (!text.trim() || text.includes("\uFFFD")) throw Error("Unreadable README");
  const claims = readmeClaims(text, games);
  const links = [...new Set([...text.matchAll(/\[([^\]]*)\]\(([^)\s]+)\)/g)]
    .filter(([all]) => /compatib|supported.games|game.status|zortos\.me/i.test(all))
    .map(([, , path]) => path).filter(path => /^(?:https:\/\/|[./\w-]+\.md)/i.test(path) && !/[?#@]/.test(path)))];
  return { id: id.id, repo: ref.repo, sha: doc.sha, url: doc.html_url, links, claims,
    observedOn: old?.sha === doc.sha ? old.observedOn : todayIso() };
}

export async function runPcEvidence() {
  const catalog = await readJson("games");
  const { games } = catalog;
  const { projects } = await readJson("projects");
  const old = await readJson("pc-evidence").catch(e => {
    if (e.code === "ENOENT") return {};
    throw e;
  });
  const readmes = {}, review = [];
  for (const project of projects) {
    const ref = repository(project);
    if (!ref || !["github", "forgejo"].includes(ref.host) || project.archived) continue;
    const prev = old.readmes?.[project.slug];
    try {
      const row = await scan(project, ref, games, prev);
      readmes[project.slug] = row;
      if (prev?.sha !== row.sha && (prev || row.links.length || row.claims.length)) {
        review.push({ kind: "project", title: project.name + " README changed",
          detail: row.claims.length + " results, " + row.links.length + " related links", url: row.url });
      }
    } catch (error) {
      if (prev && prev.repo === ref.repo && prev.id === project.repositoryIdentity?.id)
        readmes[project.slug] = { ...prev, failed:true };
      review.push({ kind: "source", refreshFailed: true, title: project.name + " README unavailable", detail: error.message });
      logStep("pcEvidence: README unavailable for " + project.slug);
    }
  }
  let reports = old.reports || [];
  let reportsFailed = false;
  try {
    reports = await lichiiResults(games);
    const unmatched = reports.filter(r => !r.slug && !old.reports?.some(x => x.url === r.url));
    for (const row of unmatched) review.push({ kind: "game", title: "Unmatched Lichii game", detail: row.title, url: row.url });
  } catch (error) {
    review.push({ kind: "source", refreshFailed: true, title: "Lichii index unavailable", detail: error.message });
    reportsFailed = true;
    logStep("pcEvidence: keeping previous Lichii index");
  }
  const sources = { readmes, reports, reportsFailed, reportsVerifiedAt: reportsFailed ? old.reportsVerifiedAt : new Date().toISOString() };
  await writeJsonIfChanged("pc-evidence", sources);
  // Keep a page addressable even after a claim is withdrawn or ages out.
  for (const game of games) {
    if (!game.published && resolvePc(game, projects, sources) !== game.pcLane) game.published = true;
  }
  await writeJsonIfChanged("games", catalog);
  logStep("pcEvidence: " + Object.keys(readmes).length + " READMEs, " + reports.length + " Lichii titles");
  return review;
}
