import { execFileSync } from "node:child_process";
import { appendFile, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const title = "[s2-review] Automated refresh status";
const marker = "<!-- switchhack:refresh-health:v1 -->";
const steps = new Set(
  "projects firmware games physical emulation compat pcEvidence community gbatemp gbatempRss discords roomIcons discordMessages discoveries icons pulse pcLane play art sources downloads changes scores".split(
    " ",
  ),
);

// The public issue receives only categories and counts from a fixed vocabulary.
// Titles, links, exceptions and quotations stay out of the public issue.
export function digest(items, failed) {
  const counts = new Map();
  for (const item of items) {
    if (!item.refreshFailed && ["change", "signal"].includes(item.kind)) continue;
    const step = steps.has(item.step) ? item.step : "editorial";
    const label = item.refreshFailed ? "failed check" : item.kind === "source" ? "source notice" : "review";
    const slug = step === "projects" && /^[a-z0-9-]{1,80}$/.test(item.slug || "") ? " / " + item.slug : "";
    const key = step + slug + " · " + label;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [
    ...(failed ? ["- Refresh, validation, push or deployment request failed."] : []),
    ...[...counts].sort().map(([key, n]) => "- " + key + " × " + n),
  ];
}

async function report() {
  const env = process.env;
  const failed = env.JOB_RESULT !== "success";
  let items;
  try {
    items = JSON.parse(await readFile(".cache/review.json", "utf8")).items;
  } catch {
    items = [{ refreshFailed: true }];
  }
  const lines = digest(items, failed);
  const text = lines.join("\n");
  await appendFile(env.GITHUB_STEP_SUMMARY, "## Refresh status\n" + (text || "No outstanding notices.") + "\n");
  if (items.some((i) => i.refreshFailed))
    console.log("::warning::Incomplete source coverage. See refresh summary.");
  const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }).trim();
  const issues = JSON.parse(
    gh("issue", "list", "--state", "open", "--search", title + " in:title", "--json", "number,title,author,body"),
  );
  const issue = issues.find(
    (i) =>
      i.title === title &&
      ["github-actions[bot]", "app/github-actions"].includes(i.author.login) &&
      i.body.startsWith(marker),
  );
  if (!lines.length) {
    if (issue && !env.ONLY) gh("issue", "close", String(issue.number));
    return;
  }
  const body = [
    marker,
    text,
    "",
    "[Refresh runs](" + env.GITHUB_SERVER_URL + "/" + env.GITHUB_REPOSITORY + "/actions/workflows/refresh.yml)",
  ].join("\n");
  if (!issue) gh("issue", "create", "--title", title, "--body", body);
  else if (issue.body.trim() !== body && !env.ONLY) gh("issue", "edit", String(issue.number), "--body", body);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await report();
