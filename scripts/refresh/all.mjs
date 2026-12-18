import {
  logStep,
  nowIso,
  readJson,
  readPrevious,
  snapshotData,
  writeJsonIfChanged,
  writeReview,
} from "../lib/refresh-utils.mjs";
import { publicAnswer } from "../lib/answer.mjs";
import { recordRefresh } from "../lib/freshness.mjs";
import { runIcons } from "./icons.mjs";
import { runProjects } from "./projects.mjs";
import { runFirmware } from "./firmware.mjs";
import { runGames } from "./games.mjs";
import { runPhysical } from "./physical.mjs";
import { runEmulation } from "./emulation.mjs";
import { runCompat } from "./compat.mjs";
import { runReddit } from "./reddit.mjs";
import { runGbatemp } from "./gbatemp.mjs";
import { runGbatempRss } from "./gbatemp-rss.mjs";
import { runRoomIcons } from "./room-icons.mjs";
import { runDiscordMessages } from "./discord-messages.mjs";
import { runDiscords } from "./discords.mjs";
import { runDiscoveries } from "./discoveries.mjs";
import { runPulse } from "./pulse.mjs";
import { runPcEvidence } from "./pc-evidence.mjs";
import { runPcLane } from "./pc-lane.mjs";
import { runArt } from "./art.mjs";
import { runSources } from "./sources.mjs";
import { refreshScores } from "./scene-scores.mjs";
import { runChanges } from "./changes.mjs";
import { runDownloads } from "./downloads.mjs";

import { collectPlay } from "./play.mjs";

const coverage = {};
const steps = [
  // Resolve repositories from the latest Reddit and GBAtemp links in this run.
  ["community", runReddit],
  ["gbatempRss", runGbatempRss],
  ["projects", runProjects],
  ["firmware", runFirmware],
  ["games", runGames],
  ["physical", runPhysical],
  ["emulation", runEmulation],
  ["compat", runCompat],
  ["pcEvidence", runPcEvidence],
  ["gbatemp", runGbatemp],
  ["discords", runDiscords],
  ["roomIcons", runRoomIcons],
  ["discordMessages", runDiscordMessages],
  ["discoveries", runDiscoveries],
  ["icons", runIcons],
  ["pulse", runPulse],
  ["pcLane", runPcLane],
  ["play", () => collectPlay(only ? null : coverage)],
  ["art", runArt],
  ["sources", runSources],
  ["downloads", runDownloads],
  ["changes", runChanges],
  ["scores", () => refreshScores(coverage)],
];

/* These write private research files that are never pushed, so a CI run would throw the result away. */
const LOCAL_ONLY = new Set(["community", "gbatemp", "art"]);
const CI_COLLECTORS = new Set(
  String(process.env.CI_COLLECTORS || "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean),
);

const arg = process.argv.find((item) => item.startsWith("--only="));
const only = arg
  ? new Set(
      arg
        .slice("--only=".length)
        .split(",")
        .map((item) => item.trim()),
    )
  : null;

const main = async () => {
  const started = Date.now();
  if (only) {
    const invalid = [...only].filter((name) => !steps.some(([step]) => step === name));
    if (invalid.length) {
      await writeReview([{ kind: "source", refreshFailed: true, title: "Unknown refresh step" }]);
      throw new Error("Unknown steps: " + invalid.join(", "));
    }
  }
  const hasChanges = !only || only.has("changes");
  logStep(`refresh started${only ? ` (${[...only].join(", ")})` : ""}`);

  /* The snapshot is the last state a changes run has already consumed. Only
     create one when it is missing (a fresh checkout / CI runner). Partial runs
     must not overwrite it, or a later `--only=changes` compares data to itself. */
  if (hasChanges && !(await readPrevious("firmware"))) {
    await snapshotData();
    logStep("changes: created the first diff baseline");
  }

  const review = [];
  for (const [name, run] of steps) {
    if (only && !only.has(name)) continue;
    if (process.env.CI && LOCAL_ONLY.has(name) && !CI_COLLECTORS.has(name)) {
      coverage[name] = "local-only";
      if (only) logStep("Skipping local-only step in CI: " + name);
      continue;
    }
    const startIndex = review.length;
    const startedStep = Date.now();
    try {
      const result =
        name === "icons"
          ? await run(
              new Set(
                review.filter((item) => item.step === "projects" && item.refreshFailed).map((item) => item.slug),
              ),
            )
          : await run();
      if (Array.isArray(result)) review.push(...result);
      else if (result && Array.isArray(result.review)) review.push(...result.review);
    } catch (error) {
      logStep(`${name} failed: ${error.stack || error.message}`);
      review.push({
        kind: "source",
        refreshFailed: true,
        title: `${name} step failed`,
        detail: error.message,
        url: "/",
      });
      process.exitCode = 1;
    }
    const reports = review.slice(startIndex);
    for (const entry of reports) entry.step = name;
    coverage[name] = reports.some((item) => item.refreshFailed) ? "degraded" : "completed";
    logStep(`${name} done in ${Date.now() - startedStep}ms`);
  }

  const answer = await readJson("answer").catch(() => null);
  if (answer?.checkedAt) {
    if (!only || only.has("firmware") || only.has("projects")) {
      const next = publicAnswer(answer, await readJson("firmware"), await readJson("projects"));
      if (next.headline !== answer.headline) {
        await writeJsonIfChanged("answer", next);
        review.push({ kind: "answer", title: "Homepage summary changed", detail: next.headline, url: "/" });
      }
    }
    const ageHours = (Date.now() - Date.parse(answer.checkedAt)) / 3600000;
    if (Number.isFinite(ageHours) && ageHours > 7 * 24) {
      review.push({
        kind: "answer",
        title: `Homepage answer is ${Math.round(ageHours / 24)} days old`,
        detail: "Re-check the verdict, update answer.json with a dated source, then rebuild.",
        url: "/",
      });
    }
  }

  if (only && review.some((item) => item.refreshFailed)) process.exitCode = 1;
  await writeReview(review);
  if (!only) {
    const pulse = await readJson("pulse").catch(() => null);
    const sourceTimes = pulse?.sourceTimes || {};
    await writeJsonIfChanged("refresh-health", {
      startedAt: new Date(started).toISOString(),
      attemptedAt: nowIso(),
      failedProjects: review.filter(r => r.step === "projects" && r.refreshFailed && r.slug).map(r => r.slug),
      coverage,
      communityAt: sourceTimes.community || null,
      forumAt: sourceTimes.gbatemp || null,
      degraded: Boolean(process.exitCode || review.some((item) => item.refreshFailed)),
    });
  }

  /* Advance the baseline only after the changes step has consumed the diff.
     A `--only=community` run leaves it alone, so a later `--only=changes` can
     still see the community signal that moved. */
  if (!process.exitCode && hasChanges) {
    await snapshotData();
  }

  await recordRefresh({ only, failed: process.exitCode, review });
  logStep(`refresh finished in ${Date.now() - started}ms; ${review.length} review item(s)`);
  if (review.length) {
    if (!process.env.CI)
      for (const item of review.slice(0, 12))
        console.log(`  • [${item.kind}] ${item.title}${item.detail ? ` — ${item.detail}` : ""}`);
  }
  if (!process.exitCode) logStep(`review written at ${nowIso()}`);
};

await main();
