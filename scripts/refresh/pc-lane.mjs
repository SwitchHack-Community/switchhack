import { readPcGames } from "../lib/pc-results.mjs";
import { needsPcReview } from "../lib/selection.mjs";
import { readJson } from "../lib/refresh-utils.mjs";

// Counts can prioritize a retest, but cannot prove independent authors,
// a matching retail build or sustained gameplay. The wiki, READMEs and Lichii
// data are resolved separately from these discussion signals.
export async function runPcLane() {
  const pulse = await readJson("pulse");
  const { games } = await readPcGames();
  const review = games
    .filter((game) => needsPcReview(game.pcLane))
    .map((game) => ({ kind: "game", title: "Historical PC result needs confirmation: " + game.name }));
  const age = Date.now() - Date.parse(pulse.sourceTimes?.community);
  if (!Number.isFinite(age) || age < 0 || age > 72 * 3600000) return review;
  for (const signal of pulse.pcGames || []) {
    const game = games.find((g) => g.slug === signal.slug);
    if (!game) continue;
    const sources = new Set(
      (signal.samples || [])
        .filter(
          (s) => Date.parse(s.createdAt) >= Date.now() - 30 * 86400000 && Date.parse(s.createdAt) <= Date.now(),
        )
        .map((s) => s.id || s.url)
        .filter(Boolean),
    );
    if (!sources.size) continue;
    const { works, issues } = signal;
    const regression = issues >= 2 && issues > works;
    const unknown = game.pcLane.state === "unknown";
    if (!regression && !(unknown && works >= 5 && works >= issues * 2 && sources.size >= 2)) continue;
    const reason =
      game.releasedOn > new Date().toISOString().slice(0, 10)
        ? "Pre-release report"
        : regression
          ? "Possible PC regression"
          : "PC result needs confirmation";
    review.push({
      kind: "game",
      title: reason + " for " + game.name,
      detail:
        works +
        " positive and " +
        issues +
        " issue reports. Confirm version, platform and evidence before publishing.",
      url: "/games/" + game.slug + "/",
    });
  }
  return review;
}
