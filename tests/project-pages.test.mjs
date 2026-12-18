import test from "node:test";
import assert from "node:assert/strict";
import { releaseFeed } from "../scripts/refresh/projects.mjs";
import { checkProjectSources } from "../scripts/refresh/sources.mjs";
import { projectPage } from "../scripts/pages/project.mjs";

const date = "2026-01-01";
const tag = {tag_name:"v1", published_at:date};
const ctx = {icons:new Map()};
const repo = "https://github.com/owner/example";
const project = {
  name:"Example", slug:"example", repo:"owner/example", host:"github",
  repositoryIdentity:{provider:"api.github.com",id:"1"}, momentum:{stars:42},
  summary:"A sample project.", latest:{publishedOn:date,version:"v1"},
  evidence:[{name:"Repo",url:repo,observedOn:date}],
  releaseFeed:releaseFeed([tag])
};

test("refresh replaces edited notes, ignores unreleased builds and keeps previews separate", () => {
  const rows = [{...tag, body:"- Fix a compiler warning\n- Fix a crash during gameplay"},
    {...tag, draft:true}, {...tag, upcoming_release:true}, {...tag, published_at:"2099-01-01"},
    {...tag, tag_name:"beta", prerelease:true, published_at:"2026-01-02", body:"Add <script>malicious</script>"}];
  const feed = releaseFeed(rows);
  assert.equal(feed.length,2);
  assert.equal(feed[1].note,"Fix a crash during gameplay");
  assert.equal(feed[0].note,"");
  const page = projectPage(ctx,{...project,releaseFeed:feed});
  assert.match(page,/class="primary" href="https:\/\/github.com\/owner\/example\/releases\/tag\/v1"/);
  assert.match(page,/Preview beta/);
  assert.equal(releaseFeed([{...tag, body:"Fix audio stutter"}])[0].note,"Fix audio stutter");
});

test("project page combines dated updates, sources and older history without duplicate URLs", () => {
  const feed = releaseFeed([tag,{...tag,tag_name:"v2"},{...tag,tag_name:"v3"}]);
  const page = projectPage(ctx,{...project,releaseFeed:feed});
  assert.match(page,/Sources \(2\)/);
  assert.match(page,/Older updates/);
  assert.equal(page.match(/Release notes/g).length,3);
  assert.doesNotMatch(page,/game-results/);
});

test("failed checks retain history without promoting a download, moved projects drop old release links", () => {
  const page = projectPage({...ctx,coverage:{failedProjects:["example"]}},project);
  assert.match(page,/Refresh delayed/);
  assert.match(page,/Release notes/);
  assert.doesNotMatch(page,/Get Example/);
  const moved = projectPage(ctx,{...project,repoStatus:"moved",evidence:[]});
  assert.doesNotMatch(moved,/github.com/);
  const unverified = projectPage(ctx,{...project,repositoryIdentity:null});
  assert.doesNotMatch(unverified,/Release notes/);
});

test("supporting citations are checked once a day, blocked links remain and missing links recover",async()=>{
  const url = "https://gbatemp.net/threads/example.123/";
  const p = {...project,evidence:[{name:"Report",kind:"forum",url}]};
  const start = Date.parse(date);
  let hits=0;
  const check = (status, prior=[],days=0)=>checkProjectSources([p,p],[],prior,async()=>{hits++;return {status}},start+days*86400000);
  const render = checks=>projectPage({...ctx,sourceChecks:new Map([[url,checks[0]]])},p);
  const blocked = await check(403);
  assert.match(render(blocked),/Check unavailable/);
  await check(200,blocked);
  assert.equal(hits,1);
  const missing = await check(404,blocked,1);
  assert.ok(!render(missing).includes(url));
  assert.ok(render(await check(200,missing,2)).includes(url));
});

test("daily builds cannot crowd the stable download out of the feed", () => {
  const daily = Array.from({length:14},(_,i)=>({...tag,tag_name:"day"+i,prerelease:true,published_at:"2026-01-02"}));
  const feed = releaseFeed([...daily,tag]);
  assert.equal(feed.at(-1).version,"v1");
  assert.equal(feed.filter(r => !r.prerelease).length,1);
});
