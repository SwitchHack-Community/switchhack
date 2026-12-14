import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { connect, ensureBrowser, openTab, closeTab } from "./lib/browser.mjs";
import { CACHE_DIR, logStep } from "./lib/refresh-utils.mjs";

/**
 * Export the browser session cookies for the gated sources.
 *
 * Paste the output into a GitHub secret named S2_COOKIES so the CI refresh can
 * read Reddit and GBAtemp without a local browser. Cookies are session data:
 * re-export when a source starts returning 403 in CI.
 *
 * Usage: npm run cookies:export
 */

const KEEP = /(^|\.)(reddit\.com|gbatemp\.net)$/i;

const main = async () => {
  if (!(await ensureBrowser())) {
    console.error("Could not start Chrome. Set CHROME_PATH if needed.");
    process.exitCode = 1;
    return;
  }
  const tab = await openTab("about:blank");
  const { ws, send } = await connect(tab.webSocketDebuggerUrl);
  try {
    await send("Network.enable");
    const result = await send("Network.getAllCookies");
    const cookies = (result.result?.cookies || [])
      .filter((cookie) => KEEP.test(cookie.domain))
      .map((cookie) => ({
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain,
        path: cookie.path,
        secure: cookie.secure,
        httpOnly: cookie.httpOnly,
        ...(cookie.sameSite ? { sameSite: cookie.sameSite } : {}),
        ...(Number.isFinite(cookie.expires) && cookie.expires > 0 ? { expires: Math.floor(cookie.expires) } : {}),
      }));
    const reddit = cookies.filter((cookie) => /reddit\.com$/i.test(cookie.domain)).length;
    const gbatemp = cookies.filter((cookie) => /gbatemp\.net$/i.test(cookie.domain)).length;
    logStep(`exported ${cookies.length} cookies (reddit ${reddit}, gbatemp ${gbatemp})`);
    await mkdir(CACHE_DIR, { recursive: true });
    const file = join(CACHE_DIR, "cookies.json");
    await writeFile(file, `${JSON.stringify(cookies)}\n`, "utf8");
    logStep(`written to ${file} — paste its contents into the S2_COOKIES repository secret`);
    console.log(JSON.stringify(cookies));
    if (!reddit) logStep("no reddit cookies — sign in first with `npm run login`");
  } finally {
    ws.close();
    await closeTab(tab.id);
  }
};

await main();
