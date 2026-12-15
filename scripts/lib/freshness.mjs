import { execFileSync } from "node:child_process";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { DATA_DIR, ROOT, nowIso, writeJson } from "./refresh-utils.mjs";

// Only the full refresh can advance this clock. A failed validation keeps the prior file.
export async function recordRefresh({ only, failed, review }, {
  dir = DATA_DIR,
  validate = () => execFileSync(process.execPath, [join(ROOT, "scripts/validate.mjs")], { stdio: "inherit" }),
  now = nowIso,
} = {}) {
  if (only || failed || review.some(item => item.refreshFailed)) return false;
  validate();
  await writeJson(".refresh-next", { refreshedAt: now() }, dir);
  await rename(join(dir, ".refresh-next.json"), join(dir, "refresh.json"));
  return true;
}
