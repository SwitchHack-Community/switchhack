import { FEED_URL, parseFeed } from "../refresh/gbatemp-rss.mjs";
import { discussionSignals, recent } from "./play-signals.mjs";
import { fetchText, nowIso, readJson } from "./refresh-utils.mjs";

// Supplement the game comparison when hosted runners cannot reach the feed.
// No raw post body, username, thread title, arbitrary links or Discord data
// crosses the collector boundary. Keep the direct RSS health check independent.
export function forumObservations(xml, games, projects, at = nowIso()) {
  const threads = parseFeed(xml);
  if (!threads.length) throw Error("Empty forum feed");
  const records = threads.map(t => ({
    source:"GBAtemp", at:t.startedAt, url:t.url, text:t.title + " " + t.body
  }));
  const observations = discussionSignals(games,projects,records,Date.parse(at));
  return { at, threads:threads.length, observations:observations.filter(o => o.url) };
}

export async function collectForumObservations() {
  const [response, {games}, {projects}] = await Promise.all([
    fetchText(FEED_URL,{timeoutMs:10000,retries:0}),readJson("games"),readJson("projects")
  ]);
  if (response.status !== 200 || response.stale) throw Error("Forum feed unavailable");
  return forumObservations(response.text,games,projects);
}

// CI treats the branch as data only. Reject the entire payload on a bad row.
export function acceptForum(feed, games, projects, now = Date.now()) {
  if (!recent(feed?.at,1/24,now) || !Number.isSafeInteger(feed.threads) || feed.threads < 1 ||
      feed.threads > 400 || !Array.isArray(feed.observations) || feed.observations.length > feed.threads) return null;
  const observations = [];
  for (const row of feed.observations) {
    if (!row || row.source !== "GBAtemp" || typeof row.issue !== "boolean" ||
        !["general","multiplayer"].includes(row.mode) || !recent(row.day,30,now) ||
        !/^\d{4}-\d\d-\d\d$/.test(row.day) || !games.some(g => g.slug === row.slug) ||
        !projects.some(p => p.slug === row.key) || typeof row.build !== "string" ||
        !/^\d+(?:\.\d+){0,3}$/.test(row.build) || row.build.length > 20 ||
        typeof row.url !== "string" || !/^https:\/\/gbatemp\.net\/threads\/[\w.-]+\.\d+\/?$/.test(row.url)) return null;
    const {slug,key,source,build,mode,issue,day,url} = row;
    observations.push({slug,key,source,build,mode,issue,day,url});
  }
  return { at:new Date(feed.at).toISOString(), threads:feed.threads, observations };
}
