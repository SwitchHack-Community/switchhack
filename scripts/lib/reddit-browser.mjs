import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readlink, realpath } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { connect, evaluate, loadCookies } from "./browser.mjs";
import { CACHE_DIR } from "./refresh-utils.mjs";

// Never use /json/new, focus a window, or attach to an arbitrary debug port.
// An existing Mac session must own both the dedicated profile and its listener.
async function existing(profile) {
  const lock = await readlink(join(profile, "SingletonLock")).catch(e => {
    if (e.code !== "ENOENT") throw e;
    return null;
  });
  if (!lock) return null;
  const pid = lock.match(/-(\d+)$/)?.[1];
  if (!pid || process.platform !== "darwin") throw Error("Collector profile in use");
  try { process.kill(Number(pid), 0); } catch (error) {
    if (error.code === "ESRCH") return null;
    throw error;
  }
  const options = { encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"] };
  const command = execFileSync("/bin/ps", ["-ww", "-p", pid, "-o", "command="], options).trimEnd() + " ";
  if (!command.includes("--user-data-dir=" + profile + " ") || !command.includes("--remote-debugging-port=9222"))
    throw Error("Collector profile owner mismatch");
  execFileSync("/usr/sbin/lsof", ["-nP", "-a", "-p", pid, "-iTCP:9222", "-sTCP:LISTEN"], options);
  return { base: "http://127.0.0.1:9222", owner: command.includes("--no-startup-window ") ? pid : null };
}

function deadline(promise, ms = 15000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error("Background browser timed out")), ms);
  })]).finally(() => clearTimeout(timer));
}

async function closeIdle(base) {
  const get = path => fetch(base + "/json/" + path, { signal: AbortSignal.timeout(3000), redirect: "error" }).then(r => r.json());
  if ((await get("list")).some(t => t.type === "page")) return false;
  const browser = await deadline(connect((await get("version")).webSocketDebuggerUrl));
  try {
    await deadline(browser.send("Browser.close"), 2000);
    return true;
  } finally {
    browser.ws.close();
  }
}

export async function startRedditBrowser(profilePath = join(CACHE_DIR, "chrome")) {
  await mkdir(profilePath, { recursive: true, mode: 0o700 });
  const profile = await realpath(profilePath);
  let { base, owner } = await existing(profile) || {};
  // A long-idle, windowless Mac process can lose its last debug target.
  // Recycle only this collector's idle process. Never close a user's tabs.
  if (owner && await closeIdle(base)) {
    for (let i = 0; i < 40 && await existing(profile).catch(() => true); i++) await sleep(100);
    base = null;
  }
  // A Mac collector can run as an application with no startup window.
  // macOS -g and -j additionally request no activation and a hidden app.
  // If launch fails, do not fall through to desktop Chrome.
  if (process.platform === "darwin" && !base) {
    if (await fetch("http://127.0.0.1:9222/json/version", { signal: AbortSignal.timeout(1000) })
      .then(() => true).catch(() => false)) throw Error("Collector port in use");
    execFileSync("/usr/bin/open", ["-gnj", "-a", "/Applications/Google Chrome.app", "--args",
      "--no-startup-window", "--no-default-browser-check", "--no-first-run", "--remote-debugging-port=9222",
      "--user-data-dir=" + profile, "--disable-notifications", "--mute-audio", "--hide-crash-restore-bubble"],
      { timeout: 10000, stdio: "ignore" });
    for (let i = 0; i < 30 && !base; i++) {
      await sleep(400);
      base = (await existing(profile).catch(() => null))?.base;
    }
    if (!base) throw Error("No verified background Chrome session");
    owner = (await existing(profile))?.owner;
  }
  let child, browser, page, targetId;
  const close = async () => {
    page?.ws.close();
    if (targetId) await deadline(browser.send("Target.closeTarget", { targetId }), 3000).catch(() => {});
    if (child && browser) await deadline(browser.send("Browser.close"), 1500).catch(() => {});
    browser?.ws.close();
    if (owner && (await existing(profile).catch(() => null))?.owner === owner)
      await closeIdle(base).catch(() => {});
    if (child && child.exitCode == null && child.signalCode == null) {
      child.kill("SIGTERM");
      for (let i = 0; i < 30 && child.exitCode == null && child.signalCode == null; i++) await sleep(100);
      if (child.exitCode == null && child.signalCode == null) child.kill("SIGKILL");
    }
  };
  try {
    if (!base) {
      const binary = ["/usr/bin/google-chrome",
        "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
      if (!binary) throw Error("No background Chrome available");
      child = spawn(binary, ["--headless=new", "--user-data-dir=" + profile, "--remote-debugging-port=0",
        "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-notifications",
        "--disable-background-networking", "--use-mock-keychain", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
      base = await deadline(new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", () => reject(Error("Headless Chrome exited")));
        child.stderr.on("data", chunk => {
          const port = String(chunk).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)?.[1];
          if (port) resolve("http://127.0.0.1:" + port);
        });
      }));
    }
    const get = async path => {
      const r = await fetch(base + "/json/" + path, { signal: AbortSignal.timeout(5000), redirect: "error" });
      if (!r.ok) throw Error("Local browser unavailable");
      return r.json();
    };
    const target = (await get("protocol")).domains.find(d => d.domain === "Target");
    const fields = target?.commands.find(c => c.name === "createTarget")?.parameters || [];
    if (!["hidden", "background"].every(name => fields.some(f => f.name === name)))
      throw Error("Browser cannot guarantee hidden targets");
    browser = await deadline(connect((await get("version")).webSocketDebuggerUrl));
    // Keep one hidden target for this collection. Closing the last one
    // between subs can make Chrome reject the next hidden target.
    const { result, error } = await deadline(browser.send("Target.createTarget",
      { url: "about:blank", hidden: true, background: true }));
    targetId = result?.targetId;
    if (!targetId) throw Error(error?.message || "Cannot create hidden Reddit page");
    const info = (await get("list")).find(t => t.id === targetId);
    if (!info) throw Error("Missing hidden Reddit page");
    page = await deadline(connect(info.webSocketDebuggerUrl));
    const send = (method, params) => deadline(page.send(method, params), 25000);
    if (!(await evaluate(send, "document.hidden"))) throw Error("Page is not hidden");
    if (child && process.env.S2_COOKIES) {
      const cookies = loadCookies().filter(c => /(^|\.)reddit\.com$/i.test(c.domain));
      if (cookies.length) await send("Network.setCookies", { cookies });
    }
    let limited = false;
    let waitSeconds = 0;
    const limitError = () => Error("Reddit document HTTP 429" + (waitSeconds ? ", retry after " + waitSeconds + "s" : ""));
    // Page.navigate reports a generic navigation error on some HTTP failures.
    // Observe the document status as well so a 429 stops the whole run.
    page.ws.addEventListener("message", event => {
      const { method, params } = JSON.parse(event.data);
      if (method === "Network.responseReceived" && params.type === "Document" && params.response.status === 429) {
        limited = true;
        const headers = params.response.headers;
        waitSeconds = Number(headers["retry-after"] || headers["Retry-After"]);
      }
    });
    await send("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 });
    const tab = async (url, run) => {
      if (limited) throw Error("Reddit rate limited this collection");
      const { origin, pathname } = new URL(url);
      if (origin !== "https://www.reddit.com") throw Error("Unexpected Reddit origin");
      const nav = await send("Page.navigate", { url });
      if (limited) throw limitError();
      if (nav.result?.errorText || nav.error) throw Error("Background navigation failed");
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        if (limited) throw limitError();
        const ready = await evaluate(send, `document.hidden && location.origin === 'https://www.reddit.com'
          && location.pathname.toLowerCase().startsWith(${JSON.stringify(pathname.toLowerCase())})
          && document.readyState === 'complete'`);
        if (ready) {
          try {
            return await run(send);
          } catch (error) {
            if (/HTTP 429/.test(error.message)) limited = true;
            throw error;
          }
        }
      }
      throw Error("Reddit page unavailable");
    };
    return { tab, close, mode: child ? "headless" : "hidden" };
  } catch (error) {
    await close();
    throw error;
  }
}

// Runs inside the hidden document. Use the continuation supplied by Reddit
// itself, never mouse/keyboard events or an infinite-scroll gesture.
async function listing(sub, cursor) {
  if (!document.hidden || location.origin !== "https://www.reddit.com"
    || location.pathname.toLowerCase() !== "/r/" + sub.toLowerCase() + "/new/") throw Error("Unexpected listing");
  let doc = document;
  if (cursor) {
    const url = new URL(cursor, location.href);
    if (url.origin !== location.origin || url.pathname !== "/svc/shreddit/community-more-posts/new/")
      throw Error("Invalid continuation");
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!response.ok) return { error: "Reddit continuation HTTP " + response.status };
    doc = new DOMParser().parseFromString(await response.text(), "text/html");
  }
  const posts = [];
  for (const node of doc.querySelectorAll("shreddit-post")) {
    const attr = key => node.getAttribute(key);
    if (attr("subreddit-name")?.toLowerCase() !== sub.toLowerCase()) continue;
    posts.push({
      id: node.id, ts: attr("created-timestamp"), title: attr("post-title"),
      author: attr("author") || attr("data-author"), permalink: attr("permalink"),
      score: attr("score"), comments: attr("comment-count"), externalUrl: attr("content-href"),
      pinned: node.hasAttribute("is-stickied") && attr("is-stickied") !== "false",
      sourceLinks: [...node.querySelectorAll('[slot="text-body"] a[href], a[slot="full-post-link"]')]
        .map(a => a.getAttribute("href")),
      body: node.querySelector('[slot="text-body"]')?.textContent?.trim().slice(0, 4000),
    });
  }
  const next = doc.querySelector('faceplate-partial[src*="community-more-posts"]')?.getAttribute("src");
  return { posts, next };
}

export async function readListing(send, sub, cursor) {
  if (cursor) await sleep(1500);
  const page = await evaluate(send, "(" + listing.toString() + ")(" + JSON.stringify(sub) + "," + JSON.stringify(cursor) + ")");
  if (!page?.posts?.length) throw Error(page?.error || "Missing Reddit listing");
  return page;
}
