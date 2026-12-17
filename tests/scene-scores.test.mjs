import test from "node:test";
import assert from "node:assert/strict";
import { sceneScore, targeted } from "../scripts/lib/scene-score.mjs";
import { trackScores } from "../scripts/refresh/scene-scores.mjs";
import { scoreMeter, scoreMethod } from "../scripts/pages/score-meter.mjs";

const today = "2026-12-16";
const url = "https://example.org/test";
const evidence = [{ tier: 0, kind: "repo", url }];
const cap = (key, more = {}) => ({ key, project: "sample", identity: "7", source: url, reviewedOn: today, ...more });
const game = (slug, state = "unknown") => ({
  slug, name: slug, releasedOn: "2026-01-01",
  switchLane: { evidence, state: "unverified" },
  pcLane: { evidence, state, notes: "", best: { project: "Sample" } },
});
const report = slug => ({ title: slug, slug, reports: 1, url: url + "/" + slug, latestAt: today });
const fw = (version, state) => ({ version, state, releasedOn: today, evidence,
  persistence: false, donorGameRequired: true, pcRequired: true });
function fixture() {
  return {
    today,
    benchmark: { version: 2, asOf: today, reviewOn: "2027-03-16", display: "preview",
      capabilities: [cap("desktop"), cap("personalCopy", { firmware: "1.0.0" })] },
    projects: { projects: [{ name: "Sample", slug: "sample", kind: "emulation", repositoryIdentity: { id: "7" } }] },
    games: { games: [game("one", "playable"), game("two", "ingame")] },
    firmware: { releases: [fw("1.0.0", "yes"), fw("2.0.0", "partly")] },
    pcEvidence: { reports: [report("one"), report("two")] },
    compat: { sources: [{ id: "loader", tier: 0, status: 200, url }],
      rows: [{ source: "loader", lane: "switch2", state: "yes", title: "one" }] },
  };
}
const check = (s, i, key) => s.bars[i].parts.flatMap(p => p.inputs).find(t => t.id === key);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " differs from " + b);

test("nothing about the size, order, sales or featured status of the catalog sets either score", () => {
  const i = fixture(), before = sceneScore(i);
  i.games.games.push(...Array.from({length:1000}, (_, n) => game("blank" + n)));
  i.games.games[0].sales = 1e9;
  i.games.games.reverse();
  i.pcEvidence.reports[0].reports = 10000;
  i.pcEvidence.reports.push({ ...i.pcEvidence.reports[0] });
  i.compat.rows.push(...i.compat.rows);
  const result = sceneScore(i);
  assert.deepEqual(result.bars, before.bars);
  assert.deepEqual(result.rows, before.rows);
  assert.equal(result.attention.reports, 10001);
  assert.equal(result.attention.coveredTitles, 1);
  i.benchmark.games = { one: 2 };
  assert.throws(() => sceneScore(i), /roster/);
});

test("an attempt without a page is visible, and no console result counts for PC", () => {
  const i = fixture(), before = sceneScore(i);
  i.compat.rows.push({ ...i.compat.rows[0], title: "No page" }, { ...i.compat.rows[0], title: "Legacy", lane: "switch1" });
  const result = sceneScore(i);
  assert.deepEqual(result.bars[0], before.bars[0]);
  assert.equal(check(result, 1, "breadth").demonstrated, 2);
  assert.equal(result.rows.filter(r => targeted(r, "console")).length, 2);
  i.compat.rows.push({ ...i.compat.rows[0], title: "No page", state: "no" });
  const conflicting = sceneScore(i);
  assert.equal(check(conflicting, 1, "breadth").demonstrated, 1);
  assert.ok(conflicting.rows.find(r => r.name === "No page").conflict);
});

test("an unverified post, donor, pre-release or Switch 1 title cannot become a playable result", () => {
  const i = fixture();
  const held = game("rumor","perfect");
  held.pcLane.evidence = [{ tier: 2, kind: "report", url }];
  held.switchLane = { state: "yes", method: "Donor game only", evidence, firmware: "1.0.0" };
  i.games.games.push(held, { ...game("future","perfect"), releasedOn: "2027-05-01" },
    { ...game("legacy","perfect"), releasedOn: "2021-01-01" });
  i.pcEvidence.reports.push(report("future"));
  assert.equal(sceneScore(i).rows.length, 2);
});

test("a better game changes only breadth, not setup, access or proof of completion", () => {
  const i = fixture(), before = trackScores(i);
  Object.assign(i.games.games[1].pcLane, { state: "perfect", reports: 999, best: { project:"Sample", fps:"120" } });
  const after = trackScores(i, before);
  assert.equal(check(after, 0, "finish").credit, 0);
  assert.equal(after.history[0].moves.length, 1);
  assert.equal(after.history[0].moves[0].kind, "result");
  assert.equal(after.bars[1].points, before.bars[1].points);
  close(after.bars[0].points - before.bars[0].points, 100 / 8 / 2);
  i.benchmark.capabilities.push(cap("completion", { game: "two" }), cap("repeatable", { game: "one" }));
  assert.equal(check(sceneScore(i), 0, "finish").credit, 1);
  assert.equal(check(sceneScore(i), 0, "repeat").credit, 0);
  i.benchmark.capabilities.push(cap("repeatable", { game: "two" }));
  assert.equal(check(sceneScore(i), 0, "repeat").credit, 1);
});

test("the mix of attempted titles and regressions are attributed independently", () => {
  const i = fixture(), before = trackScores(i);
  i.pcEvidence.reports.push(report("unmatched"));
  const after = trackScores(i, before);
  assert.equal(after.history[0].moves[0].kind, "coverage");
  assert.equal(after.rows.find(r => r.id === "unmatched").pc, "unknown");
  i.games.games[0].pcLane.state = "nothing";
  const dropped = trackScores(i, before);
  close(dropped.history[0].moves.reduce((n, m) => n + m.delta, 0), dropped.bars[0].points - before.bars[0].points);
  assert.deepEqual(trackScores(i, dropped), dropped);
});

test("extra patch rows do nothing, a new capability counts and incompatible routes cannot be combined", () => {
  const i = fixture(), before = sceneScore(i);
  i.firmware.releases.push(fw("3.0.0", "partly"));
  assert.deepEqual(sceneScore(i).bars, before.bars);
  i.firmware.releases[2].state = "yes";
  const unlocked = sceneScore(i);
  close(unlocked.bars[1].points - before.bars[1].points, 100 / 11);
  assert.equal(unlocked.bars[0].points, before.bars[0].points);
  i.firmware.releases[2].pcRequired = false;
  i.firmware.releases[0].donorGameRequired = false;
  const s = sceneScore(i);
  assert.equal(check(s, 1, "computer").credit + check(s, 1, "donor").credit, 1);
  i.firmware.releases.forEach(r => { r.state = "partly"; });
  const limited = sceneScore(i);
  close(limited.bars[1].points, 100 / 11);
  assert.equal(check(limited, 0, "copy").credit, 0);
});

test("a missing source holds the last result, a confirmed identity change removes old evidence", () => {
  const i = fixture(), previous = trackScores(i);
  i.projects.projects[0].repositoryIdentity.id = "77";
  assert.equal(check(sceneScore(i), 0, "copy").credit, 0);
  assert.deepEqual(trackScores(i, previous, { projects: "degraded" }).bars, previous.bars);
  i.pcEvidence.reports = [];
  assert.deepEqual(trackScores(i, previous).held, ["pcEvidence"]);
  i.benchmark.capabilities[0].source = "";
  assert.throws(() => sceneScore(i), /capability/);
});

test("each score reconciles with the displayed checks and retains history across versions", () => {
  const i = fixture(), before = trackScores(i);
  i.benchmark.version++;
  const next = trackScores(i, before);
  assert.equal(next.history.length, 2);
  assert.deepEqual(next.history[0].moves, []);
  const meter = scoreMeter(next);
  for (const b of meter.bars) {
    const tasks = next.bars.find(bar => bar.id === b.id).parts.flatMap(p => p.inputs);
    close(b.points, 100 * tasks.reduce((n, item) => n + item.credit, 0) / tasks.length);
    assert.equal(b.score, b.points.toFixed(1));
  }
  assert.match(scoreMethod(meter), /3 \+ 1\/2/);
});
