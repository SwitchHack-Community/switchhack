import { access, readFile, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { checkIndexing } from "./lib/indexing.mjs";
import { fetchText, logStep } from "./lib/refresh-utils.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(ROOT, "dist");
const checkExternal = process.argv.includes("--external");
const site = JSON.parse(await readFile(join(ROOT, "data", "site.json"), "utf8"));
const origin = String(site.origin || "").replace(/\/$/, "");

const walk = async (dir) => {
  const output = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) output.push(...(await walk(path)));
    else output.push(path);
  }
  return output;
};

const exists = async (path) => {
  try {
    await access(path);
    return true;
  } catch (error) {
    return false;
  }
};

const routeFile = (route) => {
  const clean = route.split("#")[0].split("?")[0];
  if (!clean || clean === "/") return join(DIST, "index.html");
  if (clean.endsWith("/")) return join(DIST, clean.slice(1), "index.html");
  if (/\.[a-z0-9]+$/i.test(clean)) return join(DIST, clean.slice(1));
  return join(DIST, clean.slice(1), "index.html");
};

const main = async () => {
  const files = (await walk(DIST)).filter((file) => file.endsWith(".html"));
  const internal = new Set();
  const external = new Set();
  const broken = [];
  const documents = new Map();

  for (const file of files) {
    const html = await readFile(file, "utf8");
    const route = "/" + relative(DIST, file).split(sep).join("/");
    documents.set(route.replace(/\/index\.html$/, "/"), html);
    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const href = match[1];
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("data:")) continue;
      if (href.startsWith("http")) {
        if (origin && href.startsWith(origin)) {
          internal.add(href.slice(origin.length) || "/");
        } else {
          external.add(href);
        }
        continue;
      }
      if (!href.startsWith("/")) continue;
      internal.add(href.split("#")[0]);
    }
  }

  for (const href of internal) {
    const target = routeFile(href);
    if (!(await exists(target))) broken.push({ href, file: relative(ROOT, target) });
  }

  logStep(`links: ${internal.size} internal, ${external.size} external, ${broken.length} broken internal`);
  if (broken.length) {
    for (const item of broken.slice(0, 40)) console.error(`  ✗ ${item.href} → ${item.file}`);
    process.exitCode = 1;
  }

  const indexing = checkIndexing(origin, documents, await readFile(join(DIST, "sitemap.xml"), "utf8"));
  if (indexing.length) {
    for (const issue of indexing) console.error(issue);
    process.exitCode = 1;
  }

  if (checkExternal) {
    const urls = [...external];
    let failed = 0;
    for (const url of urls) {
      try {
        const { status } = await fetchText(url, { timeoutMs: 15000, retries: 0 });
        if (status >= 400 && status !== 403 && status !== 429) {
          failed += 1;
          console.error(`  ✗ external ${status}: ${url}`);
        }
      } catch (error) {
        failed += 1;
        console.error(`  ✗ external error: ${url} (${error.message})`);
      }
    }
    logStep(`links: external check ${urls.length - failed}/${urls.length} reachable`);
  }
};

await main();
