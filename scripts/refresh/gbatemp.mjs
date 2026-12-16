import { fetchHtml, ensureBrowser } from "../lib/browser.mjs";
import { logStep, nowIso, readJson, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

/**
 * GBAtemp Switch 2 forum → data/gbatemp.json
 *
 * The forum answers a plain Node fetch with 403 and no useful body, but loads
 * normally in a real browser. This step reads the first pages of the forum
 * through the local Chrome (see lib/browser.mjs) and keeps a 30-day thread
 * index. New threads that look scene-relevant open a review item.
 *
 * A signed-in browser is optional: the public forum reads fine. Sessions persist
 * in .cache/chrome, so a one-time sign-in also covers member-only threads.
 */

const FORUM = "https://gbatemp.net/forums/nintendo-switch-2.776/";
const PAGES = 2;
const WINDOW_DAYS = 30;
const MAX_THREADS = 400;

const RELEVANT =
  /\b(exploit|jailbreak|jailbreak(ed|ing)?|hack(ed|ing)?|kaihen|ns2jb|seedsow|bedrop|cfw|modchip|homebrew|nsp|xci|nup|backup|firmware|ban(ned)?|brick|emulat|recomp|loader)\b/i;

/** Ban reports are candidates for the ledger; bricks are deliberately excluded. */
const BAN_RE = /\b(ban|banned|banning|2124-4508|2811-1007)\b/i;

const decode = (value) =>
  String(value || "")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();

const parseCount = (value) => {
  const text = String(value || "").trim().toLowerCase();
  const number = parseFloat(text.replace(/[^\d.]/g, ""));
  if (!Number.isFinite(number)) return 0;
  if (text.includes("k")) return Math.round(number * 1000);
  if (text.includes("m")) return Math.round(number * 1000000);
  return Math.round(number);
};

const parseThreads = (html) => {
  const parts = html.split(/<div class="structItem structItem--thread/).slice(1);
  const threads = [];
  for (const block of parts) {
    const href = (block.match(/uix-href="(\/threads\/[^"]+)"/) || [])[1];
    const titleMatch = block.match(/data-tp-primary="on"[\s\S]*?>([\s\S]*?)<\/a>/);
    const title = decode(titleMatch ? titleMatch[1] : "");
    if (!href || !title) continue;
    const started = (block.match(/structItem-startDate[\s\S]*?<time[^>]*datetime="([^"]+)"/) || [])[1];
    const latest = (block.match(/structItem-latestDate[^>]*datetime="([^"]+)"/) || [])[1];
    const replies = (block.match(/<dt>Replies<\/dt>\s*<dd>([^<]+)<\/dd>/) || [])[1];
    threads.push({
      id: (href.match(/\.(\d+)\/?$/) || [])[1] || href,
      title,
      url: `https://gbatemp.net${href}`,
      startedAt: started ? new Date(started).toISOString().replace(/\.\d{3}Z$/, "Z") : null,
      lastPostAt: latest ? new Date(latest).toISOString().replace(/\.\d{3}Z$/, "Z") : null,
      replies: replies ? parseCount(replies) : 0,
      relevant: RELEVANT.test(title),
      banCandidate: BAN_RE.test(title),
    });
  }
  return threads;
};

export const runGbatemp = async () => {
  const now = nowIso();
  const since = Date.now() - WINDOW_DAYS * 86400000;
  const previous = await readJson("gbatemp").catch(() => ({ threads: [] }));
  const seen = new Set((previous.threads || []).map((thread) => thread.id));
  const review = [];

  if (!(await ensureBrowser({ launch: !process.env.CI }))) {
    const last = previous.updatedAt || previous.threads?.[0]?.lastPostAt;
    const ageHours = last ? (Date.now() - Date.parse(last)) / 3600000 : Infinity;
    if (!(ageHours <= 72)) {
      review.push({
        kind: "source", refreshFailed: true,
        title: "GBAtemp index not refreshed",
        detail: "No local Chrome over CDP. The forum 403s a plain fetch, so the stored index was kept.",
        url: FORUM,
      });
    }
    logStep("gbatemp: no browser; keeping the stored index");
    return review;
  }

  const fetched = [];
  let transport = "browser";
  for (let page = 1; page <= PAGES; page += 1) {
    const url = page === 1 ? FORUM : `${FORUM}page-${page}`;
    try {
      const html = await fetchHtml(url, { launch: false, waitMs: 1200, timeoutMs: 25000 });
      const threads = parseThreads(html);
      logStep(`gbatemp: page ${page} → ${threads.length} threads`);
      fetched.push(...threads);
    } catch (error) {
      logStep(`gbatemp: page ${page} failed (${error.message})`);
      transport = fetched.length ? "browser-partial" : "none";
    }
  }

  if (!fetched.length) return [{kind:"source", refreshFailed:true, title:"Empty GBAtemp index", url:FORUM}];
  const byId = new Map();
  for (const thread of previous.threads || []) {
    if (!thread?.id) continue;
    byId.set(String(thread.id), thread);
  }
  for (const thread of fetched) {
    if (!thread?.id) continue;
    const old = byId.get(String(thread.id));
    const stamp = thread.lastPostAt || thread.startedAt;
    if (stamp && Date.parse(stamp) < since) continue;
    byId.set(String(thread.id), {
      ...old,
      ...thread,
      body: thread.body || old?.body || "",
      links: [...new Set([...(old?.links || []), ...(thread.links || [])])],
      guid: thread.guid || old?.guid || null,
    });
  }
  const threads = [...byId.values()]
    .filter((thread) => {
      const stamp = thread.lastPostAt || thread.startedAt;
      return !stamp || Date.parse(stamp) >= since;
    })
    .sort((a, b) => String(b.lastPostAt || "").localeCompare(String(a.lastPostAt || "")))
    .slice(0, MAX_THREADS);

  const fresh = threads.filter((thread) => !seen.has(thread.id) && thread.relevant).slice(0, 8);
  const freshBans = threads.filter((thread) => !seen.has(thread.id) && thread.banCandidate).slice(0, 5);
  for (const thread of freshBans) {
    review.push({
      kind: "ban",
      title: `Possible ban report: ${thread.title}`,
      detail: "New GBAtemp thread with a ban keyword. Read it before adding a ledger event; bricks are not counted.",
      url: thread.url,
    });
  }
  for (const thread of fresh) {
    review.push({
      kind: "source",
      title: `GBAtemp: ${thread.title}`,
      detail: `New thread in the Switch 2 forum${thread.replies ? ` (${thread.replies} replies)` : ""}. Read it before it turns into a claim.`,
      url: thread.url,
    });
  }

  const doc = {
    updatedAt: now,
    source: { name: "GBAtemp Switch 2 forum", url: FORUM, tier: 1, kind: "forum" },
    transport,
    windowDays: WINDOW_DAYS,
    counts: {
      threads: threads.length,
      relevant: threads.filter((thread) => thread.relevant).length,
      banCandidates: threads.filter((thread) => thread.banCandidate).length,
      newThisRun: fresh.length,
    },
    threads,
  };

  await writeJsonIfChanged("gbatemp", doc);
  logStep(`gbatemp: ${threads.length} threads (${doc.counts.relevant} relevant), ${fresh.length} new`);
  return review;
};
