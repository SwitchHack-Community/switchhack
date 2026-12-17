import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readWindow } from "../scripts/lib/reddit-window.mjs";

const sub = "switch2hacks";
const hour = 3600000;
const noon = +new Date(2026, 11, 16, 12);
const stamp = time => new Date(time).toISOString();
const post = (id, age = 1, pinned = false) => ({
  subreddit: sub, id: String(id), createdAt: stamp(noon - age * hour), pinned,
});
function windowFor(saved, pages, { now = noon, state, ...options } = {}) {
  return readWindow({
    sub, now, previous: { posts: saved, collectedAt: stamp(now - hour / 2), subreddits: [{ name: sub, checkedAt: stamp(now - hour / 2), lastReconciledAt: stamp(now - 23 * hour), ...state }] },
    readPage(cursor) {
      const n = cursor ?? 0;
      assert.ok(pages[n], "unexpected page");
      return { posts: pages[n], next: n + 1 };
    },
    ...options,
  });
}

test("quiet for four days: one check, zero new, no engagement paging", async () => {
  const quiet = post(1, 96);
  const result = await windowFor([quiet], [[quiet]], { state: { lastOlderAt: stamp(noon - 10 * hour) } });
  assert.equal(result.checks.mode, "latest");
  assert.equal(result.checks.fresh, 1);
  assert.equal(result.checks.newPosts, 0);
  assert.equal(result.checks.pages, 1);
});

test("pinned overlap cannot hide a burst, duplicates and late approvals on the boundary page", async () => {
  const pinned = post(0, 800, true), known = post(1, 5);
  const burst = Array.from({length: 300}, (_, i) => post(i + 2));
  const pages = [[pinned, ...burst.slice(0, 3)]];
  for (let i = 3; i < burst.length; i += 25) pages.push(burst.slice(i, i + 25));
  pages.push([burst.at(-1), known, post("late", 6)]);
  const result = await windowFor([pinned, known], pages);
  assert.equal(result.checks.pages, pages.length);
  assert.equal(result.checks.newPosts, 301);
  assert.equal(result.posts.length, 302);
});

test("active engagement checks expand to two days and one week, then reset", async () => {
  const known = post(1);
  const pages = [[known], [post(2, 49)], [post(3, 169)]];
  for (const [hours, mode, count] of [[2, "recent", 2], [6, "week", 3]]) {
    const last = stamp(noon - hours * hour);
    const { checks } = await windowFor([known], pages, { state: { lastRecentAt: last, lastOlderAt: last } });
    assert.equal(checks.mode, mode);
    assert.equal(checks.pages, count);
    const next = await windowFor([known], [[known]], { now: noon + hour / 2, state: checks });
    assert.equal(next.checks.mode, "latest");
  }
});

test("night reconciliation once per local day, cold start backfills, retention stays at 30 days", async () => {
  const known = post(1, 120);
  const pages = [[known], [post(2, 220)], [post(3, 760)]];
  const night = noon - 9 * hour;
  const result = await windowFor([known], pages, { now: night });
  assert.equal(result.checks.mode, "deep");
  assert.deepEqual(result.posts.map(p => p.id), ["1", "2"]);
  const next = await windowFor([known], [[known]], { now: night + hour / 2, state: result.checks });
  assert.equal(next.checks.mode, "latest");
  assert.equal((await windowFor([], pages)).checks.pages, 3);
});

test("blocked, broken or looping continuations cannot report a complete check", async () => {
  await assert.rejects(windowFor([], [[]]), /empty/);
  await assert.rejects(windowFor([post(1), post(2)], [], {
    readPage: () => ({ posts: [post(3)] }),
  }), /continuation/);
  await assert.rejects(windowFor([], [[post(1)], [post(1)]]), /stalled/);
  await assert.rejects(windowFor([], [[post(1)]], { maxPages: 1 }), /incomplete/);
  await assert.rejects(windowFor([], [[{...post(1), subreddit: "wrong"}]]), /Invalid/);
  await assert.rejects(windowFor([], [], { readPage: c => ({ posts: [post(c || "a")], next: "b" }) }), /incomplete/);
  await assert.rejects(windowFor([], [], { readPage: () => { throw Error("HTTP 403"); } }), /403/);
});

test("the scheduled Reddit code has no fallback to desktop or scroll interaction", async () => {
  for (const name of ["refresh/reddit", "lib/reddit-browser"]) {
    const code = await readFile(new URL("../scripts/" + name + ".mjs", import.meta.url), "utf8");
    assert.doesNotMatch(code, /\b(?:withTab|openTab|ensureBrowser|fetchAllInPage|fetchJsonInPage|scrollTo|scrollBy)\b|Input\.dispatch|Page\.bringToFront|Target\.activateTarget/);
    if (name.includes("browser")) {
      assert.match(code, /hidden: true, background: true/);
      assert.match(code, /--no-startup-window/);
      assert.match(code, /document\.hidden/);
    }
  }
});

test("first migration and missed nights reconcile even when the latest post is known", async () => {
  const known = post(1, 30);
  for (const lastReconciledAt of [undefined, stamp(noon - 31 * hour)]) {
    const { checks } = await windowFor([known], [[known], [post(2, 40), post(3, 800)]], {
      state: { lastReconciledAt },
    });
    assert.equal(checks.mode, "deep");
    assert.equal(checks.newPosts, 1);
  }
});

test("a failed sub preserves the successful collection clock and archived details", async t => {
  const { mkdtemp, mkdir, copyFile, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { pathToFileURL } = await import("node:url");
  const root = await mkdtemp(join(tmpdir(), "reddit-collection-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  for (const dir of ["scripts/lib", "scripts/refresh", "data"]) await mkdir(join(root, dir), { recursive: true });
  for (const file of ["refresh/reddit", "lib/refresh-utils", "lib/reddit-window", "lib/aliases", "lib/browser"])
    await copyFile(new URL("../scripts/" + file + ".mjs", import.meta.url), join(root, "scripts", file + ".mjs"));
  const env = { ...process.env };
  t.after(() => { process.env = env; });
  process.env.REDDIT_BACKGROUND = "1";
  for (const key of ["COMMUNITY_FEED_FILE", "REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"]) delete process.env[key];
  await writeFile(join(root, "scripts/lib/reddit-browser.mjs"), `
    export let closed = 0;
    export const startRedditBrowser = async () => ({
      tab: async (url, run) => run(),
      close: () => { closed++; },
    });
    export async function readListing(send, sub) {
      if (sub === "SwitchHacks") throw Error("blocked");
      return { posts: [{id: sub, ts: new Date().toISOString(), title: "sample", score: 13,
        sourceLinks: ["https://gbatemp.net/threads/project.123/?token=secret", "https://example.org/path"]}] };
    }
  `);
  const load = name => import(pathToFileURL(join(root, "scripts", name + ".mjs")));
  const { runReddit, COMMUNITY_SUBREDDITS, freshFeed } = await load("refresh/reddit");
  const collectedAt = stamp(Date.now() - hour);
  const posts = COMMUNITY_SUBREDDITS.map(subreddit => ({
    subreddit, title: "sample", id: subreddit, createdAt: collectedAt, body: "saved text",
    authorHash: "saved", comments: 7, topReplies: [{body:"saved reply"}],
    externalUrl: "https://github.com/example/link",
  }));
  for (const [name, data] of Object.entries({games:{}, projects:{}, community:{posts, collectedAt}}))
    await writeFile(join(root, "data", name + ".json"), JSON.stringify(data));
  const review = await runReddit();
  const doc = JSON.parse(await readFile(join(root, "data/community-snapshot.json")));
  assert.equal((await load("lib/reddit-browser")).closed, 1);
  assert.equal(review.filter(item => item.refreshFailed).length, 1);
  assert.equal(doc.collectedAt, collectedAt);
  assert.equal(freshFeed(doc, {}), false);
  assert.equal(doc.posts.length, 3);
  for (const row of doc.posts) {
    if (row.subreddit !== "SwitchHacks") assert.deepEqual(row.sourceLinks, ["https://gbatemp.net/threads/project.123"]);
    assert.equal(row.authorHash, "saved");
    assert.equal(row.body, "saved text");
    assert.equal(row.comments, 7);
    assert.equal(row.externalUrl, "https://github.com/example/link");
    assert.equal(row.topReplies[0].body, "saved reply");
  }
});
