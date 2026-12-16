import { readPcGames } from "../lib/pc-results.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { evaluate, withTab } from "../lib/browser.mjs";
import { ASSETS } from "../lib/paths.mjs";
import { fetchText, logStep, nowIso, readJson, writeJsonIfChanged } from "../lib/refresh-utils.mjs";
import { selectBuiltGames } from "../lib/selection.mjs";

/**
 * Box art → assets/games/<slug>.jpg + data/art.json
 *
 * Nintendo's store search is client-rendered, so the product URL is found in the
 * local Chrome. The product page itself is static HTML and carries the official
 * art URL on assets.nintendo.com, which is what gets downloaded and recorded.
 *
 * Runs automatically for every built game that has no local art yet, a few per
 * run, so a newly added title picks up art without anyone remembering to.
 */

const LIMIT = Number(process.env.ART_LIMIT || 6);
const PRODUCT_BASE = "https://www.nintendo.com/us/store/products/";
const SKIP = /amiibo|expansion|upgrade-pack|\bdlc\b|bundle|controller|\bcase\b|dock|headset|joy-con|pro-controller/i;

const slugify = (value) =>
  String(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const coreTitle = (name) =>
  name
    .replace(/\s*[-–—]\s*nintendo switch 2 edition.*$/i, "")
    .replace(/\s*nintendo switch 2 edition.*$/i, "")
    .replace(/\s*\(switch 2\)\s*$/i, "")
    .trim();

const searchProducts = async (name) => {
  const query = coreTitle(name);
  return withTab(
    `https://www.nintendo.com/us/search/?q=${encodeURIComponent(query)}`,
    async (send) => {
      const json = await evaluate(
        send,
        `[...new Set([...document.querySelectorAll('a[href*="/store/products/"]')].map((a) => a.href.split("?")[0]))].join("\\n")`,
        { timeout: 20000 }
      );
      return String(json || "").split("\n").filter(Boolean);
    },
    { launch: !process.env.CI, waitMs: 3500, timeoutMs: 30000 }
  );
};

const pickProduct = (name, urls) => {
  const tokens = [...new Set(slugify(coreTitle(name)).split("-").filter((token) => token.length > 2))];
  const score = (url) => {
    if (!url.includes("/store/products/")) return -1;
    if (SKIP.test(url.split("/store/products/")[1] || "")) return -1;
    const path = url.split("/store/products/")[1].replace(/\/$/, "");
    const pathTokens = path.split("-");
    let hits = 0;
    for (const token of tokens) if (pathTokens.includes(token)) hits += 1;
    const coverage = tokens.length ? hits / tokens.length : 0;
    // Every meaningful word of the title has to appear, or it is a different game.
    if (coverage < 0.75) return -1;
    const switch2 = path.endsWith("-switch-2") ? 0.4 : 0;
    return coverage * 2 + switch2 - path.length / 400;
  };
  const ranked = urls.map((url) => ({ url, score: score(url) })).filter((entry) => entry.score > 0.5);
  ranked.sort((a, b) => b.score - a.score);
  return ranked[0]?.url || null;
};

const artFromPage = async (url) => {
  const { text } = await fetchText(url, {
    timeoutMs: 20000,
    retries: 0,
    headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0 Safari/537.36" },
  });
  const match = text.match(/https:\/\/assets\.nintendo\.com\/image\/upload\/[^"'\s]+\/store\/software\/[^"'\s]+/);
  return match ? match[0].replace(/&amp;/g, "&") : null;
};

const download = async (url, file) => {
  const response = await fetch(url, { headers: { "user-agent": "S2Signal/1.0 (+https://switchhack.com)" } });
  if (!response.ok) throw new Error(`art HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 5000) throw new Error(`art too small (${bytes.length} bytes)`);
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, bytes);
  return bytes.length;
};

export const runArt = async () => {
  const [gamesDoc, featuredDoc, artDoc] = await Promise.all([
    readPcGames(),
    readJson("featured"),
    readJson("art").catch(() => ({ items: [] })),
  ]);
  const { games } = selectBuiltGames(gamesDoc, featuredDoc);
  const bySlug = new Map((artDoc.items || []).map((item) => [item.slug, item]));
  const review = [];
  const now = nowIso();
  let fetched = 0;

  for (const game of games) {
    if (fetched >= LIMIT) break;
    const existing = bySlug.get(game.slug);
    if (existing?.image) {
      try {
        await readFile(join(ASSETS, "..", existing.image.replace(/^\//, "")));
        continue;
      } catch (error) {
        /* file missing: refetch below */
      }
    }
    let productUrl = null;
    try {
      productUrl = pickProduct(game.name, await searchProducts(game.name));
    } catch (error) {
      logStep(`art: search failed for ${game.name} (${error.message})`);
    }
    if (!productUrl) continue;
    try {
      const remote = await artFromPage(productUrl);
      if (!remote) throw new Error("no art on product page");
      const image = `/assets/games/${game.slug}.jpg`;
      const bytes = await download(remote, join(ASSETS, "..", image.replace(/^\//, "")));
      bySlug.set(game.slug, { slug: game.slug, image, imageSource: remote, productUrl, fetchedAt: now });
      fetched += 1;
      logStep(`art: ${game.name} ← ${productUrl.split("/products/")[1] || productUrl} (${Math.round(bytes / 1024)} KB)`);
    } catch (error) {
      logStep(`art: ${game.name} failed (${error.message})`);
    }
  }

  const doc = {
    updatedAt: now,
    items: [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug)),
  };
  await writeJsonIfChanged("art", doc);

  const missing = games.filter((game) => !bySlug.get(game.slug)?.image).length;
  logStep(`art: ${fetched} fetched, ${doc.items.length} stored, ${missing} still missing`);
  if (missing && fetched === 0) {
    review.push({
      kind: "source",
      title: `${missing} game${missing === 1 ? "" : "s"} without box art`,
      detail: "Nintendo's search returned no usable product page. Add the art manually or check the title.",
      url: "https://www.nintendo.com/us/store/",
    });
  }
  return review;
};
