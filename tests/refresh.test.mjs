import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordRefresh } from "../scripts/lib/freshness.mjs";
import { readJson } from "../scripts/lib/refresh-utils.mjs";
import { refreshStars, linkedRepository } from "../scripts/refresh/stars.mjs";
import { blocks, stars } from "../scripts/pages/scene.mjs";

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
