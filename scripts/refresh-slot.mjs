import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const repo = "SwitchHack-Community/switchhack";
const period = 30 * 60_000;
const offset = 13 * 60_000;

export function due(health, now = Date.now()) {
  const start = Math.floor((now - offset) / period) * period + offset;
  const last = Date.parse(health?.startedAt || health?.attemptedAt);
  return !Number.isFinite(last) || last < start || last > now;
}

function gh(...args) {
  return execFileSync("gh", args, { encoding: "utf8", timeout: 25_000 }).trim();
}

// This agent only dispatches the public repository workflow. It never edits
// a local checkout, reads a browser profile, or pushes from the Mac.
export async function dispatch(now = Date.now(), cli = gh, get = fetch) {
  const status = await get("https://switchhack.com/api/status.json?clock=" + now,
    {signal: AbortSignal.timeout(10000), cache: "no-store", redirect: "error"})
    .then(r => r.ok ? r.json() : null).catch(() => null);
  if (!due(status?.coverage, now)) return "Already refreshed";
  const runs = JSON.parse(cli("run", "list", "--repo", repo, "--workflow", "refresh.yml",
    "--branch", "main", "--limit", "10", "--json", "status,createdAt,conclusion"));
  // A run from the preceding window may still be finishing. GitHub serializes
  // the next request and rechecks main after the preceding push.
  if (runs.some(r => r.status !== "completed" &&
      (r.status !== "in_progress" || !r.createdAt || !due({startedAt: r.createdAt}, now))))
    return "Refresh already running";
  if (runs.some(r => !due({startedAt: r.createdAt}, now) && now - Date.parse(r.createdAt) < 4 * 60_000))
    return "Waiting for deployment";
  cli("workflow", "run", "refresh.yml", "--repo", repo, "--ref", "main", "-f", "automatic=true");
  return "Requested refresh";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--dispatch")) {
    console.log(new Date().toISOString(), await dispatch());
  } else {
    let health;
    try {
      health = JSON.parse(readFileSync("data/refresh-health.json", "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    console.log(due(health));
  }
}
