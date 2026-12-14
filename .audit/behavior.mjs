import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9334;
const BASE = "http://localhost:4173";
const PROFILE = "/tmp/chrome-behavior";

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
    "about:blank",
  ],
  { stdio: "ignore" }
);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let i = 0; i < 60; i += 1) {
  try {
    await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
    break;
  } catch (error) {
    await wait(250);
  }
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
        (this.listeners.get(message.method) || []).forEach((handler) => handler(message.params));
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

const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent("about:blank")}`, { method: "PUT" })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve);
  ws.addEventListener("error", reject);
});
const cdp = new CDP(ws);
const consoleErrors = [];
cdp.on("Runtime.exceptionThrown", (params) => consoleErrors.push(params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || "exception"));
cdp.on("Runtime.consoleAPICalled", (params) => {
  if (params.type === "error") consoleErrors.push(params.args.map((arg) => arg.value || arg.description).join(" "));
});

await cdp.send("Page.enable");
await cdp.send("Runtime.enable");
await cdp.send("Network.enable");
await cdp.send("Emulation.setDeviceMetricsOverride", {
  width: 390,
  height: 844,
  deviceScaleFactor: 1,
  mobile: true,
  screenWidth: 390,
  screenHeight: 844,
});

const goto = async (url, waitMs = 700) => {
  const loaded = new Promise((resolve) => cdp.on("Page.loadEventFired", resolve));
  await cdp.send("Page.navigate", { url: `${BASE}${url}` });
  await Promise.race([loaded, wait(5000)]);
  await wait(waitMs);
};

const evaluate = async (expression) => {
  const result = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
};

const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

/* Home hash and firmware switching */
await goto("/#fw=23.5.0", 1000);
let state = await evaluate(`JSON.stringify({
  hash: location.hash,
  pressed: [...document.querySelectorAll('[data-fw]')].find(b => b.getAttribute('aria-pressed') === 'true')?.dataset.fw,
  panels: [...document.querySelectorAll('[data-fw-group] [data-fw-panel]')].filter(p => !p.hidden).map(p => p.dataset.fwPanel)
})`);
state = JSON.parse(state);
check("home hash preselects 23.5.0", state.pressed === "23.5.0" && state.panels.includes("23.5.0"), JSON.stringify(state));

await evaluate(`document.querySelector('[data-fw="23.6.0"]').click()`);
await wait(250);
state = JSON.parse(
  await evaluate(`JSON.stringify({
    hash: location.hash,
    pressed: [...document.querySelectorAll('[data-fw]')].find(b => b.getAttribute('aria-pressed') === 'true')?.dataset.fw,
    panels: [...document.querySelectorAll('[data-fw-group] [data-fw-panel]')].filter(p => !p.hidden).map(p => p.dataset.fwPanel),
    pressedCount: document.querySelectorAll('[data-fw][aria-pressed="true"]').length
  })`)
);
check("home firmware click updates answer + hash", state.pressed === "23.6.0" && state.hash.includes("23.6.0") && state.panels.length === 1 && state.pressedCount === 1, JSON.stringify(state));

await goto("/#fw=not-sure", 700);
state = JSON.parse(
  await evaluate(`JSON.stringify({
    pressed: [...document.querySelectorAll('[data-fw]')].find(b => b.getAttribute('aria-pressed') === 'true')?.dataset.fw,
    steps: document.querySelectorAll('[data-fw-panel="not-sure"] .not-sure-steps li').length
  })`)
);
check("not-sure shows settings path", state.pressed === "not-sure" && state.steps >= 3, JSON.stringify(state));

/* Home search and keyboard */
await goto("/", 1200);
await evaluate(`(() => { const i = document.querySelector('[data-game-search]'); i.value = 'mario'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await wait(500);
state = JSON.parse(
  await evaluate(`JSON.stringify({
    count: document.querySelectorAll('[data-game-results] [role="option"]').length,
    text: document.querySelector('[data-game-results]')?.textContent.trim().slice(0, 120),
    status: document.querySelector('[data-search-status]')?.textContent
  })`)
);
check("home search finds a game with lanes", state.count >= 1 && /Mario/i.test(state.text) && /indexed|match/i.test(state.status), JSON.stringify(state));

await evaluate(`(() => { const i = document.querySelector('[data-game-search]'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); })()`);
await wait(150);
state = JSON.parse(
  await evaluate(`JSON.stringify({
    active: document.querySelector('[data-game-search]')?.getAttribute('aria-activedescendant'),
    expanded: document.querySelector('[data-game-search]')?.getAttribute('aria-expanded')
  })`)
);
check("home search supports ArrowDown", Boolean(state.active) && state.expanded === "true", JSON.stringify(state));

/* Check deep link */
await goto("/check/?fw=23.6.0", 900);
state = JSON.parse(
  await evaluate(`JSON.stringify({
    url: location.search,
    pressed: [...document.querySelectorAll('[data-fw]')].find(b => b.getAttribute('aria-pressed') === 'true')?.dataset.fw,
    panels: [...document.querySelectorAll('[data-fw-panel]')].filter(p => !p.hidden).map(p => p.dataset.fwPanel)
  })`)
);
check("check ?fw=23.6.0 preselects", state.pressed === "23.6.0" && state.panels.includes("23.6.0"), JSON.stringify(state));

await evaluate(`document.querySelector('[data-fw="23.5.0"]').click()`);
await wait(250);
state = JSON.parse(await evaluate(`JSON.stringify({ url: location.search, pressed: [...document.querySelectorAll('[data-fw]')].find(b => b.getAttribute('aria-pressed') === 'true')?.dataset.fw })`));
check("check click uses replaceState query", state.pressed === "23.5.0" && state.url.includes("fw=23.5.0"), JSON.stringify(state));

await evaluate(`document.querySelector('[data-start-over]').click()`);
await wait(250);
state = JSON.parse(await evaluate(`JSON.stringify({ url: location.search, pressed: [...document.querySelectorAll('[data-fw]')].find(b => b.getAttribute('aria-pressed') === 'true')?.dataset.fw })`));
check("check start over clears selection", state.pressed === "23.0.1" && !state.url.includes("fw="), JSON.stringify(state));

/* Games filters */
await goto("/games/?sw=partly&pc=playable", 900);
state = JSON.parse(
  await evaluate(`JSON.stringify({
    visible: [...document.querySelectorAll('[data-game-row]')].filter(r => !r.hidden).length,
    count: document.querySelector('[data-games-count]')?.textContent.replace(/\\s+/g, ' ').trim(),
    url: location.search,
    swPressed: document.querySelector('[data-filter="switch"][data-value="partly"]')?.getAttribute('aria-pressed'),
    pcPressed: document.querySelector('[data-filter="pc"][data-value="playable"]')?.getAttribute('aria-pressed')
  })`)
);
check("games filters survive a deep link", state.visible >= 1 && state.swPressed === "true" && state.pcPressed === "true" && state.url.includes("sw=partly"), JSON.stringify(state));

await evaluate(`(() => { const i = document.querySelector('[data-games-search]'); i.value = 'split'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await wait(250);
state = JSON.parse(await evaluate(`JSON.stringify({ visible: [...document.querySelectorAll('[data-game-row]')].filter(r => !r.hidden).length, count: document.querySelector('[data-games-count]')?.textContent.replace(/\\s+/g, ' ').trim() })`));
check("games search + filters combine", state.visible === 1, JSON.stringify(state));

await evaluate(`(() => { const i = document.querySelector('[data-games-search]'); i.value = 'zzzz'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await wait(250);
state = JSON.parse(await evaluate(`JSON.stringify({ empty: !document.querySelector('[data-games-empty]')?.hidden, rows: [...document.querySelectorAll('[data-game-row]')].filter(r => !r.hidden).length })`));
check("games empty state appears", state.empty === true && state.rows === 0, JSON.stringify(state));

await evaluate(`document.querySelector('[data-clear-games]').click()`);
await wait(250);
state = JSON.parse(await evaluate(`JSON.stringify({ rows: [...document.querySelectorAll('[data-game-row]')].filter(r => !r.hidden).length, url: location.search })`));
check("games clear filters restores all", state.rows >= 40, JSON.stringify(state));

await evaluate(`document.querySelector('[data-view="cards"]').click()`);
await wait(150);
state = JSON.parse(await evaluate(`JSON.stringify({ view: document.querySelector('[data-game-table]')?.dataset.view, url: location.search, pressed: document.querySelector('[data-view="cards"]')?.getAttribute('aria-pressed') })`));
check("games view toggle + URL", state.view === "cards" && state.url.includes("view=cards") && state.pressed === "true", JSON.stringify(state));

/* Projects */
await goto("/projects/?kind=cfw", 700);
state = JSON.parse(await evaluate(`JSON.stringify({ visible: [...document.querySelectorAll('[data-project-kind]')].filter(t => !t.hidden).length, empty: !document.querySelector('[data-projects-empty]')?.hidden, count: document.querySelector('[data-project-count]')?.textContent.replace(/\\s+/g, ' ').trim() })`));
check("projects kind filter and empty state", state.visible === 0 && state.empty === true && state.count.includes("0"), JSON.stringify(state));

await evaluate(`document.querySelector('[data-clear-projects]').click()`);
await wait(200);
state = JSON.parse(await evaluate(`JSON.stringify({ visible: [...document.querySelectorAll('[data-project-kind]')].filter(t => !t.hidden).length, url: location.search })`));
check("projects clear restores all", state.visible === 8, JSON.stringify(state));

/* Bans */
await goto("/bans/?code=2124", 700);
state = JSON.parse(await evaluate(`JSON.stringify({ visible: [...document.querySelectorAll('[data-ban-row]')].filter(r => !r.hidden).length, count: document.querySelector('[data-bans-count]')?.textContent.replace(/\\s+/g, ' ').trim() })`));
check("ban code prefix lookup", state.visible === 2, JSON.stringify(state));

await evaluate(`document.querySelector('[data-ban-filter="active"]').click()`);
await wait(200);
state = JSON.parse(await evaluate(`JSON.stringify({ visible: [...document.querySelectorAll('[data-ban-row]')].filter(r => !r.hidden).length, url: location.search })`));
check("ban filter combines with lookup", state.visible === 1 && state.url.includes("f=active") && state.url.includes("code=2124"), JSON.stringify(state));

await evaluate(`(() => { const i = document.querySelector('[data-ban-code]'); i.value = '9999'; document.querySelector('[data-ban-lookup]').requestSubmit(); })()`);
await wait(200);
state = JSON.parse(await evaluate(`JSON.stringify({ visible: [...document.querySelectorAll('[data-ban-row]')].filter(r => !r.hidden).length, empty: !document.querySelector('[data-bans-empty]')?.hidden, text: document.querySelector('[data-bans-empty-text]')?.textContent })`));
check("ban empty state for unknown code", state.visible === 0 && state.empty === true && /9999/.test(state.text), JSON.stringify(state));

/* Changelog */
await goto("/changelog/?type=firmware", 700);
state = JSON.parse(await evaluate(`JSON.stringify({ visible: [...document.querySelectorAll('[data-change-type]')].filter(i => !i.hidden).length, count: document.querySelector('[data-log-count]')?.textContent.replace(/\\s+/g, ' ').trim(), url: location.search })`));
check("changelog type filter", state.visible === 3 && state.count.includes("3") && state.url.includes("type=firmware"), JSON.stringify(state));

await evaluate(`document.querySelector('[data-log-filter="price"]').click()`);
await wait(200);
state = JSON.parse(await evaluate(`JSON.stringify({ visible: [...document.querySelectorAll('[data-change-type]')].filter(i => !i.hidden).length, url: location.search })`));
check("changelog filter updates", state.visible === 1 && state.url.includes("type=price"), JSON.stringify(state));

/* Physical index */
await goto("/physical/?format=key-card", 700);
state = JSON.parse(
  await evaluate(`JSON.stringify({
    visible: [...document.querySelectorAll('[data-physical-row]')].filter(r => !r.hidden).length,
    key: [...document.querySelectorAll('[data-physical-row]')].filter(r => r.dataset.physicalFormat === 'key-card').length,
    total: document.querySelectorAll('[data-physical-row]').length,
    url: location.search
  })`)
);
check("physical format filter", state.visible === state.key && state.visible > 100 && state.url.includes("format=key-card"), JSON.stringify(state));

await evaluate(`document.querySelector('[data-physical-filter="offline"][data-value="yes"]').click()`);
await wait(200);
state = JSON.parse(
  await evaluate(`JSON.stringify({
    visible: [...document.querySelectorAll('[data-physical-row]')].filter(r => !r.hidden).length,
    empty: !document.querySelector('[data-physical-empty]')?.hidden,
    url: location.search
  })`)
);
check("physical offline filter combines", state.visible === 0 && state.empty === true && state.url.includes("offline=yes"), JSON.stringify(state));

await evaluate(`document.querySelector('[data-clear-physical]').click()`);
await wait(200);
state = JSON.parse(
  await evaluate(`JSON.stringify({
    visible: [...document.querySelectorAll('[data-physical-row]')].filter(r => !r.hidden).length,
    total: document.querySelectorAll('[data-physical-row]').length
  })`)
);
check("physical clear restores all", state.visible === state.total && state.total > 100, JSON.stringify(state));

/* Theme persistence */
await goto("/", 800);
await evaluate(`document.querySelector('[data-theme-choice="light"]').click()`);
await wait(200);
state = JSON.parse(await evaluate(`JSON.stringify({ theme: document.documentElement.dataset.theme, pref: document.documentElement.dataset.themePref, stored: localStorage.getItem('s2s-theme'), colorScheme: document.documentElement.style.colorScheme })`));
check("theme switch persists light", state.theme === "light" && state.stored === "light", JSON.stringify(state));

await goto("/", 700);
state = JSON.parse(await evaluate(`JSON.stringify({ theme: document.documentElement.dataset.theme, pref: document.documentElement.dataset.themePref, stored: localStorage.getItem('s2s-theme') })`));
check("theme survives reload", state.theme === "light" && state.stored === "light", JSON.stringify(state));
await evaluate(`document.querySelector('[data-theme-choice="dark"]').click()`);
await wait(150);

/* Search fetch failure fallback */
await cdp.send("Network.setBlockedURLs", { urls: ["*data/games.json*"] });
await goto("/", 900);
await evaluate(`(() => { const i = document.querySelector('[data-game-search]'); i.value = 'mario'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await wait(900);
state = JSON.parse(
  await evaluate(`JSON.stringify({
    status: document.querySelector('[data-search-status]')?.textContent,
    chips: document.querySelectorAll('.popular-key').length,
    answer: document.querySelector('.answer-word')?.textContent.trim(),
    action: Boolean(document.querySelector('.action-row .button-primary'))
  })`)
);
check("failed index fetch keeps the answer + chips", /unavailable/i.test(state.status) && state.chips === 6 && state.answer === "PARTLY." && state.action, JSON.stringify(state));

check("no uncaught console errors", consoleErrors.length === 0, consoleErrors.join(" | "));

const failed = results.filter((result) => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} behavior checks passed.`);
ws.close();
chrome.kill();
process.exit(failed.length ? 1 : 0);
