import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { DATA_DIR, ROOT, fetchText, logStep, nowIso } from "./lib/refresh-utils.mjs";

/**
 * Source provenance audit.
 *
 * Answers "where does the data come from?" with evidence rather than intent:
 *   1. every evidence entry already stored in data/*.json — the sources the
 *      published claims actually cite;
 *   2. every https:// endpoint named in scripts/ — the sources the pipeline
 *      knows how to read, including ones that produce no rows yet;
 *   3. the hand-maintained registry in data/sources.json;
 *   4. a live probe of each endpoint, so gated sources are visible.
 *
 * Writes data/source-audit.json and prints a markdown table.
 * Run: npm run audit:sources
 */

const UA = "SwitchHack/1.0 (+https://switchhack.com; source audit)";

const walkJson = async (dir) => {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const file = join(dir, entry.name);
    try {
      out.push({ file: entry.name, json: JSON.parse(await readFile(file, "utf8")) });
    } catch (error) {
      out.push({ file: entry.name, json: null, error: error.message });
    }
  }
  return out;
};

const walkCode = async (dir) => {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      out.push(...(await walkCode(path)));
    } else if (entry.name.endsWith(".mjs")) {
      out.push({ path: relative(ROOT, path), text: await readFile(path, "utf8") });
    }
  }
  return out;
};

const collectEvidence = (node, trail, sink) => {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((item, index) => collectEvidence(item, `${trail}[${index}]`, sink));
    return;
  }
  if (typeof node.url === "string" && node.url.startsWith("https://") && typeof node.tier === "number") {
    sink.push({
      url: node.url,
      tier: node.tier,
      name: String(node.name || ""),
      kind: String(node.kind || ""),
      observedOn: String(node.observedOn || ""),
      where: trail,
    });
  }
  for (const [key, value] of Object.entries(node)) {
    if (value && typeof value === "object") collectEvidence(value, `${trail}.${key}`, sink);
  }
};

const hostOf = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch (error) {
    return "invalid";
  }
};

const CODE_URL_RE = /https:\/\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+/g;

const SKIP_HOSTS = new Set(["schema.org", "switchhack.com", "s2signal.example", "example.com", "localhost", "127.0.0.1"]);

/** Collapse template-literal fragments and per-release tag URLs onto one source. */
const canonical = (url) => {
  let next = url.replace(/[.,;)`"']+$/, "");
  if (next.includes("${") || next.endsWith("/$") || next.endsWith("$")) return null;
  next = next.replace(/\/releases\/(tag|latest)\/[^/]+$/, "/releases");
  if (/^https:\/\/github\.com\/[^/]+\/[^/]+\/releases$/.test(next)) return next;
  if (/^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(next)) return next;
  next = next.replace(/^https:\/\/www\.reddit\.com\/r\/[^/]+\/comments\/[^/]+\/?$/, "https://www.reddit.com/r/switch2hacks/");
  next = next.replace(/\/$/, "");
  return next;
};

const probe = async (url) => {
  const started = Date.now();
  try {
    const { text, status } = await fetchText(url, {
      timeoutMs: 15000,
      retries: 0,
      headers: { "user-agent": UA, accept: "application/json, text/plain, text/html, */*" },
    });
    const bytes = Buffer.byteLength(text, "utf8");
    const challenge = /network security|just a moment|cf-browser-verification|enable javascript/i.test(text.slice(0, 4000));
    return {
      status,
      ms: Date.now() - started,
      bytes,
      gated: status === 403 || status === 429 || (status === 200 && challenge),
      contentType: /^\s*[{[]/.test(text) ? "json" : /^\s*</.test(text) ? "html" : "text",
    };
  } catch (error) {
    return { status: 0, ms: Date.now() - started, bytes: 0, gated: false, error: error.message.slice(0, 120) };
  }
};

const main = async () => {
  const files = await walkJson(DATA_DIR);
  const registry = files.find((item) => item.file === "sources.json")?.json?.registry || [];

  const evidence = [];
  const perFile = {};
  for (const { file, json } of files) {
    if (!json) continue;
    const sink = [];
    collectEvidence(json, file.replace(/\.json$/, ""), sink);
    evidence.push(...sink);
    perFile[file] = {
      evidence: sink.length,
      newest: sink.map((item) => item.observedOn).filter(Boolean).sort().at(-1) || null,
      oldest: sink.map((item) => item.observedOn).filter(Boolean).sort()[0] || null,
    };
  }

  const byUrl = new Map();
  for (const item of evidence) {
    const key = item.url;
    const entry =
      byUrl.get(key) ||
      { url: key, host: hostOf(key), tier: item.tier, name: item.name, kinds: new Set(), cites: 0, files: new Set(), newest: null };
    entry.tier = Math.min(entry.tier, item.tier);
    entry.kinds.add(item.kind);
    entry.cites += 1;
    entry.files.add(item.where.split(".")[0]);
    if (item.observedOn && (!entry.newest || item.observedOn > entry.newest)) entry.newest = item.observedOn;
    byUrl.set(key, entry);
  }

  const codeUrls = new Map();
  for (const file of await walkCode(join(ROOT, "scripts"))) {
    for (const match of file.text.matchAll(CODE_URL_RE)) {
      const raw = match[0].replace(/[.,;)`"']+$/, "");
      if (!/^https:\/\/[^/]+\.[a-z]/i.test(raw)) continue;
      const url = canonical(raw);
      if (!url || SKIP_HOSTS.has(hostOf(url))) continue;
      if (/^https:\/\/api\.github\.com$|^https:\/\/gitlab\.com\/api\/v4$/.test(url)) continue;
      const set = codeUrls.get(url) || new Set();
      set.add(file.path);
      codeUrls.set(url, set);
    }
  }

  const registryUrls = new Set(registry.map((item) => canonical(item.url)).filter(Boolean));
  const citedUrls = new Map();
  for (const [url, entry] of byUrl) {
    const key = canonical(url);
    if (!key) continue;
    const merged = citedUrls.get(key) || { ...entry, cites: 0, files: new Set(), anchors: new Set() };
    merged.cites += entry.cites;
    merged.anchors.add(url);
    entry.files.forEach((file) => merged.files.add(file));
    merged.tier = Math.min(merged.tier, entry.tier);
    if (entry.newest && (!merged.newest || entry.newest > merged.newest)) merged.newest = entry.newest;
    citedUrls.set(key, merged);
  }
  const allUrls = [...new Set([...registryUrls, ...codeUrls.keys(), ...citedUrls.keys()])].sort();

  logStep(`audit: probing ${allUrls.length} endpoints (${byUrl.size} cited in data, ${codeUrls.size} named in code)`);
  const probes = new Map();
  for (const url of allUrls) {
    probes.set(url, await probe(url));
    logStep(`  ${String(probes.get(url).status || "ERR").padEnd(3)} ${hostOf(url).padEnd(34)} ${url.slice(0, 90)}`);
  }

  const sources = allUrls.map((url) => {
    const cited = citedUrls.get(url);
    const result = probes.get(url) || {};
    return {
      url,
      host: hostOf(url),
      tier: cited ? cited.tier : registry.find((item) => item.url === url)?.tier ?? null,
      name: cited?.name || registry.find((item) => item.url === url)?.name || null,
      cited: cited?.cites || 0,
      usedBy: [...(cited?.files || [])].sort(),
      newest: cited?.newest || null,
      inRegistry: registryUrls.has(url),
      inCode: codeUrls.has(url),
      inData: Boolean(cited),
      status: result.status ?? 0,
      gated: Boolean(result.gated),
      paused: result.status === 429,
      ms: result.ms ?? null,
      bytes: result.bytes ?? null,
      error: result.error || null,
    };
  });

  const summary = {
    endpoints: sources.length,
    cited: sources.filter((item) => item.cited > 0).length,
    citedAndLive: sources.filter((item) => item.cited > 0 && item.status > 0 && item.status < 400 && !item.gated).length,
    gated: sources.filter((item) => item.gated).length,
    failing: sources.filter((item) => !item.status || item.status >= 500).length,
    notInRegistry: sources.filter((item) => item.cited > 0 && !item.inRegistry).length,
  };

  const doc = {
    generatedAt: nowIso(),
    method: "Evidence entries read from data/*.json, endpoints scanned in scripts/, registry from data/sources.json, then probed live.",
    summary,
    perFile,
    sources,
  };

  await writeFile(join(DATA_DIR, "source-audit.json"), `${JSON.stringify(doc, null, 2)}\n`, "utf8");

  const pad = (value, width) => String(value ?? "").padEnd(width);
  console.log("\nSwitchHack source audit");
  console.log(
    `  ${summary.endpoints} endpoints · ${summary.cited} cited · ${summary.citedAndLive} cited + live · ${summary.gated} gated · ${summary.failing} failing · ${summary.notInRegistry} cited but not in sources.json\n`
  );
  console.log(`| Source | Host | Tier | Cites | Status | Newest | In code | In registry |`);
  console.log(`|---|---|---:|---:|---|---|---|---|`);
  for (const item of sources.sort((a, b) => b.cited - a.cited || a.host.localeCompare(b.host))) {
    const status = item.status ? `${item.status}${item.gated ? " gated" : ""}` : "ERR";
    console.log(
      `| ${pad(item.name || item.url.slice(0, 46), 46)} | ${pad(item.host, 28)} | ${item.tier ?? "—"} | ${item.cited} | ${status} | ${item.newest || "—"} | ${item.inCode ? "yes" : "no"} | ${item.inRegistry ? "yes" : "no"} |`
    );
  }

  const gaps = sources.filter((item) => item.inCode && !item.inData);
  if (gaps.length) {
    console.log("\nNamed in code but producing no cited rows yet:");
    for (const item of gaps) console.log(`  · ${item.host} ${item.url}`);
  }

  if (process.argv.includes("--check") && summary.failing > 0) {
    console.error(`\nSource audit failed: ${summary.failing} cited or registered endpoint(s) returned no response or 5xx.`);
    process.exitCode = 1;
  }
};

await main();
