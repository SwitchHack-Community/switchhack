import { readFile } from "node:fs/promises";
import { acceptForum } from "../lib/forum-observations.mjs";
import { readJson, writeJsonIfChanged, nowIso, fetchText, fetchJson, logStep } from "../lib/refresh-utils.mjs";
import { discussionSignals, recent } from "../lib/play-signals.mjs";
import { repository } from "../lib/repository.mjs";
import { parseWiki } from "./emulation.mjs";
import { matchGame } from "./pc-evidence.mjs";

const optional = name => readJson(name).catch(e => {
  if (e.code !== "ENOENT") throw e;
  return {};
});
const options = { timeoutMs: 9000, retries: 0 };
const requireOk = res => {
  if (res.status !== 200 || res.stale) throw Error("HTTP " + res.status + (res.stale ? " (cached fallback)" : ""));
  return res;
};

export function reportSamples(html, report) {
  if (!html.includes('rel="canonical" href="' + report.url + '"') ||
      !html.includes("Latest of " + report.reports + " reports.") ||
      !html.includes("Median result: " + report.median)) throw Error("Report index changed");
  const rows = [];
  for (const [li] of html.matchAll(/<li>[\s\S]*?<\/li>/gi)) {
    const id = li.match(/href="\/reports\/([a-f0-9-]{36})"/)?.[1];
    const status = li.match(/<\/i>(Perfect|Playable|Runs|Loads|Unplayable)<\/span>/)?.[1];
    const date = li.match(/<time datetime="(\d{4}-\d\d-\d\d)T/)?.[1];
    if (!id || !status || !date) continue;
    const build = li.match(/· Build (\d+) ·/)?.[1] || null;
    const title = li.match(/<a [^>]+>([^<]+)<\/a>/)?.[1] || "";
    const caution = /slow|stutter|hitch|low fps/i.test(title) ? "performance" :
      /black screen|crash|freez/i.test(title) ? "stability" : null;
    rows.push({ id, status, build, date, caution });
  }
  if (!rows.length || rows[0].status !== report.status || rows[0].date !== report.latestAt.slice(0,10))
    throw Error("Report rows missing or inconsistent");
  return rows;
}

// Only expose structured capabilities from this independently checked external
// project. No link or file supplied in a community post becomes a download.
export function nativeFacts(markdown) {
  if (!/Mario Kart World/i.test(markdown) || !/native program for Linux and Windows/i.test(markdown))
    throw Error("Unrecognized project description");
  return {
    versions: markdown.match(/versions ([\d., and]+)\)/i)?.[1]?.match(/\d+\.\d+\.\d+/g) || [],
    racing: /Races run at \d+ fps/i.test(markdown),
    offline: /no online play/i.test(markdown),
    amd: /AMD drivers the GPU can hang/i.test(markdown)
  };
}

async function readNative() {
  const repo = requireOk(await fetchJson("https://api.github.com/repositories/1451554320", options)).json;
  if (repo.id !== 1451554320 || repo.full_name !== "adriadam10/mkw-recomp" || repo.archived || repo.disabled)
    return { retired: true };
  const md = requireOk(await fetchText("https://raw.githubusercontent.com/adriadam10/mkw-recomp/HEAD/README.md",options)).text;
  return nativeFacts(md);
}

async function readIssues(project, now) {
  const id = project.repositoryIdentity?.id;
  const repo = repository(project)?.repo;
  if (!repo || !/^\d+$/.test(id) || project.repositoryIdentity.provider !== "api.github.com") return [];
  const since = new Date(now - 30 * 86400000).toISOString();
  const res = await fetchJson("https://api.github.com/repositories/" + id +
    "/issues?state=open&sort=updated&per_page=50&since=" + since,options);
  if (res.status === 410) return [];
  const items = requireOk(res).json;
  if (!Array.isArray(items)) throw Error("Unexpected issue response");
  return items.filter(i => !i.pull_request && i.state === "open" &&
    i.html_url === "https://github.com/" + repo + "/issues/" + i.number)
    .map(i => ({ source:"GitHub", project:project.slug, at:i.created_at, url:i.html_url,
      text:i.title + " " + (i.body || "").slice(0,1500) }));
}

export async function collectPlay(coverage = null) {
  coverage ??= (await optional("refresh-health")).coverage || {};
  const [old, pc, {games}, {projects}, reddit, forum, discord] = await Promise.all([
    optional("play-evidence"), readJson("pc-evidence"), readJson("games"), readJson("projects"),
    optional("community-snapshot"), optional("gbatemp"), optional("discord-messages")]);
  const review = [], now = Date.now(), at = nowIso();
  async function capture(label, previous, fn) {
    try {
      const value = await fn();
      return { verifiedAt: at, ...value };
    } catch (error) {
      review.push({ kind:"source", refreshFailed:true, title:label + " unavailable", detail:error.message });
      return { ...previous, failed:true };
    }
  }
  const wiki = await capture("Eglantine game evidence",old.wiki, async () => {
    const response = requireOk(await fetchText("https://raw.githubusercontent.com/wiki/Eglantine-Community/Eglantine/Game-Compatibility.md",
      { ...options, cacheKey:"eglantine-wiki", ttlMs:7200000 }));
    const rows = parseWiki(response.text).map(row => ({
      slug:matchGame(row.title,games), version:row.gameVersion, state:row.state, build:row.build,
      date:row.reportedOn, notes:row.notes.slice(0,500)
    })).filter(r => r.slug);
    if (!rows.length || (old.wiki?.rows && rows.length < old.wiki.rows.length / 2))
      throw Error("Unexpected compatibility table size");
    return { rows, verifiedAt:response.fetchedAt || at };
  });
  const native = await capture("MKW Recomp",old.native,readNative);
  const samples = {};
  // The public index is already collected by pcEvidence. Fetch the detail page
  // only for a changed or aging result capable of qualifying for a recommendation.
  for (const r of pc.reports) {
    if (!r.slug || r.reports < 5 || !recent(r.latestAt,90,now) ||
        !/^https:\/\/lichii\.zortos\.me\/games\/[a-z0-9-]+$/.test(r.url)) continue;
    const previous = old.samples?.[r.slug];
    const stamp = [r.url,r.latestAt,r.reports,r.status,r.median].join("|");
    if (stamp === previous?.stamp && !previous.failed && recent(previous.verifiedAt,0.5,now)) {
      samples[r.slug] = previous;
      continue;
    }
    samples[r.slug] = await capture("Lichii results for " + r.slug,previous,async () => ({
      stamp, rows:reportSamples(requireOk(await fetchText(r.url,options)).text,r)
    }));
  }
  const records = [];
  for (const p of reddit.posts || []) {
    const base = { source:"Reddit", at:p.createdAt, url:p.url };
    records.push({ ...base, text:p.title+" "+(p.body || "") });
    for (const reply of p.topReplies || []) {
      // A reply without a timestamp inherits the older thread date, never today.
      records.push({ ...base, at:reply.createdAt || p.createdAt, text:reply.body });
    }
  }
  for (const t of forum.threads || []) records.push({ source:"GBAtemp", at:t.startedAt, url:t.url, text:t.title+" "+(t.body || "") });
  for (const m of discord.messages || []) if (!m.missingAt && !m.authorBot)
    records.push({ source:"Discord", at:m.createdAt, text:m.content });
  for (const p of projects.filter(p => ["eglantine","lichii","kanso","n-launcher"].includes(p.slug) && !p.repoStatus && !p.archived)) {
    try { records.push(...await readIssues(p,now)); }
    catch (error) { review.push({kind:"source",refreshFailed:true,title:p.name+" issue check failed",detail:error.message}); }
  }
  const signals = discussionSignals(games,projects,records,now);
  const file = process.env.COMMUNITY_FEED_FILE;
  const fallback = file && (!forum.rssUpdatedAt || coverage.gbatempRss === "degraded")
    ? await readFile(file, "utf8").then(raw => acceptForum(JSON.parse(raw).forumObservations,games,projects,now)).catch(() => null)
    : null;
  if (fallback) {
    logStep("play: checked " + fallback.threads + " GBAtemp threads through the community collector");
    for (const row of fallback.observations) {
      if (!signals.some(s => s.url === row.url)) signals.push(row);
    }
  }
  // The public checkout contains no raw forum or Discord files. Carry only
  // derived observations through missing collectors, never raw text or IDs.
  for (const row of old.signals || []) {
    if (recent(row.day,30,now) && ((row.source==="GBAtemp" && !forum.threads) ||
        (row.source==="Discord" && !discord.messages) || (row.source==="Reddit" && !reddit.posts)))
      if (!signals.some(s => s.source === row.source && s.url === row.url && s.key === row.key && s.slug === row.slug && s.build === row.build)) signals.push(row);
  }
  // Mixed comparisons can document a boot without supporting a verdict.
  const leads = [];
  for (const p of reddit.posts || []) {
    const text = p.title + " " + (p.body || "");
    if (!recent(p.createdAt,30,now) || !/^https:\/\/www\.reddit\.com\/r\/\w+\/comments\/\w+\/[\w/]*$/.test(p.url)) continue;
    const match = text.match(/\b(nx2-flow|kanso|n[ -]launcher) is the only one that actually boots the game, but it only runs on v[\d.]+/i);
    if (!match) continue;
    const titles = games.filter(g => text.toLowerCase().includes(g.name.toLowerCase()));
    if (titles.length === 1) leads.push({slug:titles[0].slug,key:match[1].toLowerCase().replace(" ","-"),url:p.url,day:p.createdAt.slice(0,10)});
  }
  const doc = { wiki,native,samples,signals,leads, feeds:{
    reddit:reddit.collectedAt || null, forum:fallback?.at || forum.rssUpdatedAt || forum.updatedAt || null,
    forumViaCollector:Boolean(fallback),
    discord:Boolean(discord.messages), degraded:Object.keys(coverage).filter(k =>
      ["community","discordMessages","gbatempRss","pcEvidence","compat"].includes(k) && coverage[k]==="degraded")
  }};
  await writeJsonIfChanged("play-evidence",doc);
  logStep("play: "+wiki.rows?.length+" wiki entries, "+Object.keys(samples).length+" report pages, "+signals.length+" scoped discussion signals");
  return review;
}
