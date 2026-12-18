// Offline audit. Everything that can write runs against a disposable copy of the site.
// Run with --json for a machine-readable report, or --strict to fail on any unmet goal.
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../", import.meta.url));
if (process.argv.includes("--help")) {
  console.log("node tools/pressure-test.mjs [--json] [--strict] [--compare=previous.json] [--holdback-trial]");
  process.exit(0);
}
const temp = await mkdtemp(join(tmpdir(), "switchhack-audit-"));
const rows = [];
const check = (id, goal, pass, observed) => rows.push({ id, goal, pass: Boolean(pass), observed });
const iso = (days = 0) => new Date(Date.now() + days * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z");
const today = iso().slice(0, 10);
const read = (path) => readFile(join(temp, path), "utf8");
const load = async (name) => JSON.parse(await read("data/" + name + ".json"));
const save = (name, value) => writeFile(join(temp, "data", name + ".json"), JSON.stringify(value));
const source = (name) => import(pathToFileURL(join(temp, "scripts", name + ".mjs")));
const child = (...args) =>
  execFileSync(process.execPath, args, {
    cwd: temp,
    encoding: "utf8",
    env: { CI: "true", PATH: process.env.PATH },
    stdio: "pipe",
    timeout: 30000,
  });
const build = async () => {
  child("scripts/build.mjs");
  return read("dist/index.html");
};
const cleanCache = () => rm(join(temp, ".cache/http"), { recursive: true, force: true });
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const requests = [];
let reply;
const deny = (url) => {
  throw Error("Unexpected fixture request: " + url);
};
const log = console.log;
const originalFetch = globalThis.fetch;
const release = (tag = "v2", extra = {}) => ({
  tag_name: tag,
  published_at: iso(),
  assets: [{ download_count: 6 }, { download_count: 4 }],
  ...extra,
});
const post = (title, body = "", n = 1) => ({
  id: "test" + n,
  url: "https://www.reddit.com/r/example/comments/test" + n + "/",
  subreddit: "example",
  createdAt: iso(),
  title,
  body,
  score: 5000,
  comments: 30,
});

async function projects() {
  const { runProjects } = await source("refresh/projects");
  const { runChanges } = await source("refresh/changes");
  const { snapshotData } = await source("lib/refresh-utils");
  const { runIcons } = await source("refresh/icons");
  const { blocks } = await source("pages/scene");
  const original = await load("projects");
  const first = original.projects.find((p) => p.host === "github" && p.repo && !p.repoStatus);
  const base = {
    ...first,
    // A synthetic repository must not inherit production identity or history.
    repositoryIdentity: undefined, releaseHistory: [], releaseEvents: [], upstream: undefined,
    slug: "sample",
    name: "Sample",
    repo: "studio/sample",
    repoUrl: "https://github.com/studio/sample",
    latest: { version: "v1", publishedOn: iso(-10).slice(0, 10), downloads: 125 },
    momentum: { stars: 10, lastCommit: iso(-10) },
  };
  const simulate = async ({
    item = base,
    meta = {},
    releases = [release()],
    status = 200,
    date = iso(),
    commitStatus = 200,
  } = {}) => {
    await cleanCache();
    await save("projects", { projects: [item] });
    await snapshotData();
    requests.length = 0;
    reply = (url) => {
      if (url.includes("/releases?")) return json(releases);
      if (url.includes("/commits?")) return json([{ commit: { committer: { date } } }], commitStatus);
      return json({ id: 101, full_name: base.repo, stargazers_count: 22, pushed_at: date, ...meta }, status);
    };
    const review = await runProjects();
    const p = (await load("projects")).projects[0];
    return { p, review, trace: requests.slice() };
  };
  const good = await simulate();
  const changes = await runChanges();
  check(
    "R01",
    "Capture a release, two assets, stars and a commit",
    good.p.latest.version === "v2" &&
      good.p.latest.downloads === 10 &&
      good.p.momentum.stars === 22 &&
      good.p.momentum.lastCommit.startsWith(today),
    [good.p.latest, good.p.momentum],
  );
  check(
    "R02",
    "Log a release once when replayed",
    changes.some((x) => x.title === "Sample v2") && !(await runChanges()).length,
    changes.map((x) => x.title),
  );
  const code = await simulate({ releases: [] });
  check(
    "R03",
    "Show new code without inventing a release",
    code.p.latest.version === "v1" && code.p.momentum.lastCommit.startsWith(today),
    code.p.momentum.lastCommit,
  );
  const same = await simulate({ releases: [release("v1")] });
  const repeated = await runChanges();
  check("R04", "Record a republished tag with a different publication date in the change log", repeated.length, {
    newDate: same.p.latest.publishedOn,
    entries: repeated.length,
  });
  const preview = await simulate({ releases: [release("v3-beta", { prerelease: true }), release()] });
  check(
    "R05",
    "Distinguish a beta from a stable release",
    preview.p.latest.version === "v2" || preview.p.latest.prerelease,
    preview.p.latest.version,
  );
  const removed = await simulate({ releases: [], date: base.momentum.lastCommit });
  check(
    "R06",
    "Flag a previously listed release disappearing",
    removed.review.length || removed.p.latest.withdrawn,
    removed.p.latest.version,
  );
  const archive = await simulate({ meta: { archived: true }, releases: [] });
  check("R07", "Surface an explicit archive", archive.p.archived || archive.review.length, archive.review);
  const inactive = await simulate({
    date: iso(-190),
    item: { ...base, latest: { ...base.latest, publishedOn: iso(-195).slice(0, 10) } },
    releases: [],
  });
  check(
    "R08",
    "Flag long inactivity for monitoring without declaring death",
    inactive.p.inactive || inactive.review.length,
    inactive.p.momentum.lastCommit,
  );
  for (const [id, status] of [
    ["R09", 404],
    ["R10", 403],
    ["R11", 429],
  ]) {
    const missed = await simulate({ status });
    check(
      id,
      "Keep the last good version and signal HTTP " + status,
      missed.p.latest.version === "v1" &&
        missed.p.momentum.stars === 10 &&
        missed.review.some((x) => x.refreshFailed),
      missed.review[0]?.title,
    );
  }
  const returned = await simulate({ item: (await simulate({ status: 404 })).p });
  check(
    "R12",
    "Resume after a transient 404 at the original URL",
    returned.p.latest.version === "v2",
    returned.p.latest.version,
  );
  const renamed = await simulate({ item: good.p, meta: { full_name: "newstudio/sample" } });
  check(
    "R13",
    "Identify a transfer to a new path with the same repository ID",
    renamed.p.repo === "newstudio/sample" ||
      renamed.review.some((r) => JSON.stringify(r).includes("newstudio/sample")),
    renamed.review[0]?.detail,
  );
  const recycled = await simulate({ item: good.p, meta: { id: 999 }, releases: [release("unrelated")] });
  check(
    "R14",
    "Reject a replacement repository at the same URL with a different ID",
    recycled.p.latest.version !== "unrelated",
    recycled.p.latest.version,
  );
  const moved = await simulate({ item: { ...base, repoStatus: "moved" } });
  check(
    "R15",
    "Recheck a manually moved project for recovery",
    moved.trace.length || moved.review.length,
    moved.trace.length + " requests",
  );
  const watch = await simulate({ item: { ...base, repo: undefined, host: "community", watching: true } });
  check(
    "R16",
    "Monitor releases for a community project with a linked repository",
    watch.trace.some((x) => x.includes("/releases")),
    watch.trace,
  );
  const partial = await simulate({ commitStatus: 403 });
  check(
    "R17",
    "Do not stamp a complete check after one endpoint fails",
    partial.review.some((x) => x.refreshFailed) && partial.p.checkedAt === base.checkedAt,
    { version: partial.p.latest.version, stars: partial.p.momentum.stars },
  );
  const viral = await simulate({ meta: { stargazers_count: 500000 } });
  check(
    "R18",
    "Stars alone cannot advance readiness",
    blocks(viral.p) === blocks(base) && viral.p.stage === base.stage,
    viral.p.stage,
  );
  await save("projects", { projects: [base] });
  const img = join(temp, "assets/projects/sample.png");
  const validIcon = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  reply = () => new Response(validIcon);
  await runIcons();
  assert.deepEqual(await readFile(img), validIcon, "Avatar setup failed");
  requests.length = 0;
  await runIcons();
  check(
    "R19",
    "Revisit a previously downloaded GitHub avatar",
    requests.length > 0,
    requests.length + " fetches on second run",
  );
  await rm(img, { force: true });
  reply = () => new Response(Buffer.from("89504e470d0a1a0a02", "hex"));
  await runIcons();
  check(
    "R20",
    "Reject an incomplete PNG with a valid signature",
    !(await readFile(img).catch(() => null)),
    "9-byte test file " +
      (await readFile(img).then(
        () => "saved",
        () => "rejected",
      )),
  );
  await save("projects", original);
}

async function community() {
  const { runDiscoveries } = await source("refresh/discoveries");
  const { runPulse } = await source("refresh/pulse");
  const { runDiscords } = await source("refresh/discords");
  const projects = await load("projects");
  const pulse = await load("pulse");
  const intro = "Switch 2 SampleBox";
  const link = "https://github.com/outsider/SampleBox";
  const discover = async ({
    posts = [],
    threads = [],
    description = intro,
    extra = {},
    builds = [release()],
  } = {}) => {
    await save("projects", projects);
    await save("discoveries", { items: [] });
    await save("community", { updatedAt: iso(), posts });
    await save("gbatemp", { updatedAt: iso(), threads });
    reply = (url) =>
      url.includes("/releases?")
        ? json(builds)
        : json({ description, stargazers_count: 50, pushed_at: iso(), ...extra });
    const review = await runDiscoveries();
    const items = (await load("discoveries")).items;
    const added = (await load("projects")).projects.slice(projects.projects.length);
    return { found: items.length, added: added.length, alerts: review.map((r) => r.kind) };
  };
  const early = await discover({ posts: [post(intro, link)], builds: [] });
  check(
    "D01",
    "Capture an announced project without claiming a working build",
    early.found && !early.added,
    early,
  );
  check(
    "D02",
    "Keep the discovery in the channel used by the review workflow",
    early.alerts.some((k) => k !== "source"),
    early.alerts,
  );
  const viaReply = await discover({ posts: [{ ...post(intro), topReplies: [{ body: link }] }], builds: [] });
  check("D03", "Discover a repository from a top reply", viaReply.found, viaReply);
  const fromThread = await discover({
    threads: [{ title: intro, body: link, startedAt: iso(), url: "https://gbatemp.net/threads/sample.123/" }],
  });
  check("D04", "Find a project URL present only in the GBAtemp body", fromThread.found, fromThread);
  const forkName = projects.projects.find((p) => p.repo).repo.split("/")[1];
  const mirror = await discover({ posts: [post(intro, "https://github.com/replacement/" + forkName)] });
  check("D05", "Route a same-name new account to identity review", mirror.found && !mirror.added, mirror);
  const fork = await discover({ posts: [post(intro, link)], extra: { fork: true } });
  check("D06", "Hold an unconfirmed fork out of public listings", !fork.added, fork);
  const suspicious = await discover({
    posts: [post(intro, link)],
    description: "Switch 2 sample. Payment required to unlock, guaranteed results.",
  });
  const home = await build();
  const published = (await read("dist/projects/index.html")).includes("/projects/samplebox/");
  // The scheduled runner does not have the two private collector files.
  await rm(join(temp, "data/community.json"));
  await rm(join(temp, "data/gbatemp.json"));
  child("scripts/validate.mjs");
  child("scripts/check-links.mjs");
  check("D07", "Hold an untrusted repo with a public tag and sales pitch out of the build", !published, {
    ...suspicious,
    published,
    validated: true,
  });
  check(
    "D08",
    "Keep raw local research files out of public output",
    !(await read("dist/data/community.json").catch(() => null)) &&
      !(await read("dist/data/gbatemp.json").catch(() => null)) &&
      home.includes("SwitchHack"),
    "Checked generated files",
  );
  await save("projects", projects);
  const project = projects.projects.find((p) => p.slug === "longshot") || projects.projects[0];
  const viral = async (title) => {
    await save("community", { updatedAt: iso(), posts: [post(title)] });
    await runPulse();
    return (await build()).includes(title);
  };
  // Fabricated headlines to exercise public rendering. No post leaves the sandbox.
  for (const [id, claim] of [
    ["D09", "is dead"],
    ["D10", "now works perfectly"],
    ["D11", "modchip confirmed"],
  ]) {
    const title = project.name + " " + claim;
    const shown = await viral(title);
    check(id, "Keep one viral assertion off the homepage pending evidence: " + claim, !shown, { title, shown });
  }
  const old = iso(-70);
  await save("pulse", {
    ...pulse,
    sourceTimes: { ...pulse.sourceTimes, community: old },
    lead: { ...pulse.lead, sample: { ...pulse.lead.sample, date: old.slice(0, 10) } },
    hot: [],
    topics: [],
  });
  await rm(join(temp, "data/community.json"));
  const alerts = await runPulse();
  const after = await load("pulse");
  check(
    "D12",
    "Expire a 70-day-old community lead in a clean CI checkout",
    !after.lead?.sample || after.lead.sample.date !== old.slice(0, 10),
    after.lead?.sample?.date,
  );
  check(
    "D13",
    "Detect a stale community window even when the private input is absent",
    alerts.some((a) => /stale|days old|missing/i.test(a.title)),
    alerts.map((a) => a.title),
  );
  const rooms = await load("discords");
  const room = rooms.servers[0];
  const fakeInvites = async (extra, status = 200) => {
    await save("discords", rooms);
    reply = (url) => {
      if (status !== 200) return json({ message: "Unknown Invite" }, status);
      const server = rooms.servers.find((r) => url.includes("/" + r.code + "?")) || room;
      return json(
        {
          guild: { id: server.guildId, name: server.name, icon: server.icon, ...extra },
          approximate_member_count: server.members,
          approximate_presence_count: server.online,
        },
        status,
      );
    };
    const review = await runDiscords();
    return { review, server: (await load("discords")).servers.find((s) => s.name === room.name) };
  };
  const failed = await fakeInvites({}, 404);
  check(
    "D14",
    "A revoked invite does not erase the last member count",
    failed.server.members === room.members && failed.review.some((a) => a.refreshFailed),
    failed.server.members,
  );
  check("D15", "Stop promoting a revoked invite", !failed.server.invite, Boolean(failed.server.invite));
  const wrong = await fakeInvites({ id: "99999999999" });
  check(
    "D16",
    "Quarantine an invite that now targets a different server",
    wrong.server.guildId === room.guildId,
    wrong.server.guildId,
  );
  await fakeInvites({ icon: "newicon" });
  await runPulse();
  const logo = (await load("pulse")).discord.rooms.find((r) => r.name === room.name)?.logo;
  check("D17", "Propagate a changed Discord icon to the rendered room", logo && logo !== room.logo, logo);
}

async function games() {
  const { runGames } = await source("refresh/games");
  const { runPhysical } = await source("refresh/physical");
  const { runChanges } = await source("refresh/changes");
  const { snapshotData } = await source("lib/refresh-utils");
  const { selectBuiltGames } = await source("lib/selection");
  const { runPcLane } = await source("refresh/pc-lane");
  const { runCompat } = await source("refresh/compat");
  const { runEmulation } = await source("refresh/emulation");
  const { headline } = await source("pages/parts");
  await snapshotData();
  const physical = await load("physical");
  const futureYear = new Date().getUTCFullYear() + 1;
  reply = (url) =>
    new Response(
      url.includes("full-game-on-the-cart")
        ? "<p>Sample Future (Switch 2)</p><p>20 April " +
            futureYear +
            " / Example</p><p>Sample Now (Switch 2)</p><p>20 April 2020 / Example</p>"
        : url.includes("nintendoeverything")
          ? "<p>Sample Keycard</p>"
          : "",
    );
  const gameAlerts = await runGames();
  const physicalResult = await runPhysical();
  await runChanges();
  const doc = await load("games");
  const game = doc.games.find((g) => g.name === "Sample Future");
  const current = doc.games.find((g) => g.name === "Sample Now");
  const featured = await load("featured");
  const page = (g) => selectBuiltGames({ games: [g] }, featured).games.length === 1;
  assert.ok(game && current, "The synthetic full-game list was not parsed");
  const index = await load("physical");
  assert.ok(index.titles.some((t) => t.title === "Sample Keycard"));
  check(
    "G01",
    "A dated upcoming game gets a page with unknown lanes",
    page(game) && game.pcLane.state === "unknown" && game.switchLane.state === "unverified",
    game.slug,
  );
  check(
    "G02",
    "Keep its page when the release date arrives",
    page({ ...game, releasedOn: today }),
    "launch-day page selected: " + page({ ...game, releasedOn: today }),
  );
  check("G03", "A newly indexed game already out has a page", page(current), current.slug);
  check(
    "G04",
    "Add a key-card-only discovery to Games or queue it for review",
    doc.games.some((g) => g.name === "Sample Keycard") ||
      [...gameAlerts, ...physicalResult.review].some((a) => a.title.includes("Sample Keycard")),
    "Physical index entry present",
  );
  const announcements = (await load("changes")).entries.filter((e) => e.date === today && /game page added$/.test(e.title));
  await build();
  // Check the emitted pages, including titles selected by compatibility sources.
  const { origin } = await load("site");
  const pages = await Promise.all(announcements.map(async (e) => {
    const path = e.touches?.[0]?.href;
    if (!/^\/games\/[a-z0-9-]+\/$/.test(path)) return false;
    const html = await read("dist" + path + "index.html").catch(() => "");
    const metadata = html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)?.[1];
    const game = JSON.parse(metadata || "null");
    return game?.["@type"] === "VideoGame" && game.url === origin + path &&
      html.includes(`<link rel="canonical" href="${origin}${path}">`) &&
      html.includes("<h1>") && !html.includes('http-equiv="refresh"');
  }));
  const announcedPagesExist = pages.length > 0 && pages.every(Boolean);
  check("G05", "Announce only pages that actually exist", announcedPagesExist, announcements.map((e) => e.title));
  check(
    "G06",
    "Build a placeholder for a game without cover art",
    Boolean(await read("dist/assets/games/" + game.slug + ".svg").catch(() => null)),
    game.slug,
  );
  reply = () => new Response("<html>Temporarily unavailable</html>");
  await cleanCache();
  const empty = await runPhysical();
  const remaining = (await load("physical")).titles.length;
  check(
    "G07",
    "Preserve the index and flag a 200 response containing no list",
    empty.review.some((a) => a.refreshFailed) && remaining === index.titles.length,
    { before: index.titles.length, remaining },
  );
  await save("physical", physical);

  const signal = async (target, works, issues, samples, age = 0) => {
    await save("games", { games: [target] });
    await save("pulse", {
      sourceTimes: { community: iso(age) },
      pcGames: [{ slug: target.slug, mentions: works + issues, works, issues, samples }],
    });
    const review = await runPcLane();
    const row = (await load("games")).games[0];
    return { row, state: row.pcLane.state, review };
  };
  const samples = Array.from({ length: 6 }, (_, i) => post("Sample Future runs on PC", "", i + 1));
  const lone = await signal(current, 1, 0, samples.slice(0, 1));
  check("G08", "One unverified post cannot set a PC verdict", lone.state === "unknown", lone.state);
  const preliminary = await signal(current, 2, 0, samples.slice(0, 2));
  check(
    "G09",
    "Two early reports do not imply playable",
    !["playable", "perfect"].includes(preliminary.state),
    preliminary.state,
  );
  // Downstream defense in depth. P01 tests upstream ID deduplication separately.
  const repeated = await signal(current, 5, 0, Array(5).fill(samples[0]));
  check("G10", "Reject five copies of one thread as independent evidence", repeated.state !== "playable", {
    state: repeated.state,
    uniqueURLs: 1,
  });
  const early = await signal(game, 6, 0, samples);
  check(
    "G11",
    "Separate pre-release claims from retail playability",
    early.state !== "playable" || early.row.pcLane.prerelease,
    early.state,
  );
  const weak = await signal(current, 2, 20, samples);
  check("G12", "Avoid a positive promotion when failures dominate 20 to 2", weak.state === "unknown", weak.state);
  const positive = await signal(current, 6, 0, samples);
  const reversal = await signal(positive.row, 0, 10, [post("Sample Now crashes")]);
  check(
    "G13",
    "Reopen a community verdict after repeated regressions",
    reversal.review.length || reversal.state !== "playable",
    { before: positive.state, after: reversal.state, alerts: reversal.review.length },
  );
  const stale = await signal(
    current,
    6,
    0,
    samples.map((p) => ({ ...p, createdAt: iso(-90) })),
    -90,
  );
  check("G14", "Ignore expired community evidence", stale.state !== "playable", stale.state);
  const curated = await signal(
    { ...current, pcLane: { ...current.pcLane, state: "nothing", notes: "Maintainer table" } },
    6,
    0,
    samples,
  );
  check(
    "G15",
    "Community optimism cannot overwrite a maintainer result",
    curated.state === "nothing",
    curated.state,
  );
  const compat = async (target, a, b, version = "1.0") => {
    await cleanCache();
    await save("games", { games: [target] });
    reply = (url) =>
      new Response(
        url.includes("n-launcher") && a
          ? "| Sample Now | Cart | " + a + " | " + version + " | Note |"
          : url.includes("kanso") && b
            ? "| Sample Now | Cart | " + b + " | Note |"
            : "",
      );
    const review = await runCompat();
    const lane = (await load("games")).games[0].switchLane;
    return { lane, review };
  };
  const initial = await compat(current, "Working");
  assert.equal(initial.lane.state, "yes");
  const success = { ...current, switchLane: initial.lane };
  const confirmed = await compat(success, "Not working");
  check("G16", "Reflect an explicit maintainer regression", confirmed.lane.state === "no", confirmed.lane.state);
  const split = await compat(current, "Working", "Not working");
  check(
    "G17",
    "Surface conflicting sources rather than silently picking the best",
    split.lane.state !== "yes" || split.review.some((x) => /conflict/i.test(x.title)),
    split.lane.state,
  );
  const broken = await compat(success, "Broken");
  check("G18", "Avoid presenting Broken as partial success", broken.lane.state !== "partly", broken.lane.state);
  const newer = await compat(success, "Working", null, "2.0");
  check(
    "G19",
    "Update the method version even when compatibility stays positive",
    newer.lane.method.includes("2.0"),
    newer.lane.method,
  );
  const outage = await compat(success);
  check(
    "G20",
    "Alert when all compatibility tables parse as empty",
    outage.review.some((a) => a.refreshFailed),
    outage.review.length,
  );
  reply = () => new Response("Service unavailable", { status: 403 });
  const wiki = await runEmulation();
  check(
    "G21",
    "Distinguish a blocked wiki from a successful empty parse",
    wiki.some((x) => x.refreshFailed),
    wiki.length,
  );
  const downgrade = headline({ title: "Sample Now Switch lane is now no", type: "game", diff: "yes → no" });
  check("G22", "Report confirmed negative changes in News", Boolean(downgrade), downgrade);
  const backwards = await signal(
    {
      ...current,
      pcLane: {
        ...current.pcLane,
        state: "playable",
        notes: "Community reports",
        evidence: [{ tier: 0, kind: "wiki", url: "https://example.org/results" }],
      },
    },
    2,
    0,
    samples.slice(0, 2),
  );
  check(
    "G23",
    "Honor higher-tier evidence independently of the wording of notes",
    backwards.state === "playable",
    backwards.state,
  );
}

async function workflow() {
  const { runFirmware } = await source("refresh/firmware");
  const { runSources } = await source("refresh/sources");
  const { recordRefresh } = await source("lib/freshness");
  const { snapshotData } = await source("lib/refresh-utils");
  const { runChanges } = await source("refresh/changes");
  const original = await load("firmware");
  const answer = await load("answer");
  const version = "97.2.1";
  await snapshotData();
  const fw = async (primary, mirror) => {
    await cleanCache();
    await save("firmware", original);
    reply = (url) => new Response(url.includes("nintendo.com") ? primary : mirror);
    const review = await runFirmware();
    const releases = (await load("firmware")).releases;
    return { review, releases, added: releases.find((r) => r.version === version) };
  };
  const official = await fw("Ver. " + version + " (Released December 1, 2026)", "");
  check(
    "F01",
    "New official firmware starts unverified without silently changing the verdict",
    official.added?.state === "unverified" && JSON.stringify(await load("answer")) === JSON.stringify(answer),
    official.added?.state,
  );
  await runChanges();
  const home = await build();
  check("F02", "Include the new firmware in the selector", home.includes('data-fw="' + version + '"'), version);
  check(
    "F03",
    "Make the newly observed firmware visible in Home News",
    home.split('id="news-title"').at(-1).includes(version),
    version,
  );
  const fallback = await fw("Site changed", "Other product " + version);
  check(
    "F04",
    "Never attribute an unconfirmed fallback number to Nintendo",
    !fallback.added?.evidence.some((e) => e.kind === "official"),
    fallback.added?.summary,
  );
  const unavailable = await fw("Page unavailable", "Try again");
  check(
    "F05",
    "Both firmware feeds unavailable preserve previous releases and signal failure",
    unavailable.review.some((r) => r.refreshFailed) &&
      JSON.stringify(unavailable.releases) === JSON.stringify(original.releases),
    unavailable.review[0]?.title,
  );
  await save("sources", {
    registry: [{ id: "sample", name: "Sample", tier: 0, cadence: "daily", url: "https://example.org/" }],
  });
  reply = () => new Response("Access denied", { status: 403 });
  const blocked = await runSources();
  const simulated = { dir: join(temp, "clock"), validate: () => {} };
  const advanced = await recordRefresh({ review: blocked }, simulated);
  check("F06", "A blocked tier-zero health probe should be visible to the operator", blocked.length > 0, {
    review: blocked.length,
    clockAdvanced: advanced,
  });
  check(
    "F07",
    "A known failed check leaves the success clock alone",
    !(await recordRefresh({ review: unavailable.review }, simulated)),
    "Both sources missing",
  );
  const partial = await recordRefresh({ only: new Set(["games"]), review: [] }, simulated);
  check("F08", "Partial runs cannot claim full freshness", !partial, partial);
  const before = await read("clock/refresh.json").catch(() => null);
  await assert.rejects(
    recordRefresh(
      { review: [] },
      {
        ...simulated,
        validate() {
          throw Error("Bad build input");
        },
      },
    ),
  );
  check(
    "F09",
    "Validation failure keeps the previous timestamp",
    before === (await read("clock/refresh.json").catch(() => null)),
    "Injected validation failure",
  );
  await writeFile(
    join(temp, "offline.mjs"),
    'globalThis.fetch = async () => new Response("Not found",{status:404});',
  );
  const args = ["--import", "./offline.mjs", "scripts/refresh/all.mjs"];
  const attempt = (only) => {
    try {
      return { exit: 0, out: child(...args, "--only=" + only) };
    } catch (error) {
      if (!error.status) throw error;
      return { exit: error.status, out: String(error.stdout) };
    }
  };
  const outage = attempt("firmware");
  const review = JSON.parse(await read(".cache/review.json"));
  check(
    "F10",
    "A source failure reaches the workflow review payload",
    review.items.some((i) => /firmware source/i.test(i.title)),
    review.items.map((i) => i.kind),
  );
  check("F11", "A failed partial refresh returns a failure code", outage.exit !== 0, outage.exit);
  const typo = attempt("doesNotExist");
  check("F12", "Reject an unknown step instead of reporting success", typo.exit !== 0, typo.exit);
  const local = attempt("community,gbatemp,art");
  check(
    "F13",
    "Explicit requests for unavailable CI collectors are not silent no-ops",
    local.exit !== 0 || /skip|unavailable|local.only/i.test(local.out),
    local.exit,
  );
}

async function reports() {
  // Never fall through to desktop Chrome or use local OAuth credentials.
  await writeFile(
    join(temp, "scripts/lib/browser.mjs"),
    'function off(){throw Error("Browser disabled for offline test")}; export {off as fetchHtml, off as ensureBrowser, off as evaluate, off as fetchAllInPage, off as fetchJsonInPage, off as withTab};',
  );
  await writeFile(
    join(temp, "scripts/lib/reddit-browser.mjs"),
    'async function off(){throw Error("Browser disabled for offline test")}; export {off as startRedditBrowser, off as readListing};',
  );
  delete process.env.REDDIT_BACKGROUND;
  delete process.env.REDDIT_CLIENT_ID;
  delete process.env.REDDIT_CLIENT_SECRET;
  const { runReddit } = await source("refresh/reddit");
  const { runPulse } = await source("refresh/pulse");
  const { runPcLane } = await source("refresh/pc-lane");
  const { runDiscoveries } = await source("refresh/discoveries");
  const doc = await load("games");
  const template = doc.games.find((g) => g.pcLane.state === "unknown" && g.switchLane.state === "unverified");
  const game = {
    ...template,
    slug: "aurora-sample",
    name: "Aurora Sample",
    aliases: [],
    releasedOn: iso(-7).slice(0, 10),
  };
  const ingest = async (posts, entry = game) => {
    await save("games", { ...doc, games: [...doc.games, entry] });
    await rm(join(temp, "data/community.json"), { force: true });
    reply = (url) => {
      const sub = new URL(url).pathname.split("/")[2];
      const data = sub === "switch2hacks" ? posts : [{ title: "Monthly discussion", id: "misc" + sub }];
      return json({
        data: {
          children: data.map((p, i) => ({
            data: {
              author: "user" + i,
              subreddit: sub,
              id: "s" + i,
              score: 400,
              created_utc: Math.floor(Date.now() / 1000) - i,
              selftext: "My personal experience.",
              permalink: "/r/" + sub + "/comments/s" + i + "/",
              ...p,
            },
          })),
        },
      });
    };
    const review = await runReddit();
    const community = await load("community");
    await runPulse();
    await runPcLane();
    const lane = (await load("games")).games.find((g) => g.slug === game.slug).pcLane;
    const signal = community.games.find((g) => g.slug === game.slug);
    const stats = {
      posts: signal?.pc?.mentions,
      works: signal?.pc?.works,
      issues: signal?.pc?.issues,
      state: lane.state,
    };
    return { stats, review, community, lane };
  };
  const report = { title: "Aurora Sample works on PC", author: "one-user" };
  const clone = await ingest(Array(6).fill({ ...report, id: "one" }));
  check(
    "P01",
    "Ignore six copies of the same post ID at ingestion",
    clone.stats.posts === 1 && clone.stats.state === "unknown",
    clone.stats,
  );
  const spam = await ingest(Array(6).fill(report));
  assert.equal(spam.stats.posts, 6);
  const before = await build();
  const rendered =
    before.includes("Aurora Sample") || (await read("dist/games/index.html")).includes("Aurora Sample");
  child("scripts/validate.mjs");
  child("scripts/check-links.mjs");
  check(
    "P02",
    "One author cannot create a validated playable page with six different IDs",
    !(rendered && spam.stats.state === "playable"),
    { ...spam.stats, rendered },
  );
  const negated = await ingest(Array(5).fill({ title: "Aurora Sample does not work on PC" }));
  check(
    "P03",
    "A negative sentence should not count as a working report",
    negated.stats.works === 0,
    negated.stats,
  );
  const questions = await ingest(
    Array(5).fill({ title: "Does Aurora Sample work on PC?", selftext: "I have a question." }),
  );
  check(
    "P04",
    "Questions with a body cannot establish playability",
    questions.stats.state !== "playable",
    questions.stats,
  );
  const poor = await ingest(Array(5).fill({ title: "Aurora Sample runs on PC at 2 fps, terrible performance" }));
  check(
    "P05",
    "A very poor demonstration cannot establish playable quality",
    poor.stats.state !== "playable",
    poor.stats,
  );
  const success = { ...game, switchLane: { ...game.switchLane, state: "yes" } };
  const negative = { title: "Aurora Sample crashes on console" };
  const single = await ingest([negative], success);
  check(
    "P06",
    "A lone console complaint leaves a confirmed result intact",
    (await load("games")).games.at(-1).switchLane.state === "yes",
    single.review.map((x) => x.title),
  );
  const multi = await ingest([negative, { title: "Aurora Sample fails on console" }], success);
  check(
    "P07",
    "Multiple console contradictions reach review",
    multi.review.some((x) => /contradict/.test(x.title)),
    multi.review.map((x) => x.title),
  );
  const old = await ingest([{ ...report, created_utc: Math.floor(Date.parse(iso(-50)) / 1000) }]);
  check(
    "P08",
    "Expired posts fall out of the local 30-day collector",
    !old.stats.posts,
    old.community.posts.length + " posts in window",
  );
  const link = await ingest([
    { title: "Switch 2 SampleBox", url: "https://github.com/studio/SampleBox", selftext: "Link above" },
  ]);
  await save("discoveries", { items: [] });
  reply = (url) => (url.includes("releases") ? json([]) : json({ description: "Switch 2 SampleBox" }));
  await runDiscoveries();
  check(
    "P09",
    "Capture the external URL of a link-only submission",
    (await load("discoveries")).items.some((x) => x.repo === "studio/SampleBox"),
    link.community.posts.find((p) => p.title.includes("SampleBox"))?.url,
  );
  const stale = await ingest([{ title: "Longshot v4 has been withdrawn", score: 8000 }]);
  const oldTitle = stale.community.posts.find((p) => p.title.includes("withdrawn")).title;
  reply = (url) => {
    const sub = new URL(url).pathname.split("/")[2];
    return json({
      data: {
        children: [
          {
            data: {
              id: "next" + sub,
              title: "Monthly discussion",
              selftext: "No updates",
              created_utc: Math.floor(Date.now() / 1000),
            },
          },
        ],
      },
    });
  };
  await runReddit();
  const retained = (await load("community")).posts.some((p) => p.title === oldTitle);
  check(
    "P10",
    "Distinguish a missing post from a verified retraction",
    retained,
    "Missing from one listing, retained: " + retained,
  );
}

async function transitions() {
  const { runProjects } = await source("refresh/projects");
  const { runChanges } = await source("refresh/changes");
  const { runDiscoveries } = await source("refresh/discoveries");
  const { runPulse } = await source("refresh/pulse");
  const { snapshotData, writeJsonIfChanged } = await source("lib/refresh-utils");
  const projects = await load("projects");
  const target = projects.projects.find((p) => p.repo && p.host === "github" && !p.repoStatus);
  const current = await load("games");
  const featured = await load("featured");
  const blank = current.games.find(
    (g) =>
      g.switchLane.state === "unverified" &&
      g.pcLane.state === "unknown" &&
      !featured.games.some((f) => f.slug === g.slug),
  );
  assert.ok(blank);
  const entry = { ...blank, name: "Sample Launch", slug: "sample-launch", releasedOn: iso(10).slice(0, 10) };
  current.games.push(entry);
  await save("games", current);
  const render = async () => {
    await build();
    const page = await read("dist/games/sample-launch/index.html");
    return {
      redirect: page.includes('http-equiv="refresh"'),
      listed: (await read("dist/games/index.html")).includes("Sample Launch"),
    };
  };
  const preview = await render();
  entry.releasedOn = today;
  await save("games", current);
  const launch = await render();
  child("scripts/validate.mjs");
  child("scripts/check-links.mjs");
  check(
    "T01",
    "A validated launch build retains the pre-launch detail URL",
    preview.listed && launch.listed && !launch.redirect,
    { preview, launch },
  );
  featured.watch = [...(featured.watch || []), entry.slug];
  await save("featured", featured);
  const watch = await render();
  check("T02", "An explicit watch entry protects a launch URL", watch.listed && !watch.redirect, watch);
  const replacement = { ...entry, pcLane: { ...entry.pcLane, state: "ingame" } };
  current.games[current.games.length - 1] = replacement;
  featured.watch.pop();
  await save("featured", featured);
  await save("games", current);
  const progress = await render();
  check(
    "T03",
    "A compatibility result restores an unlisted page",
    progress.listed && !progress.redirect,
    progress,
  );
  const before = await load("projects");
  before.projects[0].checkedAt = iso(2);
  const wrote = await writeJsonIfChanged("projects", before);
  check("T04", "Avoid rewriting a project solely for a check timestamp", !wrote, wrote);
  const selected = {
    ...target, slug: "transition-sample",
    repositoryIdentity: { provider: "api.github.com", id: "700" },
    releaseHistory: ["release-A"], releaseEvents: [], upstream: undefined,
    latest: { version: "release-A", publishedOn: iso(-10).slice(0, 10), downloads: 0 },
  };
  await save("projects", { projects: [selected] });
  await snapshotData();
  const day = iso().slice(0, 10);
  const update = async (version, more = []) => {
    await cleanCache();
    reply = (url) =>
      url.includes("/releases?")
        ? json([release(version), ...more])
        : url.includes("/commits?")
          ? json([{ commit: { committer: { date: iso() } } }])
          : json({ id: 700, full_name: selected.repo, stargazers_count: 121, pushed_at: iso() });
    await runProjects();
    const changes = await runChanges();
    await snapshotData();
    return changes.map((c) => c.title);
  };
  const caught = await update("release-C", [release("release-B")]);
  check(
    "T05",
    "Recover every new release after missing a polling interval",
    caught.some((x) => x.includes("release-B")) && caught.some((x) => x.includes("release-C")),
    caught,
  );
  const same = await update("release-C");
  check("T06", "Polling an unchanged release produces no duplicate news", same.length === 0, same);
  const rollback = await update("release-A");
  check(
    "T07",
    "Distinguish a rollback from a fresh release",
    rollback.some((x) => /roll|withdraw|revert/i.test(x)),
    rollback,
  );
  const restored = await update("release-C");
  check("T08", "Track a same-day recovery after rollback", restored.length, restored);
  const doc = await load("projects");
  doc.projects[0].latest.version = "release-D";
  await save("projects", doc);
  // A separate clean checkout receives only the changed data, not .cache/previous.
  await rm(join(temp, ".cache"), { recursive: true, force: true });
  await writeFile(join(temp, "deny.mjs"), 'globalThis.fetch=async()=>{throw Error("Offline")};');
  child("--import", "./deny.mjs", "scripts/refresh/all.mjs", "--only=changes");
  check(
    "T09",
    "A cold diff recovers a release committed by a previous partial run",
    (await load("changes")).entries.some((e) => e.title.includes("release-D")),
    "No local snapshot",
  );
  await save("projects", projects);
  const announcement = post("SampleBox Switch 2", "https://github.com/thirdparty/samplebox");
  await save("community", { posts: [announcement], updatedAt: iso() });
  await save("discoveries", { items: [] });
  const find = async (archived, builds) => {
    reply = (url) =>
      url.includes("/releases?")
        ? json(builds)
        : json({ description: "SampleBox Switch 2", archived, pushed_at: iso() });
    await runDiscoveries();
    return (await load("projects")).projects.length - projects.projects.length;
  };
  const archived = await find(true, [release()]);
  check("T10", "Skip a project archived at initial discovery", archived === 0, archived);
  await find(false, []);
  const later = await find(true, [release()]);
  check("T11", "Recheck archive status before promoting a previously seen candidate", later === 0, later);
  await save("projects", projects);
  await save("discoveries", { items: [] });
  await save("community", {
    posts: [post("SampleBox Switch 2", "https://github.com/team/samplebox https://gitlab.com/team/samplebox")],
  });
  await find(false, []);
  const names = (await load("discoveries")).items;
  check(
    "T12",
    "Keep same-path repositories on different hosts separate",
    names.length === 2,
    names.map((x) => x.host),
  );
  await save("discoveries", { items: [] });
  await save("community", { posts: [announcement] });
  reply = () => json({ message: "Limit reached" }, 429);
  const failed = await runDiscoveries();
  check(
    "T13",
    "Differentiate discovery rate limits from zero candidates",
    failed.some((x) => x.refreshFailed),
    failed.length + " alerts",
  );
  const viral = post("Longshot modchip confirmed", "One anonymous claim");
  const answer = await load("answer"),
    meter = await load("meter");
  await save("community", { posts: [viral], updatedAt: iso() });
  await runPulse();
  await rm(join(temp, "data/community.json"));
  const html = await build();
  child("scripts/validate.mjs");
  child("scripts/check-links.mjs");
  check("T14", "Unverified hardware claims cannot pass all gates into Trending", !html.includes(viral.title), {
    inHome: html.includes(viral.title),
    date: day,
  });
  check(
    "T15",
    "The same post cannot edit the formal verdict or progress bars",
    JSON.stringify(answer) === JSON.stringify(await load("answer")) &&
      JSON.stringify(meter) === JSON.stringify(await load("meter")),
    "Compared answer and meter documents",
  );
  const p = await load("pulse");
  const rooms = p.discord?.rooms || [];
  check("T16", "An isolated community update keeps Discord metadata available", rooms.length > 0, rooms.length);
  const status = JSON.parse(await read("dist/api/status.json"));
  check(
    "T17",
    "An external monitor can distinguish build, data refresh and editorial timestamps",
    status.checkedAt && status.refreshedAt && status.builtAt,
    Object.keys(status).filter((k) => k.endsWith("At")),
  );
}

async function run() {
  for (const folder of ["scripts", "assets", "favicon.png"])
    await cp(join(root, folder), join(temp, folder), { recursive: true });
  if (process.argv.includes("--holdback-trial")) {
    // Apply the local audit experiment exclusively inside this disposable copy.
    const patch = join(root, "docs", "automation-audit", "holdback.patch");
    execFileSync("git", ["apply", "--include=scripts/*", patch], {
      cwd: temp,
      env: { PATH: process.env.PATH, GIT_CEILING_DIRECTORIES: tmpdir() },
    });
  }
  const reset = async () => {
    await rm(join(temp, "data"), { recursive: true, force: true });
    await rm(join(temp, ".cache"), { recursive: true, force: true });
    await cp(join(root, "data"), join(temp, "data"), {
      recursive: true,
      filter: (file) => !/(?:community|gbatemp)\.json$/.test(file),
    });
    reply = deny;
  };
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    return reply(String(url));
  };
  console.log = () => {};
  await reset();
  await build();
  child("scripts/validate.mjs");
  child("scripts/check-links.mjs");
  for (const group of [projects, community, games, workflow, transitions, reports]) {
    await reset();
    await group();
  }
}

try {
  await run();
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length, "Duplicate scenario IDs");
  const passed = rows.filter((x) => x.pass).length;
  const summary = { total: rows.length, passed, gaps: rows.length - passed };
  if (process.argv.includes("--json")) log(JSON.stringify({ summary, rows }, null, 2));
  else {
    for (const r of rows) log(r.id, r.pass ? "PASS" : "GAP ", r.goal, "→", JSON.stringify(r.observed));
    log(summary);
  }
  if (passed !== rows.length && process.argv.includes("--strict")) process.exitCode = 1;
  const comparison = process.argv.find((arg) => arg.startsWith("--compare="));
  if (comparison) {
    const previous = JSON.parse(await readFile(comparison.slice("--compare=".length), "utf8"));
    const baseline = new Map(previous.rows.map((r) => [r.id, r.pass]));
    const current = new Map(rows.map((r) => [r.id, r.pass]));
    const worse = rows.filter((r) => !r.pass && baseline.get(r.id) !== false).map((r) => r.id);
    const gone = [...baseline.keys()].filter((id) => !current.has(id));
    const fixed = rows.filter((r) => r.pass && baseline.get(r.id) === false).map((r) => r.id);
    console.error(JSON.stringify({ newGaps: worse, missing: gone, fixed }));
    if (worse.length || gone.length) process.exitCode = 1;
  }
} finally {
  console.log = log;
  globalThis.fetch = originalFetch;
  await rm(temp, { recursive: true, force: true });
}
