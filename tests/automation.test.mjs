import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkPublished } from "../scripts/check-published.mjs";
import { digest } from "../scripts/refresh-report.mjs";
import { avatarType } from "../scripts/refresh/icons.mjs";
import { selectBuiltGames } from "../scripts/lib/selection.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const json = (value) => new Response(JSON.stringify(value));
const now = new Date().toISOString();
const read = async (path) => JSON.parse(await readFile(path, "utf8"));

test("public status checks distinguish an old snapshot from the wrong release", async () => {
  const latest = async () => json({ revision: "abc", refreshedAt: now });
  await checkPublished("abc", latest);
  await checkPublished(null, latest);
  await assert.rejects(checkPublished("other", latest), /revision/);
  await assert.rejects(
    checkPublished(null, async () => json({ refreshedAt: "2020-01-01" })),
    /hours/,
  );
  await assert.rejects(
    checkPublished(null, async () => json({})),
    /missing/,
  );
});

test("public issue content contains counts, never private fields", () => {
  const rows = digest(
    [
      {
        kind: "source",
        step: "firmware",
        refreshFailed: true,
        title: "private",
        detail: "secret",
        url: "https://example.com",
      },
      { step: "private", kind: "private" },
      { kind: "change" },
    ],
    true,
  );
  assert.match(rows.join(" "), /firmware.*failed check/);
  assert.doesNotMatch(rows.join(" "), /secret|private|example.com/);
  assert.deepEqual(digest([], false), []);
});

test("PNG integrity checks reject corruption, truncation and trailing bytes", () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  assert.equal(avatarType(png), "png");
  assert.equal(avatarType(png.subarray(0, 48)), null);
  assert.equal(avatarType(Buffer.concat([png, Buffer.from("extra")])), null);
  png[46] ^= 1;
  assert.equal(avatarType(png), null);
});

test("a published game retains its URL even years after release", () => {
  const row = {
    slug: "archived-game",
    releasedOn: "2020-04-01",
    published: true,
    switchLane: { state: "unverified" },
    pcLane: { state: "unknown" },
  };
  assert.equal(selectBuiltGames({ games: [row] }, { games: [] }).games.length, 1);
});

async function copySite(t) {
  const dir = await mkdtemp(join(tmpdir(), "switchhack-fixture-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const path of ["scripts", "assets", "data", "favicon.png"])
    await cp(join(root, path), join(dir, path), {
      recursive: true,
      filter: (file) => !/(?:community|gbatemp|discord-messages)\.json$/.test(file),
    });
  const file = (key) => join(dir, "data", key + ".json");
  const save = (key, doc) => writeFile(file(key), JSON.stringify(doc));
  const load = (key) => read(file(key));
  const mod = (name) => import(pathToFileURL(join(dir, "scripts", name + ".mjs")));
  const run = (name) =>
    execFileSync(process.execPath, ["scripts/" + name + ".mjs"], {
      cwd: dir,
      env: { CI: "true", PATH: process.env.PATH },
      stdio: "pipe",
    });
  return { dir, load, save, mod, run };
}

test("each new announcement links to a real game and public output excludes candidate data", async (t) => {
  const { dir, load, save, mod, run } = await copySite(t);
  const { snapshotData } = await mod("lib/refresh-utils");
  const { runChanges } = await mod("refresh/changes");
  await snapshotData();
  await runChanges(); // consume any catalog additions before the two synthetic announcements
  const doc = await load("games");
  const blank = doc.games.find((g) => g.pcLane.state === "unknown" && g.switchLane.state === "unverified");
  const slugs = ["sample-launch-one", "sample-launch-two"];
  for (const slug of slugs)
    doc.games.push({ ...blank, name: slug, slug, published: true, releasedOn: "2025-01-01" });
  await save("games", doc);
  const entries = await runChanges();
  assert.equal(entries.filter((e) => e.title.endsWith(" game page added")).length, slugs.length);
  const pulse = await load("pulse");
  pulse.lead = {
    mentions: 42,
    match: { type: "project", slug: "longshot" },
    sample: { title: "PRIVATE-TEST-CLAIM", date: now.slice(0, 10) },
  };
  pulse.sourceTimes.community = now;
  await save("pulse", pulse);
  for (const k of ["community", "gbatemp", "discoveries", "unexpected"])
    await save(k, { author: "PRIVATE-TEST-CLAIM" });
  run("build");
  run("check-links");
  const out = join(dir, "dist");
  const home = await readFile(join(out, "index.html"), "utf8");
  assert.match(home, /rel="icon" href="\/favicon\.png\?v=[a-f0-9]{8}" type="image\/png"/);
  assert.deepEqual(await readFile(join(out, "favicon.png")), await readFile(join(dir, "favicon.png")));
  const data = await readdir(join(out, "data"));
  for (const k of ["pulse", "community", "gbatemp", "gbatemp-snapshot", "discords", "discoveries", "pc-evidence", "unexpected"])
    assert.ok(!data.includes(k + ".json"));
  assert.ok(data.includes("games.json"));
  for (const slug of slugs) {
    const href = "/games/" + slug + "/";
    assert.ok(entries.some((e) => e.url === href));
    const html = await readFile(join(out, href, "index.html"), "utf8");
    assert.doesNotMatch(html, /http-equiv="refresh"/);
    assert.ok(html.includes(slug));
  }
  for (const name of ["index.html", "feed.xml", "data/changes.json"])
    assert.doesNotMatch(await readFile(join(out, name), "utf8"), /PRIVATE-TEST-CLAIM/);
});

test("indirect repositories retain their report, and failed or replaced sources cannot mutate it", async (t) => {
  const { load, save, mod } = await copySite(t);
  const { runProjects } = await mod("refresh/projects");
  const p = {
    ...(await load("projects")).projects[0],
    host: "community",
    repo: undefined,
    repoStatus: undefined,
    repositoryIdentity: undefined,
    repoUrl: "https://github.com/example/demo",
    latest: { version: "community", publishedOn: "2026-01-01", downloads: 0 },
  };
  await save("projects", { projects: [p] });
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const { CACHE_DIR } = await mod("lib/refresh-utils");
  const check = async (id, fail = false) => {
    await rm(CACHE_DIR, { recursive: true, force: true });
    globalThis.fetch = async (url) => {
      if (url.includes("/releases?")) return json([{ tag_name: "v1", published_at: now, assets: [] }]);
      if (url.includes("/commits?"))
        return fail ? new Response("[]", { status: 403 }) : json([{ commit: { committer: { date: now } } }]);
      return json({ id, full_name: "example/demo", stargazers_count: fail ? 999 : 12 });
    };
    return runProjects();
  };
  await check(11);
  const good = (await load("projects")).projects[0];
  assert.equal(good.upstream.version, "v1");
  assert.equal(good.latest.version, "community");
  assert.equal(good.momentum.stars, 12);
  for (const [id, fail] of [
    [11, true],
    [12, false],
  ]) {
    assert.ok((await check(id, fail)).some((i) => i.refreshFailed));
    assert.deepEqual((await load("projects")).projects[0], good);
  }
});

test("a rolling preview and an older stable release do not create false rollback events", async (t) => {
  const { mod, save, load } = await copySite(t);
  const { runProjects } = await mod("refresh/projects");
  const p = {
    ...(await load("projects")).projects[0],
    repo: "demo/sample",
    host: "github",
    repoStatus: undefined,
    repositoryIdentity: undefined,
    releaseHistory: [],
    releaseEvents: [],
    latest: { version: "daily", publishedOn: now.slice(0, 10), downloads: 10 },
  };
  await save("projects", { projects: [p] });
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (url) => {
    if (url.includes("/releases?"))
      return json([
        { tag_name: "daily", published_at: now, prerelease: true },
        { tag_name: "stable", published_at: "2020-01-01T00:00:00Z" },
      ]);
    if (url.includes("/commits?")) return json([{ commit: { committer: { date: now } } }]);
    return json({ id: 10, full_name: p.repo, stargazers_count: 0 });
  };
  await runProjects();
  const row = (await load("projects")).projects[0];
  assert.equal(row.latest.version, "daily");
  assert.equal(row.latest.prerelease, true);
  assert.deepEqual(row.releaseEvents, []);
});

test("a full offline outage cannot stamp a successful check or publish raw inputs", async (t) => {
  const { dir, save, load, run } = await copySite(t);
  const offline = join(dir, "offline.mjs");
  await writeFile(offline, 'globalThis.fetch = async () => new Response("{}", {status:403})');
  await save("refresh", { refreshedAt: "2026-01-01T00:00:00Z" });
  const before = await load("refresh");
  const result = execFileSync(process.execPath, ["--import", offline, "scripts/refresh/all.mjs"], {
    cwd: dir,
    env: { CI: "true", PATH: process.env.PATH, DISCORD_BOT_TOKEN: "fixture", DISCORD_CHANNELS: "123" },
    encoding: "utf8",
    timeout: 30000,
  });
  assert.match(result, /refresh finished/);
  assert.deepEqual(await load("refresh"), before);
  const health = await load("refresh-health");
  assert.equal(health.degraded, true);
  for (const name of ["community", "gbatemp", "art"]) assert.equal(health.coverage[name], "local-only");
  for (const name of ["projects", "firmware", "games", "physical", "compat", "emulation", "discordMessages", "gbatempRss"])
    assert.equal(health.coverage[name], "degraded");
  const report = await read(join(dir, ".cache/review.json"));
  assert.ok(report.items.some((r) => r.step === "firmware" && r.refreshFailed));
  assert.ok(report.items.some((r) => r.step === "discordMessages" && r.kind === "source" && r.refreshFailed));
  run("build");
  run("validate");
  const api = await read(join(dir, "dist/api/status.json"));
  assert.equal(api.refreshedAt, before.refreshedAt);
  const html = await readFile(join(dir, "dist/index.html"), "utf8");
  assert.equal(html.match(/data-built-at="([^"]+)"/)?.[1], api.builtAt);
  assert.notEqual(api.builtAt, api.refreshedAt);
  assert.equal(api.checkedAt, (await load("answer")).checkedAt);
  assert.equal(api.coverage.degraded, true);
  assert.ok(!JSON.stringify(api.coverage).includes("https://"));
});

test("a fresh runner recovers pending changes in every News category once", async (t) => {
  const { mod, dir, load, save, run } = await copySite(t);
  const { snapshotData } = await mod("lib/refresh-utils");
  const { runChanges } = await mod("refresh/changes");
  await snapshotData();
  await runChanges();
  // A different one-title batch earlier today must not suppress the next one.
  const earlier = await load("physical");
  earlier.titles.push({ ...earlier.titles[0], slug: "earlier-release" });
  await save("physical", earlier);
  const firmware = await load("firmware");
  firmware.releases.push({ ...firmware.releases[0], version: "98.7.6" });
  await save("firmware", firmware);
  const games = await load("games");
  games.games.push({ ...games.games[0], slug: "cold-start", name: "Cold Start", published: true });
  await save("games", games);
  const projects = await load("projects");
  projects.projects[0].stage = "test-stage";
  await save("projects", projects);
  const physical = await load("physical");
  physical.titles.push({ ...physical.titles[0], slug: "cold-start" });
  await save("physical", physical);
  const bans = await load("bans");
  bans.events.push({ ...bans.events[0], id: "sample-event", code: "sample-code" });
  await save("bans", bans);

  // Simulate a second checkout that sees only the updated data directory.
  await rm(join(dir, ".cache"), { recursive: true, force: true });
  await snapshotData();
  const titles = (await runChanges()).map((entry) => entry.title);
  for (const phrase of ["98.7.6", "Cold Start", "test-stage", "physical release", "sample-code"])
    assert.equal(titles.filter((title) => title.includes(phrase)).length, 1, phrase);
  assert.deepEqual(await runChanges(), []);
  run("build");
  const news = await read(join(dir, "dist/data/changes.json"));
  assert.equal(news.comparison, undefined);
  assert.equal(news.projectCursors, undefined);
});

test("an official page reverting to a known version or impossible date preserves firmware", async (t) => {
  const { mod, load } = await copySite(t);
  const { runFirmware } = await mod("refresh/firmware");
  const { CACHE_DIR } = await mod("lib/refresh-utils");
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const before = await load("firmware");
  for (const [version, date] of [
    [before.releases.map((r) => r.version).sort((a, b) => a.localeCompare(b, "en", { numeric: true }))[0], "April 1, 2026"],
    ["97.0.0", "March 1, 2017"],
    ["97.0.0", "February 31, 2026"],
  ]) {
    await rm(CACHE_DIR, { recursive: true, force: true });
    globalThis.fetch = async () => new Response("Ver. " + version + " (Released " + date + ")");
    assert.ok((await runFirmware()).some((item) => item.refreshFailed));
    assert.deepEqual(await load("firmware"), before);
  }
});

test("GBAtemp RSS parser extracts bodies, links and stable ids", async () => {
  const { parseFeed } = await import("../scripts/refresh/gbatemp-rss.mjs");
  const xml = `<rss><channel><item>
    <title><![CDATA[Homebrew release thread]]></title>
    <link>https://gbatemp.net/threads/sample.123456/</link>
    <guid isPermaLink="false">https://gbatemp.net/threads/sample.123456/</guid>
    <pubDate>Tue, 15 Dec 2026 12:00:00 GMT</pubDate>
    <description><![CDATA[<p>See <a href="https://github.com/owner/project">repo</a></p>]]></description>
    <content:encoded><![CDATA[<p>Switch 2 build at https://github.com/owner/project</p>]]></content:encoded>
  </item></channel></rss>`;
  const rows = parseFeed(xml);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "123456");
  assert.match(rows[0].body, /Switch 2 build/);
  assert.ok(rows[0].links.includes("https://github.com/owner/project"));
  assert.equal(rows[0].source, "rss");
});

test("Reddit author hashes are stable, distinguish people and hide raw names", async () => {
  const { hashAuthor } = await import("../scripts/refresh/reddit.mjs");
  const a = hashAuthor("OneUser");
  assert.equal(a, hashAuthor("oneuser"));
  assert.notEqual(a, hashAuthor("TwoUser"));
  assert.equal(a.includes("oneuser"), false);
  assert.equal(hashAuthor("[deleted]"), null);
});

test("external freshness monitor alerts on stale or wrong-revision status", async () => {
  const { checkStatus } = await import("../scripts/external-monitor.mjs");
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => json({ refreshedAt: new Date().toISOString(), revision: "abc" });
    const ok = await checkStatus({ statusUrl: "https://example.test/status.json", maxAgeHours: 3 });
    assert.equal(ok.alert, false);
    const mismatch = await checkStatus({ statusUrl: "https://example.test/status.json", expectedRevision: "other" });
    assert.equal(mismatch.alert, true);
    globalThis.fetch = async () => json({ refreshedAt: "2020-01-01T00:00:00Z", revision: "abc" });
    const stale = await checkStatus({ statusUrl: "https://example.test/status.json", maxAgeHours: 3 });
    assert.equal(stale.alert, true);
  } finally {
    globalThis.fetch = original;
  }
});

test("Discord room icon paths change with the stored icon hash", async () => {
  const { autoRoomLogo } = await import("../scripts/refresh/room-icons.mjs");
  const a = autoRoomLogo("Nintendo Homebrew", "aaaa1111");
  const b = autoRoomLogo("Nintendo Homebrew", "bbbb2222");
  assert.notEqual(a, b);
  assert.match(a, /^\/assets\/rooms\/auto-nintendo-homebrew-/);
});

test("Discord message collector accepts a user token without a bot", async (t) => {
  const { dir, load } = await copySite(t);
  const { runDiscordMessages } = await import(pathToFileURL(join(dir, "scripts/refresh/discord-messages.mjs")));
  const original = globalThis.fetch;
  const oldBot = process.env.DISCORD_BOT_TOKEN;
  const oldUser = process.env.DISCORD_USER_TOKEN;
  const oldChannels = process.env.DISCORD_CHANNELS;
  const oldGuilds = process.env.DISCORD_GUILDS;
  let seenAuth = null;
  t.after(() => {
    globalThis.fetch = original;
    if (oldBot === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = oldBot;
    if (oldUser === undefined) delete process.env.DISCORD_USER_TOKEN;
    else process.env.DISCORD_USER_TOKEN = oldUser;
    if (oldChannels === undefined) delete process.env.DISCORD_CHANNELS;
    else process.env.DISCORD_CHANNELS = oldChannels;
    if (oldGuilds === undefined) delete process.env.DISCORD_GUILDS;
    else process.env.DISCORD_GUILDS = oldGuilds;
  });
  delete process.env.DISCORD_BOT_TOKEN;
  process.env.DISCORD_USER_TOKEN = "user-token-test";
  process.env.DISCORD_CHANNELS = "123456";
  process.env.DISCORD_GUILDS = "";
  globalThis.fetch = async (url, options = {}) => {
    seenAuth = options.headers?.authorization || null;
    if (!String(url).includes("/channels/123456/messages")) return json([]);
    return json([
      {
        id: "9001",
        content: "Switch 2 test announcement",
        timestamp: new Date().toISOString(),
        author: { id: "user-1", bot: false },
      },
    ]);
  };
  await runDiscordMessages();
  assert.equal(seenAuth, "user-token-test");
  const doc = await load("discord-messages");
  assert.equal(doc.authMode, "user");
  assert.equal(doc.messages.length, 1);
  assert.equal(doc.messages[0].content, "Switch 2 test announcement");
  assert.match(doc.messages[0].authorHash, /^[a-f0-9]{16}$/);
});

test("GBAtemp remembers only thread identifiers across cold RSS runs", async (t) => {
  const { dir, mod, load, save } = await copySite(t);
  const { runGbatempRss } = await mod("refresh/gbatemp-rss");
  const { HTTP_CACHE_DIR } = await mod("lib/refresh-utils");
  await save("gbatemp-snapshot", { ids: ["100"] });
  let ids = ["100", "101"];
  t.mock.method(globalThis, "fetch", async () => new Response("<rss><channel>" + ids.map((id) =>
    "<item><title>Homebrew " + id + "</title><description>Private body</description>" +
    "<link>https://gbatemp.net/threads/demo." + id + "/</link></item>"
  ).join("") + "</channel></rss>"));
  const first = await runGbatempRss();
  assert.deepEqual(first.map((item) => item.title), ["GBAtemp: Homebrew 101"]);
  assert.deepEqual(await load("gbatemp-snapshot"), { ids: ["100", "101"] });
  for (ids of [["102"], ["100", "101", "102"]]) {
    await rm(join(dir, "data", "gbatemp.json"));
    await rm(HTTP_CACHE_DIR, { recursive: true });
    const alerts = await runGbatempRss();
    assert.deepEqual(alerts.map((item) => item.title), ids.length === 1 ? ["GBAtemp: Homebrew 102"] : []);
  }
});

test("a stale HTTP 200 fallback cannot refresh either GBAtemp index", async (t) => {
  const { mod, load, save } = await copySite(t);
  const { runGbatempRss, FEED_URL } = await mod("refresh/gbatemp-rss");
  const { HTTP_CACHE_DIR, writeJson } = await mod("lib/refresh-utils");
  const prior = { updatedAt: "2025-01-01T00:00:00Z", threads: [{ id: "123" }] };
  const snapshot = { ids: ["123"] };
  await save("gbatemp", prior);
  await save("gbatemp-snapshot", snapshot);
  await writeJson("gbatemp-rss", {
    savedAt: prior.updatedAt, url: FEED_URL, status: 200,
    body: "<rss><item><title>Homebrew</title><link>https://gbatemp.net/threads/demo.777/</link></item></rss>",
  }, HTTP_CACHE_DIR);
  t.mock.method(globalThis, "fetch", async () => { throw Error("offline"); });
  const review = await runGbatempRss();
  assert.ok(review.some((r) => r.kind === "source" && r.refreshFailed && /stale/i.test(r.detail)));
  assert.deepEqual(await load("gbatemp"), prior);
  assert.deepEqual(await load("gbatemp-snapshot"), snapshot);
});

test("Discord no-ops without setup and reports discovery and partial channel failures", async (t) => {
  const { dir, save, load } = await copySite(t);
  const mock = join(dir, "mock.mjs");
  await writeFile(mock, `
    globalThis.fetch = async (url) => {
      if (url.includes("/channels/111/")) return Response.json([{id:"1001", content:"test"}]);
      if (url.includes("/guilds/222/")) return Response.json([]);
      return new Response("unavailable", {status:403});
    };
  `);
  async function collect(config, authenticated = true) {
    await save("discord-channels", config);
    const result = spawnSync(process.execPath, ["--import", mock, "scripts/refresh/all.mjs", "--only=discordMessages"], {
      cwd: dir, encoding: "utf8",
      env: { CI: "true", PATH: process.env.PATH, DISCORD_BOT_TOKEN: authenticated ? "fixture" : "" },
    });
    const { items } = await read(join(dir, ".cache/review.json"));
    const failures = items.filter((r) => r.step === "discordMessages" && r.refreshFailed && r.kind === "source");
    assert.equal(result.status, failures.length ? 1 : 0, result.stderr);
    return failures.length;
  }
  assert.equal(await collect({ channels: ["333"] }, false), 0);
  assert.equal(await collect({}), 0);
  assert.equal(await collect({ guilds: ["222"] }), 1);
  assert.equal(await collect({ guilds: ["333"] }), 1);
  assert.equal(await collect({ channels: ["111", "333"] }), 1);
  assert.deepEqual((await load("discord-messages")).messages.map((m) => m.id), ["1001"]);
});

test("external monitor posts one webhook and exits unsuccessfully on HTTP, timeout and network failures", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "monitor-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const mock = join(dir, "mock.mjs");
  await writeFile(mock, `
    globalThis.fetch = async (url, options) => {
      if (url === "https://example.test/webhook" && options.method === "POST") {
        console.log(JSON.parse(options.body).content);
        return new Response(null, {status:204});
      }
      if (process.env.FAILURE === "HTTP 503") return new Response("", {status:503});
      throw new Error(process.env.FAILURE);
    };
  `);
  for (const failure of ["HTTP 503", "network unavailable", "timeout"]) {
    const result = spawnSync(process.execPath, ["--import", mock, "scripts/external-monitor.mjs"], {
      cwd: root, encoding: "utf8",
      env: { FAILURE: failure, STATUS_WEBHOOK_URL: "https://example.test/webhook", STATUS_URL: "https://example.test/status" },
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout.trim().split("\n").length, 1);
    assert.match(result.stdout, /SwitchHack status alert/);
    assert.ok(result.stdout.includes(failure));
  }
});

test("local scheduler only publishes whitelisted paths after an explicit, clean sync", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "scheduler-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp(join(root, "scripts/local-refresh.sh"), join(dir, "scripts/local-refresh.sh"));
  const plist = await readFile(join(root, "ops/com.switchhack.local-refresh.plist"), "utf8");
  assert.match(plist, /<key>PUSH<\/key>\s*<string>0<\/string>/);
  // Stub both processes. Nothing here contacts a remote or modifies a Git index.
  await writeFile(join(dir, "node"), '#!/bin/sh\necho refresh >> calls\n', { mode: 0o755 });
  await writeFile(join(dir, "git"), `#!/bin/sh
echo "$*" >> calls
case "$1" in
  branch) echo main ;;
  status)
    case "$*" in
      *--untracked-files*) if [ "$SCENARIO" = dirty ]; then echo " M data/local.json"; fi ;;
      *) echo " M data/games.json" ;;
    esac ;;
  pull) if [ "$SCENARIO" = failed ]; then exit 17; fi ;;
  rev-parse)
    if [ "$SCENARIO" = ahead ] && [ "$2" = HEAD ]; then echo local; else echo remote; fi ;;
  diff|add|commit|push) exit 0 ;;
  *) exit 33 ;;
esac
`, { mode: 0o755 });
  const run = async (scenario) => {
    await writeFile(join(dir, "calls"), "");
    const env = { PATH: dir + ":/bin:/usr/bin", TMPDIR: dir, SCENARIO: scenario };
    if (scenario !== "default") env.PUSH = "1";
    const { status } = spawnSync("/bin/sh", ["scripts/local-refresh.sh"], { cwd: dir, env });
    return { status, calls: await readFile(join(dir, "calls"), "utf8") };
  };
  assert.deepEqual(await run("default"), { status: 0, calls: "refresh\n" });
  for (const scenario of ["dirty", "failed", "ahead"]) {
    const result = await run(scenario);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.calls, /^(refresh|add|commit|push)/m);
  }
  const ok = await run("clean");
  assert.equal(ok.status, 0);
  assert.match(ok.calls, /pull --ff-only origin main[\s\S]+refresh\n/);
  assert.match(ok.calls, /^add -- data assets\/projects assets\/rooms$/m);
  assert.match(ok.calls, /^commit --only .* -- data assets\/projects assets\/rooms$/m);
  assert.match(ok.calls, /^push origin HEAD:main$/m);
});

test("only complete sanitized collections are reused with their original clock", async t => {
  const { dir, mod, save, load } = await copySite(t);
  const { freshFeed, COMMUNITY_SUBREDDITS } = await mod("refresh/reddit");
  const { encodeFeed } = await mod("community-feed");
  const clock = Date.now();
  const collectedAt = new Date(clock - 8 * 60000).toISOString();
  const feed = {
    collectedAt,
    subreddits: COMMUNITY_SUBREDDITS.map(name => ({ name, fresh: 1, transport: "browser-dom" })),
    posts: COMMUNITY_SUBREDDITS.map((subreddit, i) => ({
      subreddit, id: "post" + i, title: "example", createdAt: collectedAt, body: "u/example",
    })),
  };
  assert.ok(freshFeed(feed, {}, clock));
  assert.ok(!freshFeed(feed, { collectedAt: new Date(clock).toISOString() }, clock));
  assert.ok(!freshFeed(feed, {}, clock - 9 * 60000));
  assert.ok(!freshFeed(feed, {}, clock + 18 * 60000));
  assert.ok(!freshFeed({ ...feed, subreddits: feed.subreddits.slice(1) }, {}, clock));
  assert.throws(() => encodeFeed(feed, new Date(clock).toISOString(), clock), /complete/);
  assert.throws(() => encodeFeed({ ...feed, replies: [{ author: "private" }] }, collectedAt), /Private/);
  assert.deepEqual(JSON.parse(Buffer.from(encodeFeed(feed, collectedAt), "base64")), feed);
  await save("feed", feed);
  const result = spawnSync(process.execPath, ["--input-type=module", "-e",
    'globalThis.fetch = () => process.exit(42); await (await import("./scripts/refresh/reddit.mjs")).runReddit()'], {
    cwd: dir, encoding: "utf8", timeout: 8000,
    env: { CI: "true", PATH: process.env.PATH, COMMUNITY_FEED_FILE: join(dir, "data/feed.json") },
  });
  assert.equal(result.status, 0, result.stderr);
  const doc = await load("community-snapshot");
  assert.equal(doc.collectedAt, collectedAt);
  assert.equal(doc.posts.length, 3);
  assert.equal(doc.posts[0].body, "u/example");
  assert.equal((await load("community")).collectedAt, collectedAt);
});
