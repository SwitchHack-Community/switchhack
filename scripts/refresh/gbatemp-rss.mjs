import { createHash } from "node:crypto";
import { fetchText, logStep, nowIso, readJson, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

/**
 * GBAtemp Switch 2 forum RSS → data/gbatemp.json (merge)
 *
 * The forum HTML 403s plain Node fetches and needs the local browser. The public
 * RSS feed returns 200 from CI, so this step keeps the thread index and post
 * bodies fresh without Chrome or cookies. The browser step can still add reply
 * counts and pagination locally; its merge preserves the body/links written here.
 */

export const FEED_URL = "https://gbatemp.net/forums/nintendo-switch-2.776/index.rss";
const WINDOW_DAYS = 30;
const MAX_THREADS = 400;
const MAX_BODY = 4000;
const RELEVANT =
  /\b(exploit|jailbreak|jailbreak(ed|ing)?|hack(ed|ing)?|kaihen|ns2jb|seedsow|bedrop|cfw|modchip|homebrew|nsp|xci|nup|backup|firmware|ban(ned)?|brick|emulat|recomp|loader)\b/i;
const BAN_RE = /\b(ban|banned|banning|2124-4508|2811-1007)\b/i;
const LINK_RE = /https?:\/\/(?:www\.)?(?:github|gitlab)\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/gi;

const decode = (value) =>
  String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");

const plain = (value) =>
  decode(value)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const tag = (xml, name) => {
  const match = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i"));
  return match ? match[1] : "";
};

export const parseFeed = (xml) => {
  const items = String(xml || "").match(/<item\b[\s\S]*?<\/item>/gi) || [];
  const threads = [];
  for (const item of items) {
    const title = plain(tag(item, "title"));
    const link = plain(tag(item, "link"));
    const guid = plain(tag(item, "guid"));
    const dateText = plain(tag(item, "pubDate"));
    const description = tag(item, "description");
    const content = tag(item, "content:encoded");
    const rawText = `${item}`;
    const links = [...new Set((rawText.match(LINK_RE) || []).map((url) => url.replace(/[.,;:)]+$/, "")))];
    const body = plain(`${description} ${content}`).slice(0, MAX_BODY);
    if (!title || !link) continue;
    const id =
      link.match(/\/threads\/[^/]*\.(\d+)\/?/)?.[1] ||
      guid.match(/\.(\d+)\/?$/)?.[1] ||
      guid ||
      link;
    const stamp = dateText && Number.isFinite(Date.parse(dateText)) ? new Date(dateText).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
    threads.push({
      id: String(id),
      guid: guid || null,
      title,
      url: link,
      body,
      links,
      startedAt: stamp,
      lastPostAt: stamp,
      replies: 0,
      relevant: RELEVANT.test(`${title} ${body}`),
      banCandidate: BAN_RE.test(title),
      source: "rss",
    });
  }
  return threads;
};

// RSS may fall back to a GUID or URL. Persist only numeric IDs or their opaque equivalents.
const threadKey = (id) => /^\d+$/.test(id)
  ? String(id)
  : createHash("sha256").update(String(id)).digest("hex");

export const runGbatempRss = async () => {
  const now = nowIso();
  const since = Date.now() - WINDOW_DAYS * 86400000;
  const previous = await readJson("gbatemp").catch(() => ({ threads: [] }));
  const snapshot = await readJson("gbatemp-snapshot").catch((error) => {
    if (error.code === "ENOENT") return { ids: [] };
    throw error;
  });
  const seen = new Set([...snapshot.ids, ...(previous.threads || []).map((thread) => threadKey(thread.id))]);
  let xml;
  try {
    const response = await fetchText(FEED_URL, {
      cacheKey: "gbatemp-rss",
      ttlMs: 20 * 60 * 1000,
      timeoutMs: 30000,
      retries: 1,
      headers: { accept: "application/rss+xml, application/xml, text/xml, */*" },
    });
    if (response.stale) throw new Error("Only a stale cached feed was available");
    if (response.status >= 400) throw new Error(`HTTP ${response.status}`);
    xml = response.text;
  } catch (error) {
    logStep(`gbatempRss: feed unavailable (${error.message}); keeping stored index`);
    return [{ kind: "source", refreshFailed: true, title: "GBAtemp RSS unavailable", detail: error.message, url: FEED_URL }];
  }
  const fetched = parseFeed(xml);
  if (!fetched.length) {
    logStep("gbatempRss: empty feed; keeping stored index");
    return [{ kind: "source", refreshFailed: true, title: "GBAtemp RSS returned no items", url: FEED_URL }];
  }
  const byId = new Map();
  for (const thread of previous.threads || []) {
    if (!thread?.id) continue;
    byId.set(String(thread.id), thread);
  }
  for (const thread of fetched) {
    const old = byId.get(thread.id);
    byId.set(thread.id, {
      ...old,
      ...thread,
      // The browser reader has real reply counts and latest-post dates.
      replies: Math.max(Number(thread.replies || 0), Number(old?.replies || 0)),
      lastPostAt: old?.source !== "rss" && old?.lastPostAt ? old.lastPostAt : thread.lastPostAt || old?.lastPostAt || null,
      body: thread.body || old?.body || "",
      links: [...new Set([...(thread.links || []), ...(old?.links || [])])],
    });
  }
  const threads = [...byId.values()]
    .filter((thread) => {
      const stamp = thread.lastPostAt || thread.startedAt;
      return !stamp || Date.parse(stamp) >= since;
    })
    .sort((a, b) => String(b.lastPostAt || "").localeCompare(String(a.lastPostAt || "")))
    .slice(0, MAX_THREADS);
  const fresh = threads.filter((thread) => !seen.has(threadKey(thread.id)) && thread.relevant).slice(0, 8);
  const review = fresh.map((thread) => ({
    kind: "thread",
    title: `GBAtemp: ${thread.title}`,
    detail: "New forum thread from the public RSS feed. Read it before it turns into a claim.",
    url: thread.url,
  }));
  const doc = {
    ...previous,
    updatedAt: now,
    source: previous.source || { name: "GBAtemp Switch 2 forum", url: "https://gbatemp.net/forums/nintendo-switch-2.776/", tier: 1, kind: "forum" },
    transport: previous.transport && previous.transport !== "none" ? previous.transport : "rss",
    rssUpdatedAt: now,
    rssUrl: FEED_URL,
    windowDays: WINDOW_DAYS,
    counts: {
      threads: threads.length,
      relevant: threads.filter((thread) => thread.relevant).length,
      banCandidates: threads.filter((thread) => thread.banCandidate).length,
      newThisRun: fresh.length,
      withBody: threads.filter((thread) => thread.body).length,
    },
    threads,
  };
  await writeJsonIfChanged("gbatemp", doc);
  // Keep earlier IDs when a clean runner sees only the latest page of RSS.
  const ids = new Set([...threads.map((thread) => threadKey(thread.id)), ...snapshot.ids]);
  await writeJsonIfChanged("gbatemp-snapshot", { ids: [...ids].slice(0, MAX_THREADS) });
  logStep(`gbatempRss: ${fetched.length} feed items, ${threads.length} threads indexed, ${threads.filter((thread) => thread.body).length} with bodies`);
  return review;
};
