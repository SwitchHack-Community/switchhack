import { spawn } from "node:child_process";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9333;
const BASE = "http://localhost:4173";
const OUT = new URL("./", import.meta.url).pathname;
const PROFILE = "/tmp/chrome-audit";

await mkdir(OUT, { recursive: true });
await rm(PROFILE, { recursive: true, force: true });

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "about:blank",
  ],
  { stdio: "ignore" }
);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let version = null;
for (let i = 0; i < 60; i += 1) {
  try {
    version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
    break;
  } catch (error) {
    await wait(250);
  }
}
if (!version) {
  chrome.kill();
  throw new Error("Chrome did not start");
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      } else if (message.method) {
        const handlers = this.listeners.get(message.method) || [];
        handlers.forEach((handler) => handler(message.params));
      }
    });
  }
  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(handler);
  }
  send(method, params = {}) {
    this.id += 1;
    const id = this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

const newTarget = async (url) => {
  const response = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
  return response.json();
};

const closeTarget = async (id) => {
  await fetch(`http://127.0.0.1:${PORT}/json/close/${id}`).catch(() => {});
};

const pages = [
  { path: "/", name: "home", sizes: [[390, 844], [768, 1024], [1440, 900]], full: true },
  { path: "/games/", name: "games", sizes: [[390, 844], [1440, 900]], full: false },
  { path: "/games/mario-kart-world/", name: "game", sizes: [[390, 844], [768, 1024], [1440, 900]], full: true },
  { path: "/projects/", name: "projects", sizes: [[390, 844], [768, 1024], [1440, 900]], full: true },
  { path: "/projects/kaihen/", name: "project", sizes: [[390, 844], [1440, 900]], full: true },
  { path: "/check/", name: "check", sizes: [[390, 844], [768, 1024], [1440, 900]], full: true },
  { path: "/bans/", name: "bans", sizes: [[390, 844]], full: false },
  { path: "/physical/", name: "physical", sizes: [[390, 844], [1440, 900]], full: false },
  { path: "/changelog/", name: "changelog", sizes: [[390, 844]], full: false },
  { path: "/method/", name: "method", sizes: [[390, 844]], full: false },
];

const results = [];

for (const page of pages) {
  for (const [width, height] of page.sizes) {
    const target = await newTarget("about:blank");
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("error", reject);
    });
    const cdp = new CDP(ws);

    const errors = [];
    cdp.on("Runtime.exceptionThrown", (params) => {
      errors.push(params.exceptionDetails?.text || "exception");
    });
    cdp.on("Runtime.consoleAPICalled", (params) => {
      if (params.type === "error") errors.push(params.args.map((arg) => arg.value || arg.description).join(" "));
    });
    cdp.on("Log.entryAdded", (params) => {
      if (params.entry.level === "error") errors.push(`${params.entry.text} ${params.entry.url || ""}`);
    });

    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 900,
      screenWidth: width,
      screenHeight: height,
    });

    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__auditErrors=[];addEventListener("error",e=>window.__auditErrors.push(String(e.message)));addEventListener("unhandledrejection",e=>window.__auditErrors.push(String(e.reason)));`,
    });

    const loaded = new Promise((resolve) => cdp.on("Page.loadEventFired", resolve));
    await cdp.send("Page.navigate", { url: `${BASE}${page.path}` });
    await Promise.race([loaded, wait(6000)]);
    await wait(900);

    const evaluation = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        await document.fonts.ready;
        const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), font: getComputedStyle(el).fontSize }; };
        const answer = rect('.answer-word');
        const h1 = rect('h1');
        const proof = rect('.proof-line');
        const action = rect('.action-row');
        const targets = [...document.querySelectorAll('a,button,summary,input,select')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
        const small = targets.filter(el => { const r = el.getBoundingClientRect(); return r.height < 40 || r.width < 24; }).slice(0, 12).map(el => (el.className || el.tagName) + ' ' + Math.round(el.getBoundingClientRect().width) + 'x' + Math.round(el.getBoundingClientRect().height));
        return JSON.stringify({
          viewport: [innerWidth, innerHeight],
          scrollWidth: document.documentElement.scrollWidth,
          bodyScroll: document.body.scrollWidth,
          answer, h1, proof, action,
          answerAbove: answer ? answer.bottom <= innerHeight : null,
          proofAbove: proof ? proof.bottom <= innerHeight : null,
          actionAbove: action ? action.bottom <= innerHeight : null,
          answerLarger: answer && h1 ? parseFloat(answer.font) > parseFloat(h1.font) : null,
          fonts: {
            display: document.fonts.check('700 64px "Space Grotesk"'),
            body: document.fonts.check('400 16px "Inter"'),
            mono: document.fonts.check('400 12px "IBM Plex Mono"')
          },
          smallTargets: small,
          jsErrors: window.__auditErrors || []
        });
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });

    const data = JSON.parse(evaluation.result.value);
    data.path = page.path;
    data.size = `${width}x${height}`;
    data.errors = errors;
    results.push(data);

    const shot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(join(OUT, `${page.name}-${width}x${height}.png`), Buffer.from(shot.data, "base64"));

    if (page.full) {
      const metrics = await cdp.send("Page.getLayoutMetrics");
      const content = metrics.cssContentSize || metrics.contentSize;
      const maxHeight = Math.min(content.height, 14000);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width,
        height: Math.min(height, 900),
        deviceScaleFactor: 1,
        mobile: width < 900,
        screenWidth: width,
        screenHeight: height,
      });
      const fullShot = await cdp.send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height: maxHeight, scale: 1 },
      });
      await writeFile(join(OUT, `${page.name}-${width}-full.png`), Buffer.from(fullShot.data, "base64"));
    }

    ws.close();
    await closeTarget(target.id);
  }
}

await writeFile(join(OUT, "audit.json"), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
chrome.kill();
