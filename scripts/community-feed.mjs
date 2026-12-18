import { collectForumObservations } from "./lib/forum-observations.mjs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { readJson } from "./lib/refresh-utils.mjs";
import { freshFeed, runReddit } from "./refresh/reddit.mjs";

const branch = "codex/community-feed";
const endpoint = "repos/SwitchHack-Community/switchhack/contents/data/community-snapshot.json";

// Only the collector's sanitized snapshot can leave the installed directory.
// Reject private keys even in nested replies. Public text remains intact.
export function encodeFeed(doc, started, now = Date.now()) {
  if (!freshFeed(doc, { collectedAt: started }, now)) throw new Error("No complete fresh collection");
  const json = JSON.stringify(doc, (key, value) => {
    if (/^(author|username|cookie|token|email|authorization)$/i.test(key))
      throw new Error("Private field in snapshot");
    return value;
  }, 2);
  return Buffer.from(json + "\n").toString("base64");
}

export async function collect() {
  const options = { encoding: "utf8", timeout: 30000 };
  const sha = execFileSync("gh", ["api", endpoint + "?ref=" + branch, "--jq", ".sha"], options).trim();
  const started = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
  await runReddit();
  const doc = await readJson("community-snapshot");
  try {
    doc.forumObservations = await collectForumObservations();
    console.log("Checked public forum threads", doc.forumObservations.threads);
  } catch {
    delete doc.forumObservations;
    console.log("No fresh forum observations this cycle");
  }
  const content = encodeFeed(doc, started);
  execFileSync("gh", ["api", "--method", "PUT", endpoint, "--silent", "--input", "-"], {
    ...options,
    input: JSON.stringify({ sha, branch, content, message: "chore: community collection " + doc.collectedAt }),
  });
  console.log("Published community snapshot", doc.collectedAt, doc.posts.length);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await collect();
}
