import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
export async function checkPublished(expected, get = fetch) {
  const response = await get("https://switchhack.com/api/status.json?check=" + Date.now(), {
    signal: AbortSignal.timeout(10000),
    redirect: "error",
    cache: "no-store",
  });
  if (!response.ok) throw Error("Public status HTTP " + response.status);
  const status = await response.json();
  if (expected && expected !== status.revision) throw Error("Public revision does not match deployment");
  if (!expected) {
    const age = Date.now() - Date.parse(status.refreshedAt);
    if (!Number.isFinite(age) || age < 0 || age > 3 * 3600000)
      throw Error("Public refresh is missing or over three hours old");
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const expected = process.argv.includes("--revision") ? process.env.GITHUB_SHA : null;
  if (process.argv.includes("--revision") && !expected) throw Error("Missing expected revision");
  for (let attempt = 0; ; attempt++) {
    try {
      await checkPublished(expected);
      break;
    } catch (error) {
      if (attempt >= (expected ? 14 : 2)) throw error;
      await delay(expected ? 30000 : 5000);
    }
  }
}
