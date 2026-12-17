import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { avatarType } from "../scripts/refresh/icons.mjs";
import { linkedRepository, refreshStars } from "../scripts/refresh/stars.mjs";
import { iconCandidates } from "../scripts/refresh/project-art.mjs";
import { repository } from "../scripts/lib/repository.mjs";

const site = "https://www.reddit.com/r/SwitchHacks/comments/abc123/";
const thread = "https://gbatemp.net/threads/release-sample.123456/";
const page = text => ({ status: 200, text });

test("Reddit to GBAtemp to GitHub preserves the thread and ignores unrelated links", async () => {
  const p = { name: "Sample", slug: "sample", repoUrl: site, evidence: [], momentum: {} };
  const reads = [];
  const get = async url => {
    reads.push(url);
    if (url === site) return page('<a href="' + thread + '?ref=home">more</a> https://example.org/threads/other.2/ https://gbatemp.net.bad/threads/x.123/');
    if (url === thread) return page("https://github.com/test/sample-companion https://github.com/test/sample/releases https://gbatemp.net/threads/other.9/");
  };
  await refreshStars(p, async () => ({status:200, json:{ full_name:"test/sample", stargazers_count:7 }}), get);
  assert.deepEqual(reads, [site,thread]);
  assert.equal(p.repoUrl, site);
  assert.equal(repository(p).repo, "test/sample");
  assert.equal(p.momentum.stars, 7);
  p.evidence = [];
  assert.equal(await linkedRepository(p, async url => url === site
    ? page(thread + " https://github.com/other/sample") : get(url)), null);
  assert.equal(await linkedRepository(p, async url => url === site
    ? page(thread) : { ...page("https://github.com/test/sample"), stale:true }), null);
});

const blob = (path, bytes) => ({
  type:"blob", mode:"100644", path, size:bytes.length,
  sha:createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex"),
});

test("named project art wins over screenshots, copied tools, symlinks and unrelated icons", () => {
  const tree = ["docs/images/screen.png","tools/demo/icon.png","builder/icon.png","docs/sample.jpg",
    "menu/icon.jpg","third_party/sample.png","logo.svg"].map(path => blob(path,Buffer.from("abc")));
  tree.push({...tree[2],mode:"120000",path:"icon.png"});
  assert.deepEqual(iconCandidates(tree,"sample").map(x=>x.path),
    ["docs/sample.jpg","builder/icon.png","menu/icon.jpg"]);
});

test("two repositories by one owner get independent updates and retain good or manual art", async t => {
  const dir = await mkdtemp(join(tmpdir(), "project-icon-test-"));
  t.after(() => rm(dir, { recursive:true, force:true }));
  for (const folder of ["scripts/lib","scripts/refresh","assets/projects","data"])
    await mkdir(join(dir,folder), { recursive:true });
  for (const file of ["lib/repository","lib/refresh-utils","refresh/icons","refresh/project-art","refresh/stars"])
    await copyFile(new URL("../scripts/" + file + ".mjs",import.meta.url),join(dir,"scripts",file+".mjs"));
  const save = (key,obj) => writeFile(join(dir,"data",key+".json"),JSON.stringify(obj));
  const load = file => import(pathToFileURL(join(dir,"scripts/refresh",file+".mjs")));
  const {runIcons} = await load("icons");
  const {linkedRepository:resolve} = await load("stars");
  const projects = ["first","second"].map((slug,i)=>({
    name:slug, slug, host:"community", repoUrl:site, repositoryIdentity:{provider:"api.github.com",id:String(i+1)},
    evidence:[{tier:0,kind:"repo",url:"https://github.com/same/"+slug}],
  }));
  await save("projects",{projects});
  await save("community-snapshot",{posts:[{id:"abc123",sourceLinks:[thread]}]});
  await save("gbatemp",{threads:[{id:"123456",links:["https://github.com/same/first"]}]});
  assert.deepEqual(await resolve({...projects[0], evidence:[]}),{host:"github",repo:"same/first"});
  const bytes = await Promise.all(["chromium-nx.jpg","civswitchfs-kaihen.jpg","eglantine.png"].map(name =>
    readFile(new URL("../assets/projects/"+name,import.meta.url))));
  for (const b of bytes) assert.ok(avatarType(b));
  const images = [bytes[0], bytes[1]];
  let reads = 0, badOwner = false;
  t.mock.method(globalThis, "fetch", async url => {
    const match = url.match(/^https:\/\/api.github.com\/repositories\/(\d+)\/git\/(trees|blobs)\//);
    assert.ok(match, url);
    const i = Number(match[1])-1;
    if (match[2] === "blobs") { reads++; return new Response(images[i]); }
    const sha = "a".repeat(40);
    return Response.json({sha, url:"https://api.github.com/repos/" + (badOwner?"other":"same") + "/" +
      projects[i].slug + "/git/trees/" + sha, tree: [blob("menu/icon.png",images[i])]});
  });
  const icon = name => join(dir,"assets/projects",name);
  assert.deepEqual(await runIcons(),[]);
  assert.deepEqual(await readFile(icon("first.jpg")),bytes[0]);
  assert.deepEqual(await readFile(icon("second.jpg")),bytes[1]);
  await runIcons();
  assert.equal(reads,2);
  images[0] = bytes[2];
  images[1] = Buffer.from("invalid");
  await runIcons(new Set(["first"]));
  assert.deepEqual(await readFile(icon("first.jpg")),bytes[0]);
  assert.equal((await runIcons()).length,1);
  await assert.rejects(readFile(icon("first.jpg")), { code:"ENOENT" });
  assert.deepEqual(await readFile(icon("first.png")),bytes[2]);
  assert.deepEqual(await readFile(icon("second.jpg")),bytes[1]);
  await writeFile(icon("second.jpg"),"manual");
  images[1] = bytes[2];
  badOwner = true;
  images[0] = bytes[0];
  assert.equal((await runIcons()).length,1);
  assert.deepEqual(await readFile(icon("first.png")),bytes[2]);
  assert.equal(await readFile(icon("second.jpg"),"utf8"),"manual");
});
