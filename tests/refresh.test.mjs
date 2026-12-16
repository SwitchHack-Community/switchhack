import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordRefresh } from "../scripts/lib/freshness.mjs";
import { readJson } from "../scripts/lib/refresh-utils.mjs";
import { refreshStars, linkedRepository } from "../scripts/refresh/stars.mjs";
import { blocks, byStars, stars } from "../scripts/pages/scene.mjs";

test("only full validated checks advance the clock, including unchanged data", async t => {
  const dir = await mkdtemp(join(tmpdir(), "switchhack-tests-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let stamp = "2026-12-15T01:00:00Z";
  const opts = { dir, validate() {}, now: () => stamp };
  const run = { review: [] };
  await recordRefresh(run, opts);
  stamp = "2026-12-15T01:30:00Z";
  for (const partial of [{ only: new Set(["projects"]) }, { failed: 1 }, { review: [{ refreshFailed: true }] }]) {
    assert.equal(await recordRefresh({ ...run, ...partial }, opts), false);
  }
  await assert.rejects(recordRefresh(run, { ...opts, validate() { throw Error("invalid"); } }));
  assert.equal((await readJson("refresh", dir)).refreshedAt, "2026-12-15T01:00:00Z");
  assert.equal(await recordRefresh(run, opts), true);
  assert.equal((await readJson("refresh", dir)).refreshedAt, stamp);
});

const project = () => ({ slug: "sample", name: "Sample", host: "community",
  repoUrl: "https://www.reddit.com/r/example/comments/123/", evidence: [], momentum: { stars: null } });
const response = (count, extra = {}) => async () => ({
  status: 200, json: { full_name: "owner/sample", stargazers_count: count, ...extra }
});
const page = async () => ({ status: 200, text: '<a href="https://github.com/owner/sample/releases">repo</a>' });

test("standings use exact stars, break ties by name and keep unknown below zero", () => {
  const row = (name, count) => ({
    ...project(), name, repoUrl: "https://github.com/owner/sample", momentum: { stars: count },
  });
  const rows = [
    row("Beta", 1240), row("Missing", null), row("Zero", 0), row("Most", 1241),
    { ...row("Moved", 9000), repoStatus: "moved" }, row("Alpha", 1240),
  ];
  assert.deepEqual(rows.sort(byStars).map(p => p.name), ["Most", "Alpha", "Beta", "Zero", "Missing", "Moved"]);
});

test("thread to repository to stars preserves the source and distinguishes zero from missing", async () => {
  const p = project();
  assert.match(stars(p), /unavailable/);
  await refreshStars(p, response(0), page);
  assert.match(stars(p), /0 stars on GitHub/);
  assert.equal(p.repoUrl, project().repoUrl);
  assert.equal(p.evidence[0].url, "https://github.com/owner/sample");
  await refreshStars(p, response(6606), () => assert.fail("already linked"));
  assert.match(stars(p), /6.6k/);
  for (const get of [response(null), response(2, { full_name: "fork/sample" }), async () => ({status: 429})]) {
    await assert.rejects(refreshStars(p, get));
    assert.equal(p.momentum.stars, 6606);
  }
});

test("do not auto-assign unrelated repositories, ambiguous links or forks", async () => {
  const p = project();
  for (const text of ["https://github.com/owner/other", "https://github.com/a/sample https://github.com/b/sample"]) {
    assert.equal(await linkedRepository(p, async () => ({ status: 200, text })), null);
  }
  await assert.rejects(refreshStars(p, response(40, { fork: true }), page));
  assert.equal(p.momentum.stars, null);
});

test("GitLab and Forgejo use their own star fields", async () => {
  for (const [url, json, count] of [
    ["https://gitlab.com/owner/sample", { path_with_namespace: "owner/sample", star_count: 12 }, 12],
    ["https://git.magicbean.dev/owner/sample", { full_name: "owner/sample", stars_count: 55 }, 55],
  ]) {
    const p = { ...project(), repoUrl: url };
    await refreshStars(p, async () => ({status: 200, json}));
    assert.equal(p.momentum.stars, count);
  }
});

test("readiness uses quarter fills independent of legacy score and popularity", () => {
  for (let n = 0; n <= 4; n++) {
    const p = { ...project(), score: 100, readiness: n ? {quarters:n} : undefined };
    const html = blocks(p);
    assert.equal((html.match(/class="on"/g) || []).length + (html.includes("on half") ? 0.5 : 0), 2.5 * n);
    p.momentum.stars = 10000;
    assert.equal(blocks(p), html);
  }
});

import { publicAnswer } from "../scripts/lib/answer.mjs";
import { trendWeight, trendingProject } from "../scripts/refresh/pulse.mjs";
import { due, dispatch } from "../scripts/refresh-slot.mjs";

test("the homepage follows firmware and verified releases without promoting unconfirmed access", () => {
  const base = { headline: "reviewed", state: "partly", checkedAt: "2026-11-01T00:00:00Z" };
  const before = structuredClone(base);
  const rows = [
    { version: "9.0.0", state: "yes", persistence: false, releasedOn: "2026-09-25" },
    { version: "10.0.0", state: "partly", entry: "inside a game", releasedOn: "2026-10-01" },
  ];
  const build = (...projects) => publicAnswer(base, {releases:rows}, {projects});
  assert.match(build().headline, /9\.0\.0.*until you restart.*10\.0\.0.*inside a game/);
  const change = {slug:"kaihen", repositoryIdentity:{id:"4"}, evidence:[{tier:0,kind:"release"}],
    latest:{version:"random claim",publishedOn:"2026-11-10"}};
  assert.match(build(change).headline, /kaiHEN was updated/);
  assert.doesNotMatch(build(change).headline, /random claim/);
  for (const p of [{...change, archived:true}, {...change,repositoryIdentity:null},
    {...change,latest:{...change.latest,prerelease:true}}, {...change,slug:"other"}])
    assert.equal(build(p).headline, build().headline);
  rows.push({version:"11.0.0", state:"unverified", releasedOn:"2026-11-15"});
  assert.match(build(change).headline, /11\.0\.0 is still unconfirmed/);
  Object.assign(rows[2], { state: "yes", persistence: true });
  assert.match(build().headline, /11\.0\.0.*even after a restart/);
  assert.deepEqual(base, before);
  assert.equal(build().checkedAt, before.checkedAt);
});

test("recent posts can overtake older popularity without silencing established topics", () => {
  assert.deepEqual([48,49,72,73,168,169].map(trendWeight), [3,2,2,1,1,0.5]);
  const projects = ["FirstTool", "SecondTool", "OtherTool"].map(name => ({name,slug:name.toLowerCase(),website:"https://example.org"}));
  projects[2].discovered = true;
  const now = Date.now();
  const post = (id,title,score,hours) => ({id,title,score,createdAt:new Date(now-hours*3600000).toISOString()});
  const rows = [post("a","FirstTool",100,200),post("b","FirstTool",100,210),
    post("c","SecondTool SecondTool",20,48),post("d","SecondTool",25,72),
    post("e","OtherTool",800,1),post("f","OtherTool",700,1),
    post("g","FirstTool",1000,750),post("h","FirstTool",1000,-1)];
  const top = () => trendingProject(rows,projects,{},now);
  assert.equal(top().name,"SecondTool");
  assert.equal(top().weightedScore,110);
  rows.push(rows[2]);
  assert.equal(top().mentions,2);
  rows.push(post("i","FirstTool",30,170));
  assert.equal(top().name,"FirstTool");
  assert.equal(top().weightedScore,115);
  assert.equal(trendingProject([rows[0]],projects,{},now),null);
});

test("scheduled requests share UTC slots, skip duplicates and recover missed runs", async () => {
  const now = Date.parse("2026-12-16T00:13:00Z");
  const health = {startedAt:new Date(now).toISOString()};
  assert.equal(due(null,now), true);
  assert.equal(due(health,now+1799999), false);
  assert.equal(due(health,now+1800000), true);
  assert.equal(due({startedAt:"2026-12-15T23:58:00Z"},now-1), false);
  const calls=[];
  const cli = (...args) => { calls.push(args); return "[]"; };
  await dispatch(now, cli, async()=>new Response(JSON.stringify({coverage:health})));
  assert.equal(calls.length,0);
  await dispatch(now, cli, async()=>{throw Error("offline")});
  assert.equal(calls.length,2);
  assert.ok(calls[1].includes("automatic=true"));
  const busy = await dispatch(now, ()=>JSON.stringify([{status:"in_progress"}]), async()=>new Response("{}"));
  assert.match(busy,/already running/);
  const previous = [{status:"completed",createdAt:new Date(now - 120000).toISOString()}];
  assert.equal(await dispatch(now, () => JSON.stringify(previous), async()=>new Response("{}")), "Requested refresh");
  previous[0].status = "in_progress";
  assert.equal(await dispatch(now, () => JSON.stringify(previous), async()=>new Response("{}")), "Requested refresh");
  previous[0].status = "completed";
  assert.equal(await dispatch(now + 60000, () => JSON.stringify([{...previous[0],createdAt:health.startedAt}]),
    async()=>new Response("{}")), "Waiting for deployment");
});
