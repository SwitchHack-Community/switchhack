import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const DATA_DIR = join(ROOT, "data");
export const CACHE_DIR = join(ROOT, ".cache");
export const PREVIOUS_DIR = join(CACHE_DIR, "previous");
export const HTTP_CACHE_DIR = join(CACHE_DIR, "http");
export const REVIEW_FILE = join(CACHE_DIR, "review.json");

const UA = "SwitchHack/1.0 (+https://switchhack.com; data refresh)";
const DAY = 86400000;

export const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
export const todayIso = () => nowIso().slice(0, 10);

export const readJson = async (name, root = DATA_DIR) =>
  JSON.parse(await readFile(join(root, name.endsWith(".json") ? name : `${name}.json`), "utf8"));

export const writeJson = async (name, value, root = DATA_DIR) => {
  const file = join(root, name.endsWith(".json") ? name : `${name}.json`);
  await mkdir(join(file, ".."), { recursive: true });
  const next = file + "." + process.pid + ".tmp";
  try {
    await writeFile(next, JSON.stringify(value, null, 2) + "\n", "utf8");
    await rename(next, file);
  } finally {
    await rm(next, {force:true});
  }
};

const stripVolatile = (value, key = "") => {
  if (["updatedAt", "checkedAt", "builtAt", "lastVerified", "generated", "lastSuccess"].includes(key)) return undefined;
  if (Array.isArray(value)) return value.map((item) => stripVolatile(item));
  if (value && typeof value === "object") {
    const next = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      const cleaned = stripVolatile(childValue, childKey);
      if (cleaned !== undefined) next[childKey] = cleaned;
    }
    return next;
  }
  return value;
};

export const stableStringify = (value) => JSON.stringify(stripVolatile(value));

export const stableHash = (value) => createHash("sha256").update(stableStringify(value)).digest("hex");

export const writeJsonIfChanged = async (name, value) => {
  const file = join(DATA_DIR, name.endsWith(".json") ? name : `${name}.json`);
  let previous = null;
  try {
    previous = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    previous = null;
  }
  if (previous && stableHash(previous) === stableHash(value)) return false;
  await writeJson(name, value);
  return true;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const authHeaders = (url) => {
  const headers = {
    "user-agent": UA,
    accept: "application/json, text/plain, text/html, */*",
  };
  if (new URL(url).origin === "https://api.github.com" && process.env.GITHUB_TOKEN) {
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    headers["x-github-api-version"] = "2022-11-28";
  }
  return headers;
};

/**
 * Fetch text with a timeout, one retry on 429/5xx, and an optional on-disk cache.
 * The cache is a last-good fallback for CI, not a substitute for a fresh fetch.
 */
export const fetchText = async (url, options = {}) => {
  const {
    timeoutMs = 30000,
    retries = 1,
    cacheKey = null,
    ttlMs = 0,
    headers = {},
    method = "GET",
  } = options;

  const cacheFile = cacheKey ? join(HTTP_CACHE_DIR, `${cacheKey}.json`) : null;
  if (cacheFile && ttlMs > 0) {
    try {
      const cached = JSON.parse(await readFile(cacheFile, "utf8"));
      if (cached.url === url && cached.savedAt && Date.now() - Date.parse(cached.savedAt) < ttlMs && typeof cached.body === "string") {
        return { text: cached.body, status: cached.status || 200, fromCache: true, fetchedAt: cached.savedAt, url: cached.url || url };
      }
    } catch (error) {
      /* cache miss */
    }
  }

  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method,
        headers: { ...authHeaders(url), ...headers },
        redirect: "follow",
        signal: controller.signal,
      });
      const text = await response.text();
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error(`HTTP ${response.status} for ${url}`);
        if (attempt < retries) {
          await sleep(1500 * (attempt + 1));
          continue;
        }
      }
      if (cacheFile && response.ok) {
        await mkdir(HTTP_CACHE_DIR, { recursive: true });
        await writeFile(
          cacheFile,
          `${JSON.stringify({ url, status: response.status, savedAt: nowIso(), body: text })}\n`,
          "utf8"
        );
      }
      return { text, status: response.status, fromCache: false, url, response };
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(1500 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }

  if (cacheFile) {
    try {
      const cached = JSON.parse(await readFile(cacheFile, "utf8"));
      if (cached.url === url && typeof cached.body === "string") {
        return { text: cached.body, status: cached.status || 200, fromCache: true, stale: true, url: cached.url || url, error: lastError };
      }
    } catch (error) {
      /* no fallback */
    }
  }
  throw lastError || new Error(`Fetch failed: ${url}`);
};

export const fetchJson = async (url, options = {}) => {
  const result = await fetchText(url, options);
  try {
    return { ...result, json: JSON.parse(result.text) };
  } catch (error) {
    throw new Error(`Invalid JSON from ${url}: ${error.message}`);
  }
};

export const snapshotData = async () => {
  await mkdir(PREVIOUS_DIR, { recursive: true });
  for (const file of await readdir(DATA_DIR)) {
    if (file.endsWith(".json")) await cp(join(DATA_DIR, file), join(PREVIOUS_DIR, file));
  }
};

export const readPrevious = async (name) => {
  try {
    return await readJson(name, PREVIOUS_DIR);
  } catch (error) {
    return null;
  }
};

export const normalizeTitle = (value) =>
  String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*[-–—]\s*nintendo switch 2 edition.*$/i, "")
    .replace(/\s*\(switch 2\)\s*$/i, "")
    .replace(/\bnintendo switch 2 edition\b/gi, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const slugify = (value) =>
  String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");

const MONTHS = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

export const parseHumanDate = (value) => {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const exact = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (exact) return text;
  const match = text.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/);
  if (match) {
    const month = MONTHS[match[2].toLowerCase()];
    if (month === undefined) return null;
    return `${match[3]}-${String(month + 1).padStart(2, "0")}-${String(Number(match[1])).padStart(2, "0")}`;
  }
  const monthFirst = text.match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/);
  if (monthFirst) {
    const month = MONTHS[monthFirst[1].toLowerCase()];
    if (month === undefined) return null;
    return `${monthFirst[3]}-${String(month + 1).padStart(2, "0")}-${String(Number(monthFirst[2])).padStart(2, "0")}`;
  }
  return null;
};

export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

export const uniqueEvidence = (items) => {
  const seen = new Set();
  return (items || []).filter((item) => {
    if (!item || !item.url) return false;
    const key = `${item.tier}|${item.url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export const addEvidence = (evidence, entry) => {
  const list = Array.isArray(evidence) ? evidence.slice() : [];
  if (!list.some((item) => item.url === entry.url && item.tier === entry.tier)) list.push(entry);
  return uniqueEvidence(list);
};

export const writeReview = async (items) => {
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(REVIEW_FILE, `${JSON.stringify({ checkedAt: nowIso(), items }, null, 2)}\n`, "utf8");
};

export const logStep = (message) => {
  const stamp = new Date().toISOString().slice(11, 19);
  console.log(`[${stamp}] ${message}`);
};
