import test from "node:test";
import assert from "node:assert/strict";
import { readmeClaims, lichiiResults, matchGame } from "../scripts/refresh/pc-evidence.mjs";
import { resolvePc } from "../scripts/lib/pc-results.mjs";

const oot = { name: "The Legend of Zelda: Ocarina of Time", slug: "the-legend-of-zelda-ocarina-of-time" };
const games = [oot, { name: "Blue Racing", slug: "racing" }, { name: "Wild Ink", slug: "ink" }];
const project = { name: "Demo", kind: "emulation", slug: "demo", host: "github", repo: "demo/test",
  repositoryIdentity: { id: "7" } };
const stamp = "2026-12-13";
const game = { ...oot, releasedOn: "2026-11-05", pcLane: {
  state: "playable", notes: "Community reports only", best: { project: "Other", fps: "60" },
  reports: 8, evidence: [{ tier: 2, kind: "report" }],
} };
const doc = { id: "7", repo: project.repo, url: "https://github.com/demo/test", observedOn: stamp,
  claims: [{ slug: oot.slug, state: "playable" }] };

test("README clauses share only the right predicate and recognize aliases and milestone tables", () => {
  const parse = line => readmeClaims("## Compatibility\n" + line, games);
  assert.deepEqual(parse("The emulator is capable of running Blue Racing at full speed on most specs, Wild Ink and OOT also run fine.")
    .map(r => [r.slug, r.speed]), [["racing", true], ["ink", false], [oot.slug, false]]);
  for (const text of ["OOT is not playable", "OOT runs fine but crashes.", "OOT runs fine?",
      "OOT now has a mod", "OOT may be playable", "> OOT is playable.", "<!-- OOT runs fine. -->",
      "~~~\nOOT runs fine\n~~~", "Planned support for OOT", "BOOT runs fine"]) assert.deepEqual(parse(text), []);
  assert.equal(parse("| **Game** | *Wild Ink*, v1.0 |\n| Status | Boots, plays the opening and runs at a 60 fps target |")[0].state, "intro");
  assert.equal(matchGame("OOT", [...games, { name: "OOT", slug: "unrelated" }]), null);
});

test("identity, withdrawal and release safeguards keep legacy build data separate from README claims", () => {
  const resolve = (source, g = game, p = project) => resolvePc(g, [p], { readmes: { demo: source }, reports: [] }, stamp);
  const lane = resolve(doc);
  assert.equal(lane.state, "playable");
  assert.equal(lane.best.project, "Demo");
  assert.equal(lane.best.fps, "unknown");
  assert.equal(lane.reports, 0);
  assert.equal(lane.evidence[0].url, doc.url);
  assert.equal(resolve({ ...doc, id: "9" }), game.pcLane);
  assert.equal(resolve({ ...doc, claims: [] }), game.pcLane);
  assert.equal(resolve(doc, { ...game, releasedOn: "2027-01-01" }), game.pcLane);
  assert.equal(resolve(doc, game, { ...project, repoStatus: "moved" }), game.pcLane);
  const wiki = { state: "ingame", notes: "Issue", best: { project: "Demo" },
    evidence: [{ kind: "wiki", tier: 1, observedOn: "2026-12-14" }] };
  assert.equal(resolve(doc, { ...game, pcLane: wiki }).state, "ingame");
});

test("Lichii requires complete pagination, rejects duplicates, and never promotes a lone perfect result", async () => {
  const page = n => ({ page: n, pageCount: 2, counts: { Perfect: 2, Playable: 0, Runs: 0, Loads: 0, Unplayable: 0 },
    totalReports: 7, games: [{ title: games[n - 1].name, status: "Perfect", median: "Playable",
      slug: "game-" + n, latestAt: "2025-01-01", reportCount: n === 1 ? 6 : 1 }] });
  const results = await lichiiResults(games, url => page(Number(url.split("=")[1])));
  assert.equal(results.length, 2);
  await assert.rejects(lichiiResults(games, () => ({ ...page(1), pageCount: 1 })), /Incomplete/);
  await assert.rejects(lichiiResults(games, url => ({ ...page(1), page: Number(url.split("=")[1]) })), /Invalid/);
  const resolve = (updates, base = { state: "unknown", evidence: [], notes: "" }, day = stamp) =>
    resolvePc({ ...game, pcLane: base }, [], { readmes: {}, reports: [{ ...results[0], latestAt: stamp, ...updates }] }, day);
  assert.equal(resolve({}).state, "playable");
  assert.equal(resolve({ reports: 1 }).state, "unknown");
  assert.equal(resolve({ median: "Runs" }).state, "ingame");
  assert.equal(resolve({ status: "Unplayable" }, { state: "playable", evidence: [], best: {} }).state, "playable");
  assert.equal(resolve({}, undefined, "2027-12-13").state, "unknown");
});
