import { closeTab, connect, ensureBrowser, evaluate, openTab } from "./lib/browser.mjs";
import { logStep } from "./lib/refresh-utils.mjs";

/**
 * One-time (or occasional) sign-in for the browser-gated sources.
 *
 * Opens Reddit and GBAtemp in the pipeline's Chrome profile and waits until
 * Reddit reports a signed-in user. Cookies live in .cache/chrome, so the next
 * `npm run refresh` reads both sites without OAuth or an API key.
 *
 * Usage: npm run login [-- --timeout=600]
 */

const TARGETS = [
  { name: "Reddit", url: "https://www.reddit.com/login/" },
  { name: "GBAtemp", url: "https://gbatemp.net/login/" },
  { name: "Discord", url: "https://discord.com/login" },
];

const timeoutArg = process.argv.find((item) => item.startsWith("--timeout="));
const timeoutSeconds = timeoutArg ? Number(timeoutArg.split("=")[1]) : 300;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const loggedIn = async (send) =>
  evaluate(
    send,
    `!!document.querySelector('#expand-user-drawer-button, faceplate-tracker[noun="user_drawer"], #current-user, .p-navgroup--member')`
  );

const main = async () => {
  if (!(await ensureBrowser())) {
    console.error("Could not start Chrome. Set CHROME_PATH if it is not in the default location.");
    process.exitCode = 1;
    return;
  }

  const sessions = [];
  for (const target of TARGETS) {
    const tab = await openTab(target.url);
    const connection = await connect(tab.webSocketDebuggerUrl);
    await connection.send("Page.enable").catch(() => {});
    await connection.send("Page.bringToFront").catch(() => {});
    sessions.push({ ...target, tab, ...connection });
    logStep(`opened ${target.name} sign-in`);
  }

  logStep(`sign in to both tabs. Waiting up to ${timeoutSeconds}s for Reddit…`);
  const deadline = Date.now() + timeoutSeconds * 1000;
  let reddit = false;
  while (Date.now() < deadline) {
    await sleep(4000);
    try {
      reddit = await loggedIn(sessions[0].send);
    } catch (error) {
      reddit = false;
    }
    if (reddit) break;
  }

  if (reddit) {
    logStep("Reddit session detected. Cookies are stored in .cache/chrome; the pipeline can read it now. Discord sign-in is optional for user-token reads.");
  } else {
    logStep("No Reddit session detected yet. Sign in, then run `npm run refresh:community` to check.");
  }

  for (const session of sessions) {
    session.ws.close();
    await closeTab(session.tab.id);
  }
};

await main();
