import { mkdir, readFile, rm, writeFile, cp, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { playCatalog, projectRole, projectSummary } from "./lib/play.mjs";
import { esc, fmtDate, fmtDateTime, layout, sha } from "./lib/ui.mjs";
import { trendingProject } from "./refresh/pulse.mjs";
import { applyPcResults } from "./lib/pc-results.mjs";
import { publicAnswer } from "./lib/answer.mjs";
import { loadScores } from "./refresh/scene-scores.mjs";
import { scoreMeter } from "./pages/score-meter.mjs";
import { readMeter } from "./lib/meter.mjs";
import { gamePage, gamesPage } from "./pages/games.mjs";
import { intelPage } from "./pages/intel.mjs";
import { homePage } from "./pages/home.mjs";
import { sourcesPage } from "./pages/sources.mjs";
import { methodPage } from "./pages/method.mjs";
import { headline, LABELS, shortName } from "./pages/parts.mjs";
import { projectPage, scenePage } from "./pages/scene.mjs";
import { needsPcReview, selectBuiltGames } from "./lib/selection.mjs";

/* `npm run dev` passes --preview to show the parts that are still waiting on a real link or number. */
const preview = process.argv.includes("--preview");

/* -------------------------------------------------------------------------
   Data
   ------------------------------------------------------------------------- */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = join(ROOT, "data");
/* A preview never touches dist/, which is what gets committed and published. */
const DIST = join(ROOT, preview ? ".preview" : "dist");
const ASSETS = join(ROOT, "assets");

/* Raw research. Never copied into the public build. */
const PRIVATE_DATA = new Set(["play-evidence.json", "pc-evidence.json", "community.json", "gbatemp.json", "gbatemp-snapshot.json", "discords.json", "discord-messages.json", "discord-channels.json", "community-snapshot.json", "pulse.json", "discoveries.json"]);
const PUBLIC_DATA = new Set([
  "art", "bans", "compat", "downloads", "featured", "firmware", "meter",
  "news", "physical", "projects", "readiness", "redirects", "refresh", "site", "source-health", "sources",
].map(key => key + ".json"));

const readJson = async (name) => JSON.parse(await readFile(join(DATA_DIR, `${name}.json`), "utf8"));
const [site, reviewedAnswer, firmwareDoc, projectsDoc, gamesDoc, bansDoc, changesDoc, sourcesDoc, featuredDoc, redirects, news, artDoc, pulse] = await Promise.all([
  ...["site", "answer", "firmware", "projects", "games", "bans", "changes", "sources", "featured", "redirects", "news"].map(readJson),
  readJson("art").catch(() => ({ items: [] })),
  readJson("pulse").catch(() => null),
]);
const original = new Map(gamesDoc.games.map(g => [g.slug,g.pcLane]));
const [pc, compat, evidence] = await Promise.all([readJson("pc-evidence"),readJson("compat"),readJson("play-evidence")]);
applyPcResults(gamesDoc, projectsDoc, pc);
const answer = publicAnswer(reviewedAnswer, firmwareDoc, projectsDoc);
const coverage = await readJson("refresh-health").catch(() => null);
const refreshedAt = await readJson("refresh").then(data => data.refreshedAt ?? null).catch(() => null);
const art = new Map((artDoc.items || []).map((item) => [item.slug, item]));

/* Daily download counts, kept by the refresh. Optional: the Scene page falls back without it. */
const downloads = await readJson("downloads").catch(() => null);

// Build from the same resolved game rows as the catalog. The comparison
// remains available in preview until the benchmark is selected for the site.
const { benchmark, scores } = await loadScores(coverage?.coverage, gamesDoc);
const useScores = preview || benchmark.display === "active";
const meter = useScores ? scoreMeter(scores) :
  readMeter(await readJson("meter"), firmwareDoc.releases, answer.checkedAt);

// Preserve historical community findings in the source records. A legacy
// auto-rating alone must not continue to serve as a tested PC result.
const heldGames = new Set();
for (const game of gamesDoc.games) {
  const lane = game.pcLane;
  if (!needsPcReview(lane)) continue;
  heldGames.add(game.slug);
  game.published = true;
  game.pcLane = {
    state:"unknown", pendingReview:true, best:{}, confidence:"unknown", reports:0,
    summary:"Community-reported result awaiting independent confirmation.", notes:"Community reports await independent confirmation.",
    evidence:[]
  };
}
const { featured, games: gamesSorted } = selectBuiltGames(gamesDoc, featuredDoc);
const builtSlugs = new Set(gamesSorted.map((game) => game.slug));
const readiness = await readJson("readiness");
const projectsSorted = projectsDoc.projects.map(project => ({ ...project, latest: project.upstream || project.latest, readiness: readiness[project.slug] })).sort(
  (a, b) => b.score - a.score || b.momentum.lastCommit.localeCompare(a.momentum.lastCommit) || a.name.localeCompare(b.name)
);
/* Changes to games outside the built list have no page to point at. */
const hasPage = ({ href = "" }) => !href.startsWith("/games/") || href === "/games/" || builtSlugs.has(href.split("/")[2]);
// Never turn raw social text into an RSS, JSON or homepage headline.
const changesSorted = changesDoc.entries
  .filter(entry => !(/ PC lane is now /.test(entry.title) && (
    entry.touches.some(t => heldGames.has(t.href.split("/")[2])) ||
    entry.evidence?.some(e => /^https:\/\/(?:www\.)?reddit\.com\//i.test(e.url)))))
  .filter(entry => entry.type !== "community" && !/^Community reports on |^Reddit signal /i.test(entry.title) && !/^Reddit signal /i.test(entry.diff))
  .filter((entry) => (entry.touches || []).every(hasPage))
  .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
const bansSorted = [...bansDoc.events].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

const epoch = process.env.SOURCE_DATE_EPOCH ? Number(process.env.SOURCE_DATE_EPOCH) * 1000 : Date.now();
const builtAt = new Date(epoch).toISOString().replace(/\.\d{3}Z$/, "Z");

/* -------------------------------------------------------------------------
   Styles and script
   ------------------------------------------------------------------------- */

const readCss = async (file) => (await readFile(join(ASSETS, "css", file), "utf8"))
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\s+/g, " ")
  .replace(/\s*([{};,])\s*/g, "$1")
  .replace(/;}/g, "}")
  .trim();
const css = await readCss("site.css");
const projectCss = await readCss("project.css");
const projectStyle = `/assets/css/project.${sha(projectCss)}.css`;
const gameCss = await readCss("game.css");
const gameStyle = `/assets/css/game.${sha(gameCss)}.css`;
const sourcesCss = await readCss("sources.css");
const sourcesStyle = `/assets/css/sources.${sha(sourcesCss)}.css`;
const js = await readFile(join(ASSETS, "js", "site.js"), "utf8");
const cssFile = `site.${sha(css)}.css`;
const jsFile = `site.${sha(js)}.js`;

// The topic may select an established project. Its headline, date and link
// must come from that record, never from unreviewed post text.
const observed = Date.parse(pulse?.sourceTimes?.community);
// Re-score the matching snapshot at build time too, including on a cold checkout.
const snapshot = await readJson("community-snapshot").catch(() => null);
const trending = snapshot?.collectedAt && snapshot.collectedAt === pulse?.sourceTimes?.community
  ? trendingProject(snapshot.posts, projectsDoc.projects, readiness, epoch)
  : pulse?.lead;
const selected = trending?.match?.type === "project" && projectsSorted.find(p => p.slug === trending.match.slug);
const age = Date.now() - observed;
const sampleAge = Date.now() - Date.parse(trending?.sample?.date);
const lead = selected && (!selected.discovered || selected.readiness?.reviewedOn) && !selected.repoStatus && !selected.archived &&
  (selected.website || selected.repoUrl) && age >= 0 && age <= 72 * 3600000 &&
  sampleAge >= 0 && sampleAge <= 30 * 86400000 && trending.mentions >= 2
  ? {name: selected.name, mentions: trending.mentions, match: trending.match,
     sample: {title: selected.name + " " + selected.latest.version + (selected.latest.prerelease ? " (preview)" : ""), date: selected.latest.publishedOn}}
  : null;

const favicon = await readFile(join(ROOT, "favicon.png"));
const faviconUrl = "/favicon.png?v=" + sha(favicon);

const health = await readJson("source-health");
const ctx = {
  readmes: pc.readmes,
  sourceChecks: new Map([...health.sources, ...(health.projectSources || [])].map(item => [item.url, item])),
  play: playCatalog({ games: gamesSorted, original, projects: projectsSorted, pc, compat, evidence, now:epoch }),
  faviconUrl,
  site,
  builtAt,
  answer,
  news,
  preview,
  firmware: firmwareDoc.releases,
  sources: sourcesDoc,
  gamesSorted,
  projectsSorted,
  changesSorted,
  downloads,
  meter,
  bansSorted,
  pulse: {lead, discord: pulse?.discord},
  imageFor: (game) => art.get(game.slug)?.image || featured.get(game.slug)?.image || `/assets/games/${game.slug}.svg`,
  icons: new Map((await readdir(join(ASSETS, "projects"))).sort().filter((file) => /\.(png|jpg)$/.test(file)).map((file) => [file.slice(0, -4), file])),
  cssFile,
  jsFile,
};

/* -------------------------------------------------------------------------
   Pages
   ------------------------------------------------------------------------- */

const itemList = (name, items) => ({
  "@context": "https://schema.org",
  "@type": "ItemList",
  name,
  numberOfItems: items.length,
  itemListElement: items.map(([label, path], index) => ({ "@type": "ListItem", position: index + 1, name: label, url: `${site.origin}${path}` })),
});

const pages = [
  {
    path: "/",
    title: "Is the Switch 2 hacked yet? | SwitchHack",
    description: `${LABELS[answer.state]}. ${answer.headline} Checked ${fmtDate(answer.checkedAt)}.`,
    body: homePage(ctx),
    jsonLd: { "@context": "https://schema.org", "@type": "WebSite", name: site.name, url: `${site.origin}/`, description: site.description },
  },
  {
    path: "/games/",
    title: "Which games work on a hacked Switch 2 and on PC? | SwitchHack",
    description: `Switch 2 and PC answers for ${gamesSorted.length} games, each with dated public sources.`,
    body: gamesPage(ctx),
    jsonLd: itemList("Switch 2 game compatibility", gamesSorted.map((game) => [game.name, `/games/${game.slug}/`])),
  },
  ...gamesSorted.map((game) => ({
    path: `/games/${game.slug}/`,
    title: `${shortName(game.name)} — Switch 2 and PC compatibility | SwitchHack`,
    description: `Compare ways to play ${shortName(game.name)} on Switch 2 and PC, with compatibility reports, tested versions and links to sources.`,
    stylesheet: gameStyle,
    body: gamePage(ctx, game),
    image: art.get(game.slug)?.image || featured.get(game.slug)?.image || `/assets/games/${game.slug}.svg`,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "VideoGame",
      name: game.name,
      datePublished: game.releasedOn,
      publisher: { "@type": "Organization", name: game.publisher },
      url: `${site.origin}/games/${game.slug}/`,
    },
  })),
  {
    path: "/projects/",
    title: "Switch 2 scene activity and project standings | SwitchHack",
    description: `What ${projectsSorted.length} public Switch 2 projects shipped lately, and how far each one gets.`,
    body: scenePage(ctx),
    jsonLd: itemList("Switch 2 scene projects", projectsSorted.map((project) => [project.name, `/projects/${project.slug}/`])),
  },
  ...projectsSorted.map((project) => ({
    path: `/projects/${project.slug}/`,
    title: `${project.name} — ${projectRole(project)} for Switch 2 | SwitchHack`,
    description: projectSummary(project),
    stylesheet: projectStyle,
    body: projectPage(ctx, project),
  })),
  {
    path: "/sources/",
    title: "Sources | SwitchHack",
    description: "Browse the projects, guides, compatibility data and community reports behind SwitchHack.",
    stylesheet: sourcesStyle,
    body: sourcesPage(ctx),
  },
  {
    path: "/intel/",
    title: "Switch 2 game cards and digital access | SwitchHack",
    description: "How to identify Switch 2 game-key cards, check download requirements and prepare for offline play.",
    body: intelPage(await readJson("physical")),
  },
  {
    path: "/method/",
    title: "How the answers are made | SwitchHack",
    description: "What the answers and scores mean, where they come from, and how to report a mistake.",
    body: methodPage(ctx),
  },
];

const notFound = layout(ctx, {
  path: "/404.html",
  title: "Page not found | SwitchHack",
  description: "This page doesn’t exist.",
  robots: "noindex",
  body: `<div class="wrap page lost"><h1>Page not found</h1><p class="intro">It may have moved when the site was rebuilt.</p><p><a class="btn" href="/">Go to the home page</a></p></div>`,
});

/* -------------------------------------------------------------------------
   Generated files
   ------------------------------------------------------------------------- */

const statusJson = {
  state: answer.state,
  label: answer.label,
  bestFirmware: answer.bestFirmware,
  headline: answer.headline,
  checkedAt: answer.checkedAt,
  refreshedAt,
  ...(useScores ? { scores: Object.fromEntries(scores.bars.map(b => [b.id, Number(b.points.toFixed(1))])) } : {}),
  revision: process.env.GITHUB_SHA || null,
  coverage,
  url: `${site.origin}/`,
  builtAt,
};

const BADGE_COLORS = { yes: "#4ade80", partly: "#fbbf4a", no: "#fb7195" };
const badgeSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="48" viewBox="0 0 250 48" role="img" aria-label="SwitchHack: ${esc(LABELS[answer.state])}. Best firmware ${esc(answer.bestFirmware)}.">
  <rect width="250" height="48" rx="12" fill="#0b0c12"/>
  <g font-family="Inter, system-ui, sans-serif">
    <text x="18" y="30" fill="#fff" font-size="17" font-weight="800">Switch<tspan fill="#7db0ff">Hack</tspan></text>
    <rect x="130" y="13" width="9" height="9" fill="${BADGE_COLORS[answer.state] || "#a7b0c0"}"/>
    <text x="145" y="22" fill="#fff" font-size="13" font-weight="700">${esc(LABELS[answer.state])}</text>
    <text x="130" y="37" fill="#a0a5b6" font-size="11">Best on ${esc(answer.bestFirmware)}</text>
  </g>
</svg>`;

const rssDate = (value) => {
  const date = new Date(`${value}T09:00:00Z`);
  return Number.isNaN(date.getTime()) ? new Date(builtAt).toUTCString() : date.toUTCString();
};

const feedItems = changesSorted
  .map((entry) => ({ entry, item: headline(entry) }))
  .filter(({ item }) => item)
  .slice(0, 30)
  .map(({ entry, item }) => {
    const link = item.href?.startsWith("/") ? `${site.origin}${item.href}` : `${site.origin}/#changes`;
    return `<item>
      <title>${esc(item.title)}</title>
      <link>${esc(link)}</link>
      <guid isPermaLink="false">${esc(`${site.origin}/#changes-${entry.date}-${entry.type}-${entry.title}`)}</guid>
      <pubDate>${rssDate(entry.date)}</pubDate>
      <category>${esc(entry.type)}</category>
      <description>${esc(item.detail || item.title)}</description>
    </item>`;
  })
  .join("\n    ");

const feedXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(site.name)} news</title>
    <link>${esc(`${site.origin}/#changes`)}</link>
    <description>${esc(site.description)}</description>
    <language>en</language>
    <lastBuildDate>${new Date(builtAt).toUTCString()}</lastBuildDate>
    <atom:link href="${esc(`${site.origin}/feed.xml`)}" rel="self" type="application/rss+xml"/>
    ${feedItems}
  </channel>
</rss>
`;

// Build time includes routine refreshes. Omit lastmod without a reliable per-page edit date.
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(({ path }) => `  <url><loc>${esc(`${site.origin}${path}`)}</loc></url>`).join("\n")}
</urlset>
`;

const robotsTxt = `User-agent: *
Allow: /

Sitemap: ${site.origin}/sitemap.xml
`;

/* Old addresses, plus pages for games that are no longer featured. */
const moved = [
  ...redirects.map((entry) => ({ from: entry.from, to: entry.to, label: entry.label || "This page moved." })),
  ...gamesDoc.games
    .filter((game) => !builtSlugs.has(game.slug))
    .map((game) => ({ from: `/games/${game.slug}/`, to: "/games/", label: `${game.name} has no page yet.` })),
];
const redirectPage = ({ to, label }) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,follow">
  <link rel="icon" href="${faviconUrl}" type="image/png">
  <meta http-equiv="refresh" content="0; url=${esc(to)}">
  <link rel="canonical" href="${esc(site.origin + to.split("#")[0])}">
  <title>Redirecting | ${esc(site.name)}</title>
  <style>body{font:16px/1.5 system-ui,sans-serif;background:#f7f7fb;color:#0d0e14;margin:0;display:grid;place-items:center;min-height:100vh}a{color:#2563eb}</style>
</head>
<body><p>${esc(label)} <a href="${esc(to)}">Continue</a></p></body>
</html>
`;

/* -------------------------------------------------------------------------
   Write dist/
   ------------------------------------------------------------------------- */

const write = async (route, content) => {
  const file = join(DIST, route.endsWith("/") ? `${route}index.html` : route);
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, typeof content === "string" && file.endsWith(".html") ? content.replace(/[ \t]+$/gm, "") : content, "utf8");
};

await rm(DIST, { recursive: true, force: true });

for (const entry of moved) await write(entry.from, redirectPage(entry));
for (const page of pages) await write(page.path, layout(ctx, page));
await write("/404.html", notFound);
await write(`/assets/css/${cssFile}`, css);
await write(sourcesStyle, sourcesCss);
await write(projectStyle, projectCss);
await write(gameStyle, gameCss);
await write(`/assets/js/${jsFile}`, js);
await write("/api/status.json", `${JSON.stringify(statusJson, null, 2)}\n`);
await write("/badge.svg", badgeSvg);
await write("/feed.xml", feedXml);
await write("/sitemap.xml", sitemapXml);
await write("/robots.txt", robotsTxt);
await write("/favicon.png", favicon);

/* Games without box art get a deterministic placeholder card rather than a broken image. */
const PALETTE = ["#1d2a4a", "#2a1d3f", "#1f3240", "#33251c", "#243026", "#2c2130"];
const initials = (name) =>
  name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
for (const game of gamesSorted) {
  if (art.get(game.slug)?.image || featured.get(game.slug)?.image) continue;
  const fill = PALETTE[[...game.slug].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % PALETTE.length];
  await write(
    `/assets/games/${game.slug}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360"><rect width="640" height="360" fill="${fill}"/><text x="320" y="196" fill="#fff" fill-opacity=".9" font-family="Inter, system-ui, sans-serif" font-size="96" font-weight="800" text-anchor="middle">${initials(game.name)}</text></svg>`
  );
}

const copy = (from, to, keep) => cp(from, to, { recursive: true, filter: (path) => keep(path.split("/").at(-1)) });
for (const folder of ["fonts", "games", "hero", "projects", "rooms"]) {
  await copy(join(ASSETS, folder), join(DIST, "assets", folder), (name) => !name.endsWith(".md") && !name.startsWith("."));
}
await cp(join(ASSETS, "og.png"), join(DIST, "og.png"));
await copy(DATA_DIR, join(DIST, "data"), name => name === "data" || (PUBLIC_DATA.has(name) && !PRIVATE_DATA.has(name)));
await write("/data/answer.json", JSON.stringify(answer, null, 2) + "\n");
if (useScores) await write("/api/scene-scores.json", JSON.stringify(scores) + "\n");
await write("/data/games.json", JSON.stringify(gamesDoc, null, 2) + "\n");
await write("/data/changes.json", JSON.stringify({updatedAt: changesDoc.updatedAt, entries:changesSorted}, null, 2) + "\n");

console.log(`SwitchHack built at ${fmtDateTime(builtAt)}${preview ? " (preview)" : ""}`);
console.log(`  ${pages.length} pages, ${moved.length} redirects, CSS ${(Buffer.byteLength(css) / 1024).toFixed(1)} KB, JS ${(Buffer.byteLength(js) / 1024).toFixed(1)} KB`);
