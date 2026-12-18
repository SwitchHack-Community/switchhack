import test from "node:test";
import assert from "node:assert/strict";
import { corroboration, discussionSignals, recommend } from "../scripts/lib/play-signals.mjs";
import { playCatalog } from "../scripts/lib/play.mjs";
import { reportSamples, nativeFacts } from "../scripts/refresh/play.mjs";
import { gamePage } from "../scripts/pages/games.mjs";
import { projectPage } from "../scripts/pages/scene.mjs";

const now = Date.parse("2026-12-17T22:00:00Z");
const day = "2026-12-16";
const game = { slug:"example", name:"Example Game", releasedOn:"2026-10-01",publisher:"Studio",
  switchLane:{method:"unknown",state:"unverified",evidence:[]},pcLane:{state:"unknown",evidence:[]},physical:{evidence:[]} };
const projects = ["eglantine","lichii","kanso","n-launcher"].map((slug,i) => ({
  slug, name:["Eglantine","Lichii","Kanso","N Launcher"][i],kind:i<2?"emulation":"backups",
  host:"github",repo:"owner/"+slug,repositoryIdentity:{provider:"api.github.com",id:String(i+1)},
  latest:{version:"1.2",publishedOn:day},stage:"proof",score:10,unlocks:[],blockers:[],
  momentum:{lastCommit:day},evidence:[]
}));
const url = "https://lichii.zortos.me/games/example-1";
const latestAt = day+"T03:00:00Z";
const report = { slug:game.slug, title:game.name, reports:9, median:"Playable",status:"Playable",url,latestAt };
const sample = { verifiedAt:"2026-12-17T19:00:00Z",stamp:[url,latestAt,9,"Playable","Playable"].join("|"),
  rows:[{id:"8ee1c3b8-3403-4d8c-bf99-020f09ad71c0",status:"Playable",date:day,build:"123"}] };
function input(){
  return { games:[structuredClone(game)],original:new Map(),projects:structuredClone(projects),now,
    pc:{readmes:{},reports:[{...report}]},compat:{rows:[],sources:[]},
    evidence:{signals:[],samples:{example:structuredClone(sample)},
      wiki:{verifiedAt:sample.verifiedAt,rows:[{slug:"example",version:"1.0",build:"34",state:"playable",date:day,notes:"Crashes at the menu."}]}}};
}
const page = data => playCatalog(data).byGame.get("example");
const route = { key:"lichii",slug:"example",platform:"PC",fresh:true,playable:true,setup:true,reason:"setup",builds:["123"] };
const text = "I played a race on Lichii build 123 in Example Game.";
const record = (overrides = {}) => ({ source:"Reddit",at:day,url:"https://www.reddit.com/r/test/comments/a/",text,...overrides });
const parse = (...records) => discussionSignals([game],projects,records,now);

test("a recent playable median needs a named build and a matching index",()=>{
  const data=input();
  assert.equal(page(data).picks.PC.key,"lichii");
  data.pc.reports[0].reports++;
  assert.equal(page(data).picks.PC.key,"eglantine");
  data.pc.reports[0].reports--;
  data.evidence.samples.example.rows[0].build=null;
  assert.equal(page(data).picks.PC.key,"eglantine");
  data.evidence.wiki.failed=true;
  assert.equal(page(data).picks.PC,undefined);
});
test("a stale fetch cannot promote the snapshot, and a new release is not a retest",()=>{
  const data=input();
  data.projects[1].latest.version="999";
  assert.deepEqual(page(data).picks.PC.builds,["123"]);
  data.pc.reportsFailed=true;
  assert.equal(page(data).picks.PC.key,"eglantine");
  data.now+=86400000;
  assert.deepEqual(page(data).picks,{});
});
test("source removal, pre-release results and identity changes are not picks",()=>{
  const data=input();
  data.projects[1].repoStatus="moved";
  assert.equal(page(data).picks.PC.key,"eglantine");
  data.evidence.wiki.rows=[];
  assert.deepEqual(page(data).picks,{});
  data.games[0].releasedOn="2027-11-01";
  assert.deepEqual(page(data).routes,[]);
});
test("a lone issue, different mode, duplicate posts and wrong builds do not remove a recommendation",()=>{
  const issue = record({text:"My Example Game crashes on Lichii build 123"});
  const other = record({source:"Discord",text:"My Example Game freezes on Lichii build 123"});
  for (const extra of [{...issue,source:"Discord"},{...other,text:other.text+" in multiplayer"},
    {...other,text:other.text.replace("123","124")},{...other,at:"2026-01-01"}]) {
    assert.equal(recommend([route],parse(issue,extra),now).PC.key,"lichii");
  }
  const observations = parse(issue,other);
  assert.equal(recommend([route],observations,now).PC,undefined);
  assert.equal(observations[1].url,undefined);
  assert.equal(observations[1].text,undefined);
});
test("ambiguous, fixed, conflicting, and social-only evidence cannot certify play",()=>{
  for (const extra of [" The issue is fixed."," Kanso is better."," Build 345 too."," My game crashes."]) {
    assert.deepEqual(parse(record({text:text+extra})),[]);
  }
  assert.deepEqual(recommend([{...route,playable:false}],parse(record()),now),{});
  assert.deepEqual(recommend([route,{...route,key:"eglantine"}],[],now),{});
});
test("verified public reports can identify a tested build missing from a list",()=>{
  const data=input();
  data.compat={updatedAt:sample.verifiedAt,sources:[{id:"kanso",repo:"https://github.com/owner/kanso",
    url:"https://github.com/owner/kanso",name:"Test",status:200}],
    rows:[{source:"kanso",title:game.name,state:"yes",status:"Playable",version:"1.0",lane:"switch2"}]};
  assert.equal(page(data).picks["Switch 2"],undefined);
  const observations=parse(record({text:"I played a race on Kanso v1.2 with Example Game."}),
    record({source:"GBAtemp",url:"https://gbatemp.net/threads/test.55/",text:"Example Game on Kanso v1.2 works. I completed a race."}));
  data.evidence.signals=observations;
  assert.deepEqual(page(data).picks["Switch 2"].builds,["1.2"]);
  assert.deepEqual(corroboration(route,observations,now),[]);
  data.compat.rows[0].stale=true;
  assert.equal(page(data).picks["Switch 2"],undefined);
});
test("public report samples expose only structured information and enforce identity",()=>{
  const html = `<link rel="canonical" href="${url}">Latest of 9 reports. Median result: Playable
  <li><span><i></i>Playable</span> <a href="/reports/${sample.rows[0].id}">PRIVATE-TEXT</a> · Build 123 · <time datetime="${latestAt}">${day}</time></li>`;
  const rows=reportSamples(html,report);
  assert.equal(rows[0].build,"123");
  assert.doesNotMatch(JSON.stringify(rows),/PRIVATE/);
  assert.throws(()=>reportSamples(html,{...report,reports:10}));
  assert.throws(()=>nativeFacts("New owner, unrelated program"));
});
test("both pages link to the identical HTML section without client scripting",()=>{
  const data=input(),play=playCatalog(data);
  const ctx={play,icons:new Map(),imageFor:()=>"/test.jpg",changesSorted:[]};
  const html=gamePage(ctx,game);
  assert.match(html,/href="\/projects\/lichii\/"/);
  assert.match(html,/id="lichii"/);
  assert.match(html,/data-pick="lichii"/);
  assert.doesNotMatch(projectPage(ctx,projects[1]), /game-results|Example Game/);
});

test("the forum fallback excludes posts, rejects stale input and pins the public citation host",async()=>{
  const {forumObservations,acceptForum}=await import("../scripts/lib/forum-observations.mjs");
  const xml=`<rss><channel><item><title>Example Game</title><description>${text} PRIVATE-TEXT</description>
    <link>https://gbatemp.net/threads/example.12345/</link><pubDate>Wed, 16 Dec 2026 14:00:00 GMT</pubDate>
    </item></channel></rss>`;
  const doc=forumObservations(xml,[game],projects,new Date(now).toISOString());
  assert.equal(doc.threads,1);
  assert.equal(doc.observations.length,1);
  assert.doesNotMatch(JSON.stringify(doc),/PRIVATE-TEXT|I played/);
  assert.deepEqual(acceptForum(doc,[game],projects,now),doc);
  assert.equal(acceptForum(doc,[game],projects,now+3600001),null);
  assert.equal(acceptForum(doc,[game],projects,now-1),null);
  doc.observations[0].url="https://example.com/";
  assert.equal(acceptForum(doc,[game],projects,now),null);
  assert.throws(()=>forumObservations("<html/>",[game],projects));
});
