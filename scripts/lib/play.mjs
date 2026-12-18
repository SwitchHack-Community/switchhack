import { repository } from "./repository.mjs";
import { needsPcReview } from "./selection.mjs";
import { corroboration, recommend, recent } from "./play-signals.mjs";
import { matchGame } from "../refresh/pc-evidence.mjs";
import { fmtDate } from "./ui.mjs";

const roles = {
  lichii:["Emulator","Runs Switch 2 games on a PC. Its compatibility database collects tests from players."],
  eglantine:["Emulator","Runs Switch 2 games on Windows, Linux and macOS."],
  "n-launcher":["Homebrew launcher","Starts game backups on a Switch 2 set up for homebrew."],
  kanso:["Homebrew launcher","Runs games directly on a Switch 2 using its own homebrew runtime."],
  "nx2-relink":["Homebrew loader","Runs game backups on Switch 2 through kaiHEN."],
  "nx2-flow":["Homebrew loader","A Switch 2 loader based on nx2-relink."],
  "nx2-over-civ7":["Homebrew loader","An on-console method tested with Civilization VII."],
  "mkw-recomp":["Native PC version","Runs your copy directly on Windows or Linux without an emulator. This is a community project."]
};
export const projectSummary = p => roles[p.slug]?.[1] || p.summary;
export const projectRole = p => roles[p.slug]?.[0] || ({
  recomp:"PC recompilation", emulation:"Emulation", backups:"Game loader",
  homebrew:"Homebrew", exploit:"Homebrew access"
})[p.kind] || "Project information";

const labels = { yes:"Working", partly:"Limited", no:"Not working", playable:"Playable", perfect:"Perfect",
  ingame:"In-game", intro:"Intro only", loads:"Loads", nothing:"Doesn’t boot", unknown:"Unverified", unverified:"Unverified" };
const wikiUrl = "https://github.com/Eglantine-Community/Eglantine/wiki/Game-Compatibility";
const external = {
  "mkw-recomp": { name:"MKW Recomp", url:"https://github.com/adriadam10/mkw-recomp" },
  "nx2-over-civ7": { name:"nx2-over-civ7", url:"https://github.com/superzeldalink/nx2-over-civ7" }
};
const fact = (title, text, source, url, date, warning = false) => ({ title, text, source, url, date, warning });
const unique = rows => rows.length === 1 ? rows[0] : null;
const positive = value => ["yes","playable","perfect"].includes(value);
const stamp = r => [r.url,r.latestAt,r.reports,r.status,r.median].join("|");

function lichiiRoute(report, snapshot, pc, now) {
  const { status, median, reports, latestAt, url } = report;
  const same = snapshot?.stamp === stamp(report);
  const samples = same ? snapshot.rows : [];
  const passes = value => value === "Playable" || value === "Perfect";
  const named = samples.filter(r => passes(r.status) && r.build && recent(r.date,30,now));
  const agrees = passes(status) && passes(median) && reports >= 5 && recent(latestAt,90,now);
  const converges = agrees && named.length > 0 && recent(latestAt,30,now);
  const facts = [fact("What players reported",
    `The latest report says “${status}”. The median across ${reports} ${reports === 1 ? "report" : "reports"} is “${median}”. Hardware and builds vary.`,
    "Lichii compatibility reports",url, "Latest report " + fmtDate(latestAt))];
  const example = named[0];
  if (example) facts.push(fact("Build " + example.build, "One player rated this build “" + example.status +
    "”. Compare their hardware and settings with yours.", "Tested setup", "https://lichii.zortos.me/reports/" + example.id,fmtDate(example.date)));
  const issue = samples.find(r => r.caution && recent(r.date,30,now));
  if (issue) facts.push(fact("Player caution","A player reported a " + issue.caution + " issue" +
    (issue.build ? " on build " + issue.build : " without identifying the build") + ".",
    "Player report","https://lichii.zortos.me/reports/"+issue.id,fmtDate(issue.date),true));
  return { label: agrees ? "Playable" : status !== median ? "Mixed results" : reports < 5 ? "Early reports" : "Reported " + status.toLowerCase(),
    playable:agrees, converges, builds:[...new Set(named.map(r => r.build))], facts,
    fresh: !pc.reportsFailed && recent(pc.reportsVerifiedAt || snapshot?.verifiedAt,1,now) &&
      (!snapshot || (same && !snapshot.failed && recent(snapshot.verifiedAt,1,now))) && recent(latestAt,90,now),
    reason:`The latest report and the median of ${reports} reports both indicate the game is playable.` };
}

function consoleRoute(row, source, compat, now) {
  const id = row.source;
  const listVersion = id === "kanso";
  const date = source.verifiedAt || compat.updatedAt;
  const url = source.url.replace(/^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/main\//,"https://github.com/$1/blob/main/");
  const notes = row.notes || "";
  const version = notes.match(/\b(?:v|version\s+)(\d+\.\d+(?:\.\d+)?)/i)?.[1];
  const fps = notes.match(/\b(\d+(?:[–-]\d+)?)\s*fps\b/i)?.[1];
  const host = /\b(host|donor)\b/i.test(notes);
  const automatic = /automatic memory/i.test(notes);
  const setup = !listVersion && Boolean(row.version && version && (host || fps || automatic));
  const title = (listVersion ? "Compatibility list" : "Loader") + (row.version ? " "+row.version : " result");
  const line = "The maintainer lists this edition as “" + row.status + "”" +
    (version ? " with game version "+version : "") + "." +
    (listVersion ? " The version applies to the list as a whole." : "") +
    (fps ? " Players reported "+fps+" FPS"+(automatic ? " with automatic memory settings" : "")+"." : "");
  const facts = [fact(title,line,source.name,url,"List checked "+fmtDate(date))];
  if (host) facts.push(fact("Host requirements", "The launcher uses another game as a host. " +
    (/crash.*lower-resource/i.test(notes) ? "A host with too little memory can cause crashes." :
      "Results can depend on the host. Check the listed setup before comparing results."),source.name,url,"",true));
  return { label:labels[row.state], playable:positive(row.state), builds:row.version && !listVersion ? [row.version] : [],
    fresh:!row.stale && source.status === 200 && recent(date,1,now), setup, facts,
    reason:fps && version ? `Players reported ${fps} FPS on game version ${version} under specific conditions.` :
      "The compatibility list identifies the game version and tested setup." };
}

export function playCatalog({ games, original, projects, pc, compat, evidence, now = Date.now() }) {
  const byGame = new Map(), byProject = new Map();
  const catalog = new Map(projects.map(p => [p.slug,p]));
  const today = new Date(now).toISOString().slice(0,10);
  const tables = compat.rows.map(row => ({ ...row, slug:matchGame(row.title,games) }));
  for (const game of games) {
    const { slug, releasedOn, switchLane } = game;
    const raw = original.get(slug);
    const upcoming = !releasedOn || releasedOn > today;
    const routes = [];
    const add = (key, platform, result) => {
      const project = catalog.get(key);
      if ((!project && !external[key]) || routes.some(r => r.key === key)) return;
      const [role, description] = roles[key] || [projectRole(project),projectSummary(project)];
      const unavailable = project && (project.archived || project.inactive || project.repoStatus);
      const repo = project && repository(project);
      const github = repo?.host === "github" && project.repositoryIdentity?.provider === "api.github.com" && !unavailable ?
        "https://github.com/"+repo.repo : null;
      const r = { slug, key, platform, role, description, project, github, name:project?.name || external[key].name,
        href:project ? "/projects/"+key+"/" : external[key].url, builds:[], ...result };
      if (unavailable) {
        r.fresh = false;
        r.held = true;
        r.label = "Project inactive";
      }
      if (r.fresh && !r.held) {
        const support = corroboration(r,evidence.signals || [],now);
        if (support.length) {
          r.converges = true;
          r.reason = "Players on separate sites report completing gameplay on build " + support[0].build + ".";
          if (!r.builds.length) r.builds = [support[0].build];
          for (const o of support) r.facts.push(fact("Build " + o.build,"A player reported completing gameplay on this build.",o.source,o.url,fmtDate(o.day)));
        }
        const signals = (evidence.signals || []).filter(o => o.slug === slug && o.key === key &&
          r.builds.includes(o.build) && recent(o.day,30,now) && o.url && o.issue);
        for (const o of signals.slice(0,2))
          r.facts.push(fact(o.mode === "multiplayer" ? "Multiplayer report" : "Community report",
            "One player reported trouble on build "+o.build+". This is an individual report.",o.source,o.url,fmtDate(o.day),true));
      }
      routes.push(r);
      if (project) {
        if (!byProject.has(key)) byProject.set(key,[]);
        byProject.get(key).push({ game, route:r });
      }
    };
    if (!upcoming) {
      const report = unique(pc.reports.filter(r => r.slug === slug && matchGame(r.title,games) === slug));
      if (report && report.latestAt.slice(0,10) >= releasedOn && Date.parse(report.latestAt) <= now)
        add("lichii","PC",lichiiRoute(report,evidence.samples?.[slug],pc,now));
      const wiki = unique((evidence.wiki?.rows || []).filter(r => r.slug === slug && (!r.date || r.date >= releasedOn)));
      if (wiki) {
        const setup = Boolean(wiki.build && /\d/.test(wiki.version));
        const facts = [fact([wiki.build && "Build "+wiki.build, /\d/.test(wiki.version) && "Game "+wiki.version].filter(Boolean).join(" · ") || "Wiki result",
          "The compatibility wiki rates this setup “"+labels[wiki.state]+"”.", "Eglantine wiki",wikiUrl,wiki.date ? fmtDate(wiki.date) : "Test date unknown")];
        if (wiki.notes) {
          const warning = /crash|hang|freez|glitch|slow|issue|black screen/i.test(wiki.notes);
          facts.push(fact(warning ? "Reported issues" : "Build notes",wiki.notes.replace(/\s*\(#[^)]+\)/g,""),"Wiki notes",wikiUrl,"",warning));
        }
        add("eglantine","PC",{ label:labels[wiki.state], playable:positive(wiki.state), facts, setup,
          builds:wiki.build ? [wiki.build] : [], fresh:!evidence.wiki.failed && recent(evidence.wiki.verifiedAt,1,now) && recent(wiki.date,90,now),
          reason:"The compatibility wiki identifies a playable game version and emulator build." });
      }
      for (const p of projects) {
        const readme = pc.readmes[p.slug];
        const claim = readme?.claims.find(c => c.slug === slug);
        if (!claim || !["emulation","recomp"].includes(p.kind) || p.repositoryIdentity?.id !== readme.id ||
            repository(p)?.repo !== readme.repo || readme.observedOn < releasedOn || p.archived || p.repoStatus) continue;
        const detail = fact("Developer assessment",claim.speed ?
          "The team reports full speed on most systems without specifying a tested build." :
          "The team reports “"+labels[claim.state]+"” without identifying a specific test build.",p.name+" README",readme.url,"Observed "+fmtDate(readme.observedOn));
        const existing = routes.find(r => r.key === p.slug);
        if (existing) {
          if (!readme.failed) existing.facts.push(detail);
        } else add(p.slug,"PC",{label:labels[claim.state],playable:positive(claim.state),fresh:!readme.failed,facts:[detail]});
      }
      const historical = projects.find(p => p.name === raw?.best?.project);
      if (historical && !routes.some(r => r.key === historical.slug)) {
        const held = needsPcReview(raw);
        const ref = raw.evidence.find(e => e.kind === "wiki" || e.kind === "report");
        if (ref) add(historical.slug,"PC",{label:held ? "Under review" : "Historical",held:true,fresh:false,
          facts:[fact("Earlier result",held ? "A community report still needs independent confirmation." :
            "An earlier record listed “"+labels[raw.state]+"” on build "+raw.best.build+". The latest table does not confirm this result.",
            ref.name,ref.url,fmtDate(ref.observedOn))]});
      }
      const native = evidence.native;
      if (slug === "mario-kart-world" && native?.versions && !native.retired) {
        const url = external["mkw-recomp"].url;
        const facts = [fact("Supported copies","You need your own game files."+(native.versions.length ?
          " The project lists versions "+native.versions.join(", ")+"." : ""),"Developer README",url,"Checked "+fmtDate(native.verifiedAt))];
        if (native.offline || native.amd) facts.push(fact("Known limits",[
          native.offline && "Online play is unavailable.",native.amd && "Some AMD drivers can hang."].filter(Boolean).join(" "),"Developer README",url,"",true));
        add("mkw-recomp","PC",{label:native.racing?"Races reported":"Experimental",fresh:!native.failed && recent(native.verifiedAt,1,now),facts});
      }
      const rows = tables.filter(row => row.slug === slug && row.state !== "unverified" &&
        !(row.lane === "switch1" && /switch 2 edition/i.test(game.name)));
      for (const row of rows) {
        const source = compat.sources.find(s => s.id === row.source);
        if (!source || rows.filter(other => other.source === row.source).length !== 1) continue;
        const p = catalog.get(row.source);
        if (p && "https://github.com/"+repository(p)?.repo !== source.repo) continue;
        add(row.source,"Switch 2",consoleRoute(row,source,compat,now));
      }
      if (/kaiHEN.*nx2-relink/i.test(switchLane.method)) {
        const ref = switchLane.evidence.find(e => e.id.startsWith("nx2-relink"));
        if (ref) add("nx2-relink","Switch 2",{label:labels[switchLane.state],playable:positive(switchLane.state),
          fresh:recent(ref.observedOn,90,now),facts:[fact("Recorded method",switchLane.summary,ref.name,ref.url,fmtDate(ref.observedOn))]});
      }
    }
    const lead = evidence.leads?.find(row => row.slug === slug && recent(row.day,30,now));
    if (lead && !upcoming && !routes.some(r => r.key === lead.key)) {
      add(lead.key,"Switch 2",{label:"Boot report",fresh:true,held:true,
        facts:[fact("Early result","One player reported a successful boot on an earlier version. That does not confirm normal gameplay or support for the update.",
          "Player discussion",lead.url,fmtDate(lead.day))]});
    }
    // Utilities and prerequisites deserve links, but never enter a play comparison.
    const related = [];
    function relate(key, label) {
      const p = catalog.get(key);
      if (!p || p.archived || p.repoStatus || upcoming) return;
      related.push({ key, label, name:p.name });
      if (!byProject.has(key)) byProject.set(key,[]);
      byProject.get(key).push({ game, route:{ key, label, fresh:true, builds:[], platform:"Related tool" } });
    }
    if (routes.some(r => r.key === "nx2-relink")) relate("kaihen","Homebrew environment");
    if (slug === "hollow-knight-silksong-nintendo-switch-2-edition") relate("silksync","Save synchronization");
    if (slug === "pokemon-pokopia") relate("pokopia-save-editor","Save editor");
    if (slug === "civilization-vii") relate("civswitchfs-kaihen","Homebrew entry point");
    const picks = recommend(routes,evidence.signals || [],now);
    const coverage = [];
    if (!recent(evidence.feeds?.reddit,3,now) || evidence.feeds?.degraded.includes("community")) coverage.push("Reddit");
    if (!recent(evidence.feeds?.forum,1,now) || (!evidence.feeds?.forumViaCollector && evidence.feeds?.degraded.includes("gbatempRss"))) coverage.push("GBAtemp");
    if (!evidence.feeds?.discord || evidence.feeds?.degraded.includes("discordMessages")) coverage.push("Discord");
    routes.sort((a,b) => a.platform.localeCompare(b.platform) ||
      Number(picks[b.platform] === b)-Number(picks[a.platform] === a) || a.name.localeCompare(b.name));
    byGame.set(slug,{routes,picks,upcoming,coverage,related});
  }
  return {byGame,byProject};
}
