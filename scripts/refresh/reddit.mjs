import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { evaluate, fetchAllInPage, fetchJsonInPage, withTab } from "../lib/browser.mjs";
import { GAME_ALIASES, TRACKED_TOOL_HINTS } from "../lib/aliases.mjs";
import {
  CACHE_DIR,
  fetchJson,
  logStep,
  normalizeTitle,
  nowIso,
  readJson,
  writeJsonIfChanged,
} from "../lib/refresh-utils.mjs";

/**
 * r/switch2hacks → data/community.json
 *
 * The subreddit is the densest public source of Switch 2 compatibility reports,
 * but Reddit answers Node's fetch with a bot challenge (HTTP 403) from many
 * networks. This step therefore has three transports, tried in order:
 *
 *   1. OAuth          — needs REDDIT_CLIENT_ID + REDDIT_CLIENT_SECRET in the env.
 *   2. Public JSON    — https://www.reddit.com/r/<sub>/new.json (works on some networks).
 *   3. Capture file   — .cache/reddit/<sub>-posts.json, written from a logged-in
 *                       browser (see `npm run refresh:reddit` docs in README).
 *
 * Whatever the transport, posts accumulate in data/community.json and roll off
 * after WINDOW_DAYS, so one blocked run never blanks the community signal.
 */

/**
 * Which subreddits to read, and how deeply to match each one.
 *   full  — title + selftext + top replies (the scene subs)
 *   body  — title + selftext (adjacent topics)
 *   title — title only (general subs, where bodies are noisy)
 */
const SUBREDDITS = [
  { name: "switch2hacks", depth: "full" },
  { name: "SwitchPirates2", depth: "full" },
  { name: "SwitchHacks", depth: "body" },
];

const WINDOW_DAYS = 30;
const MAX_STORED_POSTS = 4000;
const MAX_SAMPLES = 4;
const MAX_FEED = 60;

const captureFile = (sub) => join(CACHE_DIR, "reddit", `${sub}-posts.json`);
const USER_AGENT = "SwitchHack/1.0 (+https://switchhack.com; community signal)";


const WORKS_RE =
  /\b(works?|working|runs?|running|playable|playing|boots?|launches|launch(es|ed)?|stable|perfect|confirmed|tested (?:and )?working)\b/i;
const ISSUES_RE =
  /\b(crash(es|ed|ing)?|freez(e|es|ing)|stuck|black screen|soft ?lock|broken|fails?|failing|trouble|problems?|issues?|only boots?|do(?:es)? not work|don'?t work|doesn'?t (?:work|boot|launch|run|load)|won'?t (?:boot|launch|run|work|load)|not working|never (?:works?|boots?)|unplayable|stutter(s|ing)?|corrupt(s|ed)?)\b/i;
/* A post is about the PC lane when it names the PC/recomp/emulator path. */
const PC_RE =
  /\b(pc|steam(?: ?deck)?|windows|linux|recomp(?:s|iled|ilation)?|emulat(?:e|es|ed|or|ors|ion)|vulkan|raytrac(?:ing|ed)?|rtx|gpu|longshot|mod loader|modding tools)\b/i;

const pageUrl = (id, sub) => `https://www.reddit.com/r/${sub}/comments/${String(id).replace(/^t3_/, "")}/`;

/* A stable, salted hash keeps author-independence checks possible without
   storing usernames in any committed snapshot or public build. */
export const hashAuthor = (author) => {
  const value = String(author || "").trim().toLowerCase();
  if (!value || value === "[deleted]") return null;
  return createHash("sha256")
    .update(`${process.env.COMMUNITY_HASH_SALT || "switchhack-community"}:${value}`)
    .digest("hex")
    .slice(0, 16);
};

const normalizePost = (raw, subreddit) => {
  if (!raw) return null;
  const subName =
    typeof raw.subreddit === "string" && raw.subreddit.trim() ? raw.subreddit.trim() : subreddit || null;
  const id = String(raw.id || raw.name || "").replace(/^t3_/, "");
  if (!id) return null;
  const createdAt =
    raw.createdAt ||
    raw.created_utc && new Date(raw.created_utc * 1000).toISOString() ||
    raw.created ||
    raw.ts;
  const iso = createdAt && !Number.isNaN(Date.parse(createdAt)) ? new Date(createdAt).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
  if (!iso) return null;
  const title = String(raw.title || "").replace(/\s+/g, " ").trim();
  if (!title) return null;
  const permalink = raw.permalink || raw.url || "";
  const author = raw.author ? String(raw.author).replace(/^\/?u\//i, "").trim() || null : null;
  return {
    id,
    title,
    author,
    authorHash: raw.authorHash || hashAuthor(author),
    // Keep the destination separate from the discussion permalink.
    externalUrl: String(raw.url_overridden_by_dest || raw.externalUrl || raw.url || "")
      .match(/^https:\/\/(?:www\.)?(?:github|gitlab)\.com\/[\w.-]+\/[\w.-]+/i)?.[0] || null,
    body: String(raw.body || raw.selftext || "").replace(/\s+/g, " ").trim().slice(0, 4000),
    url: /^https?:\/\//.test(permalink) ? permalink.split("?")[0] : pageUrl(id, subName || "switch2hacks"),
    subreddit: subName,
    createdAt: iso,
    score: Number(raw.score || 0),
    comments: Number(raw.comments ?? raw.num_comments ?? 0),
    topReplies: Array.isArray(raw.topReplies) ? raw.topReplies.slice(0, 3) : [],
  };
};

const listingToPosts = (json, sub) =>
  (json?.data?.children || []).map((child) => normalizePost(child?.data, sub)).filter(Boolean);

const fetchOauth = async (sub) => {
  const id = process.env.REDDIT_CLIENT_ID;
  const secret = process.env.REDDIT_CLIENT_SECRET;
  if (!id || !secret) return null;
  const tokenResponse = await fetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": USER_AGENT,
    },
    body: "grant_type=client_credentials",
  });
  if (!tokenResponse.ok) throw new Error(`Reddit OAuth token HTTP ${tokenResponse.status}`);
  const { access_token: token } = await tokenResponse.json();
  if (!token) throw new Error("Reddit OAuth token missing");
  const response = await fetch(`https://oauth.reddit.com/r/${sub}/new?limit=100&raw_json=1`, {
    headers: { authorization: `Bearer ${token}`, "user-agent": USER_AGENT },
  });
  if (!response.ok) throw new Error(`Reddit OAuth listing HTTP ${response.status}`);
  return listingToPosts(await response.json(), sub);
};

const fetchPublic = async (sub) => {
  const { json } = await fetchJson(`https://www.reddit.com/r/${sub}/new.json?limit=100&raw_json=1`, {
    timeoutMs: 20000,
    retries: 0,
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
  });
  const posts = listingToPosts(json, sub);
  if (!posts.length) throw new Error("Reddit listing returned no posts");
  return posts;
};

/**
 * No OAuth app? Drive the local Chrome (lib/browser.mjs). Reddit answers a real
 * browser session, and a signed-in profile skips the bot challenge entirely.
 */
const fetchBrowser = async (sub) => {
  const json = await fetchJsonInPage(
    `https://www.reddit.com/r/${sub}/`,
    `/r/${sub}/new.json?limit=100&raw_json=1`,
    { launch: true, waitMs: 800, timeoutMs: 30000 }
  );
  const posts = listingToPosts(json, sub);
  if (!posts.length) throw new Error("Reddit browser listing returned no posts");
  return posts;
};

/**
 * Last resort that needs no sign-in: scroll the rendered subreddit and read the
 * post attributes off the DOM. Slower than the JSON endpoint, but it works on a
 * fresh browser profile because the page itself is not challenged.
 */
const scrapeBrowser = async (sub) => {
  const raw = await withTab(
    `https://www.reddit.com/r/${sub}/new/`,
    async (send) => {
      await evaluate(send, "window.__S2 = window.__S2 || {};");
      for (let round = 0; round < 10; round += 1) {
        const count = await evaluate(
          send,
          `(async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const grab = () => {
              for (const node of document.querySelectorAll("shreddit-post")) {
                const id = node.getAttribute("id");
                if (!id) continue;
                window.__S2[id] = {
                  id,
                  ts: node.getAttribute("created-timestamp"),
                  title: node.getAttribute("post-title"),
                  author: node.getAttribute("author") || node.getAttribute("data-author"),
                  score: Number(node.getAttribute("score") || 0),
                  comments: Number(node.getAttribute("comment-count") || 0),
                  permalink: node.getAttribute("permalink"),
                };
              }
            };
            grab();
            for (let i = 0; i < 3; i += 1) {
              window.scrollTo(0, document.documentElement.scrollHeight);
              await sleep(1200);
              grab();
            }
            return Object.keys(window.__S2).length;
          })()`,
          { timeout: 30000 }
        );
        if (count >= 220) break;
      }
      const json = await evaluate(send, "JSON.stringify(Object.values(window.__S2 || {}))");
      return JSON.parse(json || "[]");
    },
    { launch: true, waitMs: 2000, timeoutMs: 60000 }
  );
  return raw
    .map((post) =>
      normalizePost({
        id: String(post.id || "").replace(/^t3_/, ""),
        title: post.title,
        author: post.author,
        body: "",
        permalink: post.permalink,
        createdAt: post.ts,
        score: post.score,
        comments: post.comments,
      })
    )
    .filter(Boolean)
    .map((post) => ({ ...post, subreddit: sub }));
};

const readCapture = async (sub) => {
  try {
    const raw = JSON.parse(await readFile(captureFile(sub), "utf8"));
    const list = Array.isArray(raw) ? raw : raw.posts || [];
    return list.map((post) => normalizePost(post, sub)).filter(Boolean);
  } catch (error) {
    return [];
  }
};

const loadPosts = async (sub, review, previous) => {
  const attempts = [
    ["oauth", fetchOauth],
    ["public", fetchPublic],
    ["browser", fetchBrowser],
    ["browser-dom", scrapeBrowser],
  ];
  for (const [name, run] of attempts) {
    try {
      const posts = await run(sub.name);
      if (posts && posts.length) {
        logStep(`community: ${posts.length} fresh posts from r/${sub.name} via ${name}`);
        return { posts, transport: name };
      }
    } catch (error) {
      logStep(`community: r/${sub.name} ${name} unavailable (${error.message})`);
    }
  }
  const captured = await readCapture(sub.name);
  if (captured.length) {
    logStep(`community: ${captured.length} posts from r/${sub.name} capture`);
    return { posts: captured, transport: "capture" };
  }
  const stored = (previous.subreddits || []).find((item) => item.name === sub.name);
  const lastSeen = stored?.to || previous?.coverage?.to;
  const ageHours = lastSeen ? (Date.now() - Date.parse(lastSeen)) / 3600000 : Infinity;
  if (!(ageHours <= 72)) {
    review.push({
      kind: "source", refreshFailed: true,
      title: `r/${sub.name} unreachable`,
      detail: `OAuth, public JSON, the browser and the capture all came back empty; the last stored window ends ${lastSeen || "never"}.`,
      url: `https://www.reddit.com/r/${sub.name}/`,
    });
  } else {
    logStep(`community: r/${sub.name} has no transport, keeping the window that ends ${lastSeen}`);
  }
  return { posts: [], transport: "none" };
};

const buildIndex = (games) => {
  const index = [];
  for (const game of games) {
    const keys = new Set([normalizeTitle(game.name), ...(GAME_ALIASES[game.slug] || []).map(normalizeTitle)]);
    for (const alias of game.aliases || []) keys.add(normalizeTitle(alias));
    index.push({
      slug: game.slug,
      name: game.name,
      /* Short scene aliases (oot, mkw, sf6, mp4) are real words in their own
         right; the matcher already requires a word boundary on both sides. */
      keys: [...keys].filter((key) => key.split(" ").length > 1 || key.length >= 3),
    });
  }
  return index;
};

const snippetAt = (text, at, key) => {
  const start = Math.max(0, at - 220);
  const end = Math.min(text.length, at + key.length + 220);
  return text.slice(start, end);
};

const classify = (texts) => {
  let works = 0;
  let issues = 0;
  for (const snippet of texts) {
    if (/\b(?:does not|doesn['’]?t|won['’]?t|cannot|can['’]?t|not|never)\s+(?:work|run|boot|launch|play)|\bunplayable\b|\b(?:[0-9]|1[0-9]|2[0-3])\s*fps\b/i.test(snippet)) {
      issues += 1;
      continue;
    }
    if (WORKS_RE.test(snippet)) works += 1;
    if (ISSUES_RE.test(snippet)) issues += 1;
  }
  if (!works && !issues) return "asked";
  if (works && issues) return "mixed";
  return works ? "works" : "issues";
};

const signalFor = (counts) => {
  const { works, issues, asks, mentions } = counts;
  if (!mentions) return "unknown";
  if (works >= issues * 2 && works > 0) return "works";
  if (issues >= works * 2 && issues > 0) return "issues";
  if (works || issues) return "mixed";
  return asks ? "asked" : "mentioned";
};

const postMatchesGame = (post, index) => {
  const haystack = ` ${normalizeTitle(post.title)} ${normalizeTitle(post.body)} `;
  return index.some((game) => game.keys.some((key) => haystack.includes(` ${key} `)));
};

/**
 * Read one thread's first post and top comments from the rendered page. Slower
 * than the comment JSON, but it is not rate-limited and needs no session.
 */
const scrapeThread = async (id, sub) => {
  return withTab(
    `https://www.reddit.com/r/${sub}/comments/${id}/`,
    async (send) => {
      await evaluate(send, "window.scrollTo(0, 1400)");
      const json = await evaluate(
        send,
        `(() => {
          const post = document.querySelector("shreddit-post");
          const body = post?.querySelector('[slot="text-body"]')?.innerText || "";
          const replies = [...document.querySelectorAll("shreddit-comment")]
            .slice(0, 6)
            .map((node) => ({
              score: Number(node.getAttribute("score") || 0),
              body: (node.querySelector('[slot="comment"]')?.innerText || "").slice(0, 500).replace(/\\s+/g, " "),
            }))
            .filter((reply) => reply.body);
          return JSON.stringify({ body: body.replace(/\\s+/g, " ").slice(0, 2000), replies });
        })()`,
        { timeout: 20000 }
      );
      return JSON.parse(json || "{}");
    },
    { launch: true, waitMs: 2500, timeoutMs: 30000 }
  );
};

/**
 * Titles alone are thin. For the threads that name a tracked game, pull the
 * selftext and the top replies from the comment JSON, so the verdict classifier
 * sees what people actually reported rather than a headline.
 */
const enrichWithComments = async (posts, index) => {
  const candidates = posts
    .filter((post) => postMatchesGame(post, index) && !post.body && !(post.topReplies || []).length)
    .slice(0, 6);
  if (!candidates.length) return;
  let results;
  try {
    results = await fetchAllInPage(
      `https://www.reddit.com/r/${candidates[0].subreddit || "switch2hacks"}/`,
      candidates.map((post) => `/r/${post.subreddit || "switch2hacks"}/comments/${post.id}.json?limit=30&raw_json=1`),
      { launch: true, waitMs: 600, timeoutMs: 60000, delayMs: 1200 }
    );
  } catch (error) {
    logStep(`community: comment enrichment skipped (${error.message})`);
    return;
  }
  let enriched = 0;
  results.forEach((result, position) => {
    if (result.status !== 200) return;
    try {
      const payload = JSON.parse(result.body);
      const post = candidates[position];
      const listing = payload?.[0]?.data?.children?.[0]?.data;
      const replies = (payload?.[1]?.data?.children || [])
        .filter((child) => child.kind === "t1")
        .map((child) => ({
          score: Number(child.data.score || 0),
          body: String(child.data.body || "").replace(/\s+/g, " ").slice(0, 500),
        }))
        .filter((reply) => reply.body)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
      if (listing?.selftext) post.body = String(listing.selftext).replace(/\s+/g, " ").slice(0, 2000);
      if (replies.length) post.topReplies = replies;
      if (post.body || replies.length) enriched += 1;
    } catch (error) {
      /* keep the title-only row */
    }
  });
  const throttled = results.filter((result) => result.status === 429).length;

  // JSON is rate-limited hard. Fall back to the rendered thread for a few of them.
  const missed = results
    .map((result, position) => ({ result, post: candidates[position] }))
    .filter(({ result, post }) => result.status !== 200 && !post.body && !(post.topReplies || []).length)
    .slice(0, 8);
  for (const { post } of missed) {
    try {
      const scraped = await scrapeThread(post.id, post.subreddit || "switch2hacks");
      if (scraped.body) post.body = scraped.body;
      if (scraped.replies?.length) post.topReplies = scraped.replies.slice(0, 3);
      if (post.body || post.topReplies) enriched += 1;
    } catch (error) {
      logStep(`community: thread scrape failed for ${post.id} (${error.message})`);
    }
  }

  logStep(
    `community: enriched ${enriched}/${candidates.length} game threads with bodies and replies${throttled ? ` (${throttled} rate-limited, will retry next run)` : ""}`
  );
};

/* ------------------------------------------------------------------ */

// Only a complete collection can replace a live check. The saved clock
// belongs to the collector, never to the runner that reprocesses the posts.
export function freshFeed(doc, previous, now = Date.now()) {
  const at = Date.parse(doc?.collectedAt);
  const last = Date.parse(previous?.collectedAt);
  return at <= now && now - at <= 25 * 60000 && (!Number.isFinite(last) || at >= last)
    && Array.isArray(doc.posts) && doc.posts.length > 0 && doc.posts.length <= MAX_STORED_POSTS
    && Array.isArray(doc.subreddits) && SUBREDDITS.every(sub => doc.subreddits.some(s =>
      s?.name === sub.name && s.fresh > 0 && ["browser", "browser-dom", "public", "oauth"].includes(s.transport))
      && doc.posts.some(post => post?.subreddit === sub.name && post.id && post.title && Date.parse(post.createdAt) <= now));
}

export const runReddit = async () => {
  const [gamesDoc, projectsDoc, rawPrevious, snapshot] = await Promise.all([
    readJson("games"),
    readJson("projects"),
    readJson("community").catch(() => ({ posts: [] })),
    process.env.USE_COMMUNITY_SNAPSHOT === "1"
      ? readJson("community-snapshot").catch(() => null)
      : Promise.resolve(null),
  ]);
  const stored = rawPrevious?.posts?.length ? rawPrevious : snapshot || rawPrevious || { posts: [] };
  const macFeed = process.env.COMMUNITY_FEED_FILE
    ? await readFile(process.env.COMMUNITY_FEED_FILE, "utf8").then(JSON.parse).catch(() => null)
    : null;
  const reuse = freshFeed(macFeed, stored);
  const previous = reuse ? macFeed : stored;
  if (reuse) logStep("community: using complete Mac collection from " + macFeed.collectedAt);
  const review = [];
  const now = nowIso();
  const since = Date.now() - WINDOW_DAYS * 86400000;

  const loaded = [];
  for (const sub of SUBREDDITS) {
    const result = reuse ? { posts: [], transport: "snapshot" } : await loadPosts(sub, review, previous);
    loaded.push({ ...sub, ...result });
  }
  const fresh = loaded.flatMap((item) => item.posts);
  const transport = loaded.map((item) => `${item.name}:${item.transport}`).join(", ");

  const byId = new Map();
  for (const post of [...fresh, ...(previous.posts || []).map((post) => normalizePost(post)).filter(Boolean)]) {
    if (Date.parse(post.createdAt) < since) continue;
    const existing = byId.get(post.id);
    if (!existing) {
      byId.set(post.id, post);
      continue;
    }
    // The rendered-page scrape has no body; never let it overwrite an enriched row.
    if (!existing.body && post.body) existing.body = post.body;
    if (!(existing.topReplies || []).length && (post.topReplies || []).length) existing.topReplies = post.topReplies;
  }
  const all = [...byId.values()];
  for (const post of all) {
    if (typeof post.subreddit !== "string" || !post.subreddit) post.subreddit = "switch2hacks";
    if (!post.depth) {
      post.depth = SUBREDDITS.find((sub) => sub.name === post.subreddit)?.depth || "full";
    }
  }
  all.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const allowed = new Set(SUBREDDITS.map((sub) => sub.name));
  const kept = all.filter((post) => allowed.has(post.subreddit || "switch2hacks"));
  const posts = kept.slice(0, MAX_STORED_POSTS);

  const index = buildIndex(gamesDoc.games || []);
  if (!reuse) await enrichWithComments(posts, index);
  const bySlug = new Map();
  const matchedIds = new Set();

  for (const post of posts) {
    const title = ` ${normalizeTitle(post.title)} `;
    const body = post.depth === "title" ? " " : ` ${normalizeTitle(post.body)} `;
    const isQuestion = /\?\s*$/.test(post.title);

    for (const game of index) {
      let matchedKey = null;
      let at = -1;
      let via = "title";
      for (const key of game.keys) {
        const needle = ` ${key} `;
        const found = title.indexOf(needle);
        if (found >= 0) {
          matchedKey = key;
          at = found;
          break;
        }
      }
      if (!matchedKey) {
        via = "body";
        for (const key of game.keys) {
          const needle = ` ${key} `;
          const found = body.indexOf(needle);
          if (found >= 0) {
            matchedKey = key;
            at = found;
            break;
          }
        }
      }
      if (!matchedKey) continue;

      const bodySnippet = snippetAt(post.body, Math.max(0, at), matchedKey);
      // A host/donor mention is about the loader, not about this game running.
      if (via === "body" && /\b(host|donor)\b/i.test(bodySnippet)) continue;

      matchedIds.add(post.id);

      const entry =
        bySlug.get(game.slug) ||
        {
          slug: game.slug,
          name: game.name,
          mentions: 0,
          works: 0,
          issues: 0,
          asks: 0,
          posts: [],
          pcMentions: 0,
          pcWorks: 0,
          pcIssues: 0,
          pcAsks: 0,
          pcPosts: [],
        };
      entry.mentions += 1;

      const discussion =
        via === "title" && post.depth === "full" ? (post.topReplies || []).map((reply) => reply.body).join(" ").slice(0, 800) : "";
      const snippets = [via === "title" ? post.title : "", bodySnippet, discussion].filter(Boolean);
      const verdict = isQuestion ? "asked" : classify(snippets);

      /* The same post can describe the console lane or the PC lane. Keep a
         separate count for PC/recomp/emulator language so a PC verdict can be
         written without treating every console report as a PC result. */
      const isPc = PC_RE.test(snippets.join(" "));
      if (isPc) entry.pcMentions += 1;

      if (verdict === "works") {
        entry.works += 1;
        if (isPc) entry.pcWorks += 1;
      } else if (verdict === "issues") {
        entry.issues += 1;
        if (isPc) entry.pcIssues += 1;
      } else if (verdict === "mixed") {
        entry.works += 1;
        entry.issues += 1;
        if (isPc) {
          entry.pcWorks += 1;
          entry.pcIssues += 1;
        }
      } else {
        entry.asks += 1;
        if (isPc) entry.pcAsks += 1;
      }

      const quotePattern = verdict === "issues" ? ISSUES_RE : WORKS_RE;
      /* For a PC post, prefer the snippet that actually carries a frame rate.
         The verdict quote can otherwise be a reply that says nothing about it. */
      const fpsSnippet = isPc ? snippets.find((snippet) => /\d+\s*fps/i.test(snippet)) : null;
      const quote = (fpsSnippet || snippets.find((snippet) => quotePattern.test(snippet)) || snippets[0] || "").slice(0, 240);
      const sample = {
        id: post.id,
        title: post.title.slice(0, 140),
        url: post.url,
        createdAt: post.createdAt,
        score: post.score,
        verdict,
        quote,
      };
      if (verdict !== "asked" || entry.posts.length < 2) entry.posts.push(sample);
      if (isPc && (verdict !== "asked" || entry.pcPosts.length < 2)) entry.pcPosts.push(sample);
      bySlug.set(game.slug, entry);
    }
  }

  const gameSignals = [...bySlug.values()]
    .map((entry) => {
      entry.posts.sort((a, b) => b.score - a.score || Date.parse(b.createdAt) - Date.parse(a.createdAt));
      entry.pcPosts.sort((a, b) => b.score - a.score || Date.parse(b.createdAt) - Date.parse(a.createdAt));
      const latest = entry.posts.reduce((newest, post) => (!newest || post.createdAt > newest ? post.createdAt : newest), null);
      const issuesOnly = entry.posts.filter((post) => post.verdict === "issues");
      const pc = {
        signal: signalFor({
          works: entry.pcWorks,
          issues: entry.pcIssues,
          asks: entry.pcAsks,
          mentions: entry.pcMentions,
        }),
        mentions: entry.pcMentions,
        works: entry.pcWorks,
        issues: entry.pcIssues,
        asks: entry.pcAsks,
        samples: entry.pcPosts.slice(0, MAX_SAMPLES),
      };
      return {
        slug: entry.slug,
        name: entry.name,
        signal: signalFor(entry),
        mentions: entry.mentions,
        works: entry.works,
        issues: entry.issues,
        asks: entry.asks,
        lastSeen: latest,
        samples: entry.posts.slice(0, MAX_SAMPLES),
        issueSample: issuesOnly[0] || null,
        pc,
      };
    })
    .sort((a, b) => b.mentions - a.mentions || a.name.localeCompare(b.name));

  /* Tool mentions: things the subreddit talks about that the Scene board may lack. */
  const tracked = new Set((projectsDoc.projects || []).map((project) => normalizeTitle(project.name)));
  const toolCounts = new Map();
  for (const post of posts) {
    const haystack = `${normalizeTitle(post.title)} ${normalizeTitle(post.body)}`;
    for (const hint of TRACKED_TOOL_HINTS) {
      const key = normalizeTitle(hint);
      if (!haystack.includes(` ${key} `) && !haystack.includes(` ${key}s `)) continue;
      const entry = toolCounts.get(hint) || { name: hint, mentions: 0, tracked: tracked.has(key), sample: null };
      entry.mentions += 1;
      if (!entry.sample || post.score > entry.sample.score) {
        entry.sample = { title: post.title.slice(0, 140), url: post.url, createdAt: post.createdAt, score: post.score };
      }
      toolCounts.set(hint, entry);
    }
  }
  const tools = [...toolCounts.values()]
    .filter((entry) => entry.mentions >= 3)
    .sort((a, b) => b.mentions - a.mentions);

  const feed = [...posts]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_FEED)
    .map((post) => ({
      id: post.id,
      title: post.title.slice(0, 160),
      url: post.url,
      createdAt: post.createdAt,
      score: post.score,
      comments: post.comments,
    }));

  const doc = {
    updatedAt: now,
    collectedAt: !reuse && loaded.every(item => item.transport !== "none" && item.transport !== "capture")
      ? now : previous.collectedAt || previous.updatedAt || null,
    subreddit: SUBREDDITS[0].name,
    url: `https://www.reddit.com/r/${SUBREDDITS[0].name}/`,
    subreddits: loaded.map((item) => ({
      name: item.name,
      url: `https://www.reddit.com/r/${item.name}/`,
      depth: item.depth,
      transport: item.transport,
      fresh: item.posts.length,
      posts: posts.filter((post) => post.subreddit === item.name).length,
    })),
    tier: 2,
    windowDays: WINDOW_DAYS,
    transport,
    coverage: {
      from: posts.length ? posts[posts.length - 1].createdAt : null,
      to: posts.length ? posts[0].createdAt : null,
      posts: posts.length,
    },
    summary: {
      posts: posts.length,
      gamesTracked: gameSignals.length,
      gamingWorks: gameSignals.filter((entry) => entry.signal === "works").length,
      gamingIssues: gameSignals.filter((entry) => entry.signal === "issues").length,
    },
    games: gameSignals,
    tools,
    feed,
    posts: posts.map((post) => ({
      ...post,
      body: (post.body || "").slice(0, 1200),
      topReplies: (post.topReplies || []).slice(0, 3),
    })),
  };

  /* Review: strong community signal where the site still says unverified. */
  const gameBySlug = new Map((gamesDoc.games || []).map((game) => [game.slug, game]));
  for (const entry of gameSignals) {
    const game = gameBySlug.get(entry.slug);
    if (!game) continue;
    if (game.switchLane?.state === "unverified" && entry.works >= 2) {
      review.push({
        kind: "game",
        title: `${game.name}: ${entry.works} community report${entry.works === 1 ? "" : "s"} say it runs`,
        detail: `Reddit has ${entry.mentions} mention${entry.mentions === 1 ? "" : "s"} in ${WINDOW_DAYS} days but the Switch lane is still unverified. Promote it with a tier-0 source.`,
        url: `/games/${game.slug}/`,
      });
    }
    if (game.switchLane?.state === "yes" && entry.issues >= 2 && entry.issues >= entry.works) {
      review.push({
        kind: "game",
        title: `${game.name}: community reports contradict the yes verdict`,
        detail: `${entry.issues} issue report${entry.issues === 1 ? "" : "s"} vs ${entry.works} works in the last ${WINDOW_DAYS} days. Latest: “${entry.issueSample?.title || "—"}”.`,
        url: `/games/${game.slug}/`,
      });
    }
  }

  const wrote = await writeJsonIfChanged("community", doc);
  /* Sanitized, committable snapshot: same rolling window without raw usernames. */
  const snapshotDoc = {
    updatedAt: doc.updatedAt,
    collectedAt: doc.collectedAt,
    subreddits: doc.subreddits,
    transport: doc.transport,
    coverage: doc.coverage,
    windowDays: doc.windowDays,
    summary: doc.summary,
    posts: doc.posts.map(({ author, ...post }) => ({ ...post, authorHash: post.authorHash || hashAuthor(author) })),
  };
  await writeJsonIfChanged("community-snapshot", snapshotDoc);
  logStep(
    `community: ${posts.length} posts (${doc.coverage.from?.slice(0, 10) || "—"} → ${doc.coverage.to?.slice(0, 10) || "—"}) via ${transport}; ` +
      `${gameSignals.length} games, ${tools.length} tools${wrote ? "" : " (unchanged)"}`
  );
  return review;
};

export const COMMUNITY_SUBREDDITS = SUBREDDITS.map((sub) => sub.name);
export const communityCaptureFile = captureFile;
