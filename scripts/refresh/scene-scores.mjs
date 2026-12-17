import { sceneScore, targeted, validateBenchmark } from "../lib/scene-score.mjs";
import { readPcGames } from "../lib/pc-results.mjs";
import { logStep, nowIso, readJson, todayIso, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

const optional = name => readJson(name).catch(error => {
  if (error.code !== "ENOENT") throw error;
  return null;
});

// A growing test pool is a change in coverage, not a regression. Report
// changes to the shared titles first, then isolate the effect of new tests.
export function compareScores(before, after) {
  const moves = [];
  const previous = new Map(before.rows.map(r => [r.id, r]));
  for (const bar of after.bars) {
    const prior = before.bars.find(b => b.id === bar.id);
    for (const part of bar.parts) {
      const old = prior.parts.find(p => p.id === part.id);
      for (const item of part.inputs) {
        const was = old.inputs.find(i => i.id === item.id);
        const scale = part.weight / part.inputs.length;
        const move = (name, kind, delta) => moves.push({ bar: bar.id, part: part.id, id: item.id, name, kind, delta });
        let delta = (item.credit - was.credit) * scale;
        if (item.id === "breadth" && item.eligible && was.eligible) {
          const works = r => bar.id === "pc" ? ["playable", "perfect"].includes(r.pc) : r.console === "yes";
          for (const row of after.rows) {
            const oldRow = previous.get(row.id);
            if (!oldRow || !targeted(oldRow, bar.id) || !targeted(row, bar.id) || works(row) === works(oldRow)) continue;
            const change = (Number(works(row)) - Number(works(oldRow))) * scale / was.attempted;
            move(row.name + " · " + oldRow[bar.id] + " → " + row[bar.id], "result", change);
            delta -= change;
          }
          if (Math.abs(delta) > 1e-10) move("Change in the mix of tested games", "coverage", delta);
        } else if (delta) move(item.name, "capability", delta);
      }
    }
  }
  return moves;
}

export function trackScores(inputs, previous, coverage = {}, at = nowIso()) {
  validateBenchmark(inputs.benchmark, inputs.today);
  const blocked = ["games", "projects", "emulation", "pcEvidence", "firmware", "compat"]
    .filter(key => coverage[key] === "degraded");
  if (!inputs.pcEvidence?.reports?.length && !blocked.includes("pcEvidence")) blocked.push("pcEvidence");
  if (!inputs.compat?.rows?.some(r => r.lane === "switch2" && !r.stale) && !blocked.includes("compat")) blocked.push("compat");
  if (blocked.length) {
    if (previous?.version !== inputs.benchmark.version) throw Error("No previous scores for incomplete refresh");
    return { ...previous, held: blocked };
  }
  const next = sceneScore(inputs);
  const same = previous?.version === next.version;
  const moves = same ? compareScores(previous, next) : [];
  const history = previous?.history || [];
  if (!same || moves.length) {
    const scores = Object.fromEntries(next.bars.map(b => [b.id, b.points]));
    const event = { at, version: next.version, scores, moves };
    return { ...next, history: [event, ...history].slice(0, 30) };
  }
  return { ...next, history };
}

export async function loadScores(coverage, resolved) {
  const [benchmark, previous, games, projects, firmware, compat, pcEvidence] = await Promise.all([
    readJson("scene-benchmark"), optional("scene-scores"), resolved || readPcGames(), readJson("projects"),
    readJson("firmware"), optional("compat"), optional("pc-evidence"),
  ]);
  const scores = trackScores({ benchmark, games, projects, firmware, compat, pcEvidence, today: todayIso() },
    previous, coverage);
  return { benchmark, scores };
}

export async function refreshScores(coverage) {
  const { benchmark, scores } = await loadScores(coverage);
  await writeJsonIfChanged("scene-scores", scores);
  logStep("Scene scores " + scores.bars.map(b => b.title + " " + b.points.toFixed(1)).join(", "));
  const review = [];
  if (scores.held) review.push({ kind: "source", refreshFailed: true,
    title: "Scene scores retained", detail: scores.held.join(", ") });
  if (todayIso() >= benchmark.reviewOn) review.push({ kind: "source",
    title: "Review the scene capability evidence and test sources." });
  return review;
}
