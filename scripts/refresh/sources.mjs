import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  DATA_DIR,
  fetchText,
  logStep,
  nowIso,
  readJson,
  writeJsonIfChanged,
} from "../lib/refresh-utils.mjs";

const staleHours = (cadence) => {
  const text = String(cadence || "").toLowerCase();
  if (text.includes("min")) return 2;
  if (text.includes("2 h")) return 6;
  if (text.includes("6 h")) return 12;
  if (text.includes("12 h")) return 24;
  if (text.includes("24 h")) return 48;
  if (text.includes("daily")) return 48;
  if (text.includes("weekly")) return 168;
  return 48;
};

export const runSources = async () => {
  const doc = await readJson("sources");
  const previous = await readJson("source-health").catch(() => ({ sources: [] }));
  const previousById = new Map((previous.sources || []).map((item) => [item.id, item]));
  const review = [];
  const results = [];

  for (const source of doc.registry || []) {
    const before = previousById.get(source.id);
    let status = 0;
    let ok = false;
    let blocked = false;
    let error = "";
    try {
      const response = await fetchText(source.url, {
        timeoutMs: 20000,
        retries: 0,
        headers: { accept: "text/html, application/json, text/plain, */*" },
      });
      status = response.status;
      ok = status < 400;
      blocked = status === 403 || status === 429;
      if (!ok && !blocked) error = `HTTP ${status}`;
      if (blocked) error = `Blocked (HTTP ${status}) — browser or OAuth needed`;
    } catch (caught) {
      error = caught.message;
    }

    const checkedAt = nowIso();
    const lastSuccess = ok ? checkedAt : before?.lastSuccess || null;
    results.push({
      id: source.id,
      tier: source.tier,
      name: source.name,
      url: source.url,
      cadence: source.cadence,
      status,
      ok,
      blocked,
      error,
      checkedAt,
      lastSuccess,
      staleAfterHours: staleHours(source.cadence),
    });

    if (!ok && source.tier === 0) {
      review.push({
        kind: "source", refreshFailed: true,
        title: `Tier 0 source failed: ${source.name}`,
        detail: `${source.url} — ${error || `HTTP ${status}`}`,
        url: source.url,
      });
    }
  }

  const health = {
    attemptedAt: nowIso(),
    checkedAt: nowIso(),
    summary: {
      total: results.length,
      ok: results.filter((item) => item.ok).length,
      blocked: results.filter((item) => item.blocked).length,
      failed: results.filter((item) => !item.ok && !item.blocked).length,
    },
    sources: results,
  };

  await writeJsonIfChanged("source-health", health);
  await mkdir(join(DATA_DIR, "..", "docs"), { recursive: true });
  const lines = [
    "# SwitchHack source health",
    "",
    `Checked: ${health.checkedAt.slice(0, 10)}`,
    "",
    `**${health.summary.ok}/${health.summary.total} OK · ${health.summary.blocked} blocked · ${health.summary.failed} failed**`,
    "",
    "| Source | Tier | Status | Last success | Note |",
    "|---|---:|---|---|---|",
    ...results.map(
      (item) =>
        `| ${item.name} | ${item.tier} | ${item.ok ? "OK" : item.blocked ? "blocked" : "FAIL"}${item.status ? ` (${item.status})` : ""} | ${item.lastSuccess ? item.lastSuccess.slice(0, 10) : "—"} | ${item.error || "—"} |`
    ),
    "",
    "A blocked source is expected when anonymous requests are refused (Reddit, GBAtemp HTML). A failed Tier 0 source opens a review issue.",
    "",
  ];
  await writeFile(join(DATA_DIR, "..", "docs", "source-health.md"), `${lines.join("\n")}\n`, "utf8");

  logStep(`sources: ${health.summary.ok}/${health.summary.total} OK, ${health.summary.blocked} blocked, ${health.summary.failed} failed`);
  return review;
};
