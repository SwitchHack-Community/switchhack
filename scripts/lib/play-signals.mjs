import { GAME_ALIASES } from "./aliases.mjs";
import { normalizeTitle } from "./refresh-utils.mjs";

export function recent(date, days, now = Date.now()) {
  const age = now - Date.parse(date);
  return age >= 0 && age <= days * 86400000;
}

function matcher(items, names) {
  const all = items.map(item => [item.slug, names(item).map(normalizeTitle).filter(key => key.length >= 3)]);
  return raw => {
    const text = " " + normalizeTitle(raw) + " ";
    return all.filter(([, keys]) => keys.some(k => text.includes(" " + k + " "))).map(([id]) => id);
  };
}

// Treat posts as observations, never new compatibility verdicts. Only return
// enumerated fields, a build and (for public discussions) a validated citation.
export function discussionSignals(games, projects, records, now = Date.now()) {
  const gameKeys = matcher(games, g => [g.name, ...g.aliases || [], ...GAME_ALIASES[g.slug] || []]);
  const projectKeys = matcher(projects, p => [p.slug, p.name, ...(p.slug === "lichii" ? ["lichi"] : [])]);
  const rows = [], seen = new Set();
  for (const { text, at, source, url, project } of records) {
    if (!text || !recent(at, 30, now) || !["Reddit","GBAtemp","Discord","GitHub"].includes(source)) continue;
    const content = text.toLowerCase().replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();
    const matches = gameKeys(content);
    if (matches.length !== 1) continue;
    const slug = matches[0];
    const ids = new Set(projectKeys(content));
    if (project) ids.add(project);
    if (ids.size !== 1) continue;
    const [key] = ids;
    if (/\b(?:never|no longer|fixed|no|not|heard|rumor|does anyone|anyone else get|donor|host game|hypothetical)\b/.test(content)) continue;
    const versions = [...content.matchAll(/\b(?:build\s*#?\s*|v)(\d+(?:\.\d+){0,3})\b/g)];
    const builds = new Set(versions.map(m => m[1]));
    if (builds.size !== 1) continue;
    const [build] = builds;
    if (build.length > 20) continue;
    // A bare v1.2 can be the game version. Require the project right before it.
    if (!versions.some(m => m[0].startsWith("build") ||
      normalizeTitle(content.slice(0, m.index)).endsWith(normalizeTitle(key)))) continue;
    const issue = /\b(black screen|crashes|crashed|hangs|freezes|unplayable|fails to boot)\b/.test(content);
    const works = /\bi (?:finished|completed|played) (?:a|the) (?:race|cup|game|chapter|match|campaign|level)\b/.test(content);
    if (issue === works || (issue && source !== "GitHub" && !/\b(?:i|my|im)\b/.test(content))) continue;
    const fingerprint = content.replace(/[^a-z0-9]/g, "");
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    const link = String(url || "");
    const valid = source === "Reddit" ? /^https:\/\/(?:www\.)?reddit\.com\/r\/[\w]+\/comments\/[a-z0-9]+\/[\w/]*$/i :
      source === "GBAtemp" ? /^https:\/\/gbatemp\.net\/threads\/[\w./-]+$/ :
      source === "GitHub" ? /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+$/ : null;
    const mode = /multiplayer|split.screen|co.op|online play/.test(content) ? "multiplayer" : "general";
    rows.push({ slug, key, source, build, mode, issue, day: at.slice(0, 10),
      ...(valid?.test(link) && { url: link }) });
  }
  return rows;
}

// The comparison is lexicographic. More posts or stars cannot buy a higher rank.
export function recommend(routes, signals, now = Date.now()) {
  const picks = {};
  for (const platform of ["PC", "Switch 2"]) {
    const eligible = [];
    for (const r of routes.filter(route => route.platform === platform)) {
      if (!r.playable || r.held || !r.fresh || !r.reason || !(r.setup || r.converges)) continue;
      const scoped = signals.filter(o => o.slug === r.slug && o.key === r.key && o.mode === "general" &&
        r.builds.includes(o.build) && recent(o.day, 30, now));
      if (r.builds.some(b => new Set(scoped.filter(o => o.issue && o.build === b).map(o => o.source)).size >= 2)) continue;
      const corroborated = scoped.some(o => !o.issue && o.url) && !scoped.some(o => o.issue);
      eligible.push({ route: r, rank: [r.converges, r.setup, corroborated].map(Boolean).map(Number).join("") });
    }
    eligible.sort((a,b) => b.rank.localeCompare(a.rank));
    if (eligible.length && eligible[0].rank !== eligible[1]?.rank) picks[platform] = eligible[0].route;
  }
  return picks;
}

// List-level versions (for instance Kanso) are not individual game tests.
// Independent, public, build-specific play reports can fill that gap.
export function corroboration(route, signals, now) {
  if (!route.fresh || !route.playable || route.held) return [];
  const byBuild = new Map();
  for (const row of signals) {
    if (row.key !== route.key || row.slug !== route.slug || row.mode !== "general" || !recent(row.day,30,now)) continue;
    if (route.builds.length && !route.builds.includes(row.build)) continue;
    if (!byBuild.has(row.build)) byBuild.set(row.build,[]);
    byBuild.get(row.build).push(row);
  }
  for (const reports of byBuild.values()) {
    const publicRows = reports.filter(row => row.url && !row.issue);
    if (!reports.some(row => row.issue) && new Set(publicRows.map(row => row.source)).size >= 2)
      return [...new Map(publicRows.map(row => [row.source,row])).values()];
  }
  return [];
}
