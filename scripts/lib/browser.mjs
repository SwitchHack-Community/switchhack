import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CACHE_DIR, ROOT, logStep } from "./refresh-utils.mjs";

/**
 * A tiny Chrome DevTools Protocol client.
 *
 * Reddit and GBAtemp both answer a plain Node fetch with a bot challenge, but
 * they answer a real browser normally. This drives a local Chrome over CDP so the
 * pipeline can read them with the user's cookies, no OAuth app and no API key.
 *
 * Chrome runs with a dedicated profile at .cache/chrome so a one-time sign-in
 * survives restarts. If Chrome is not running, `ensureBrowser()` starts it.
 *
 * Requires Node 22+ (global WebSocket).
 */

const PORT = process.env.CHROME_DEBUG_PORT || "9222";
const ENDPOINT = process.env.CHROME_DEBUG_URL || `http://127.0.0.1:${PORT}`;
const PROFILE = join(CACHE_DIR, "chrome");

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const browserEndpoint = () => ENDPOINT;

export const browserAvailable = async () => {
  try {
    const response = await fetch(`${ENDPOINT}/json/version`, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch (error) {
    return false;
  }
};

export const ensureBrowser = async ({ launch = true } = {}) => {
  if (await browserAvailable()) return true;
  if (!launch) return false;
  const binary = CHROME_CANDIDATES.find((path) => existsSync(path));
  if (!binary) {
    logStep("browser: no Chrome binary found (set CHROME_PATH)");
    return false;
  }
  logStep(`browser: starting ${binary} with profile ${PROFILE}`);
  const child = spawn(
    binary,
    [
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      "--no-first-run",
      "--no-default-browser-check",
      ...(process.env.CI ? ["--headless=new", "--disable-gpu"] : []),
      "--disable-features=Translate",
      "about:blank",
    ],
    { detached: true, stdio: "ignore", cwd: ROOT }
  );
  child.unref();
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await sleep(500);
    if (await browserAvailable()) return true;
  }
  return false;
};

export const openTab = async (url) => {
  const response = await fetch(`${ENDPOINT}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
  if (!response.ok) throw new Error(`CDP new tab HTTP ${response.status}`);
  return response.json();
};

export const closeTab = async (id) => {
  try {
    await fetch(`${ENDPOINT}/json/close/${id}`);
  } catch (error) {
    /* tab may already be gone */
  }
};

export const connect = (wsUrl) =>
  new Promise((resolve, reject) => {
    if (typeof WebSocket === "undefined") {
      reject(new Error("Node 22+ is required for the browser transport (global WebSocket)"));
      return;
    }
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let nextId = 0;
    const send = (method, params = {}) =>
      new Promise((done) => {
        const id = ++nextId;
        pending.set(id, done);
        ws.send(JSON.stringify({ id, method, params }));
      });
    ws.onmessage = (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch (error) {
        return;
      }
      if (message.id && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
      }
    };
    ws.onerror = () => reject(new Error("CDP socket error"));
    ws.onopen = () => resolve({ ws, send });
  });

export const loadCookies = () => {
  const raw = process.env.S2_COOKIES;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return (Array.isArray(parsed) ? parsed : parsed.cookies || [])
      .filter((cookie) => cookie && cookie.name && cookie.domain)
      .map((cookie) => ({
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain,
        path: cookie.path || "/",
        secure: Boolean(cookie.secure),
        httpOnly: Boolean(cookie.httpOnly),
        ...(cookie.sameSite ? { sameSite: cookie.sameSite } : {}),
        ...(Number.isFinite(cookie.expires) && cookie.expires > 0 ? { expires: cookie.expires } : {}),
      }));
  } catch (error) {
    return [];
  }
};

/** Run a function against a temporary tab. Always closes the tab. */
export const withTab = async (url, run, options = {}) => {
  const { waitMs = 2500, timeoutMs = 30000 } = options;
  const tab = await openTab("about:blank");
  const { ws, send } = await connect(tab.webSocketDebuggerUrl);
  try {
    await send("Runtime.enable");
    await send("Page.enable").catch(() => {});
    const cookies = loadCookies();
    if (cookies.length) {
      await send("Network.enable").catch(() => {});
      await send("Network.setCookies", { cookies }).catch(() => {});
    }
    if (url && url !== "about:blank") await send("Page.navigate", { url });
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const state = await send("Runtime.evaluate", {
        expression: "document.readyState + '|' + location.href",
        returnByValue: true,
      });
      const value = String(state.result?.result?.value || "");
      if (value.startsWith("complete|") && !value.endsWith("about:blank")) break;
      await sleep(400);
    }
    await sleep(waitMs);
    return await run(send, tab);
  } finally {
    ws.close();
    await closeTab(tab.id);
  }
};

export const evaluate = async (send, expression, options = {}) => {
  const response = await send("Runtime.evaluate", {
    expression,
    awaitPromise: options.awaitPromise !== false,
    returnByValue: true,
    timeout: options.timeout || 30000,
  });
  if (response.result?.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.text || "CDP evaluate failed");
  }
  return response.result?.result?.value;
};

/** Load a URL in a real browser tab and return the rendered HTML. */
export const fetchHtml = async (url, options = {}) => {
  if (!(await ensureBrowser({ launch: options.launch }))) throw new Error("browser not available");
  return withTab(url, (send) => evaluate(send, "document.documentElement.outerHTML"), options);
};

/** Load an origin in a tab, then read a same-origin JSON path with the session cookies. */
export const fetchJsonInPage = async (originUrl, jsonPath, options = {}) => {
  if (!(await ensureBrowser({ launch: options.launch }))) throw new Error("browser not available");
  return withTab(
    originUrl,
    async (send) => {
      const text = await evaluate(
        send,
        `(async () => {
          const response = await fetch(${JSON.stringify(jsonPath)}, { credentials: "include", headers: { accept: "application/json" } });
          const body = await response.text();
          if (!response.ok) throw new Error("HTTP " + response.status + " :: " + body.slice(0, 160));
          return body;
        })()`,
        { timeout: 45000 }
      );
      return JSON.parse(text);
    },
    options
  );
};

/**
 * Fetch many same-origin paths inside one tab. Cheaper than a tab per request,
 * which matters when enriching a batch of threads with bodies and comments.
 */
export const fetchAllInPage = async (originUrl, paths, options = {}) => {
  if (!(await ensureBrowser({ launch: options.launch }))) throw new Error("browser not available");
  return withTab(
    originUrl,
    async (send) => {
      const json = await evaluate(
        send,
        `(async () => {
          const results = [];
          const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          for (const path of ${JSON.stringify(paths)}) {
            try {
              const response = await fetch(path, { credentials: "include", headers: { accept: "application/json" } });
              results.push({ path, status: response.status, body: await response.text() });
            } catch (error) {
              results.push({ path, status: 0, body: String(error) });
            }
            await delay(${options.delayMs ?? 250});
          }
          return JSON.stringify(results);
        })()`,
        { timeout: options.timeoutMs || 120000 }
      );
      return JSON.parse(json);
    },
    options
  );
};
