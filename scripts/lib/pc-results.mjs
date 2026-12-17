import { readJson, todayIso } from "./refresh-utils.mjs";
import { repository } from "./repository.mjs";
import { needsPcReview } from "./selection.mjs";

const rank = ["unknown", "nothing", "loads", "intro", "ingame", "playable", "perfect"];
const display = { intro: "reaches the opening", ingame: "reaches gameplay", loads: "loads", playable: "is playable" };
const label = state => state === "ingame" ? "in-game" : state;

// Never attach a README citation to a Reddit-derived build, frame rate or
// verdict. Each source describes its own route and keeps its own attribution.
export function resolvePc(game, projects, sources, today = todayIso()) {
  const base = game.pcLane;
  if (!sources || !game.releasedOn || game.releasedOn > today) return base;
  const held = needsPcReview(base);
  const known = !held && base.state !== "unknown";
  const evidence = [], notes = [];
  let winner = null;
  for (const project of projects) {
    const row = sources.readmes[project.slug];
    if (!row || !["emulation", "recomp"].includes(project.kind) || project.archived ||
        project.repoStatus || project.repositoryIdentity?.id !== row.id || repository(project)?.repo !== row.repo) continue;
    const claim = row.claims.find(c => c.slug === game.slug);
    if (!claim || !Object.hasOwn(display, claim.state)) continue;
    const text = project.name + " maintainers report that the game " +
      (claim.speed ? "runs at full speed on most systems" : display[claim.state]) + ".";
    const source = { id: project.slug + "-readme", tier: 0, name: project.name + " README",
      url: row.url, kind: "repo", observedOn: row.observedOn };
    evidence.push(source);
    notes.push(text);
    if (!winner || rank.indexOf(claim.state) > rank.indexOf(winner.state))
      winner = { project: project.name, state: claim.state, text, source };
  }

  const rows = sources.reports.filter(r => r.slug === game.slug);
  const report = rows.length === 1 ? rows[0] : null;
  if (report) {
    const source = { id: "lichii-" + game.slug, name: "Lichii community results", tier: 2,
      kind: "report", url: report.url, observedOn: report.latestAt.slice(0, 10) };
    const text = "Lichii lists " + report.status + " from " + report.reports +
      (report.reports === 1 ? " player report." : " player reports.") +
      (report.status !== report.median ? " The median rating is " + report.median + "." : "");
    evidence.push(source);
    notes.push(text);
    // Community aggregates never overrule a maintainer result or certify
    // perfect performance. Require both published measures to agree on progress.
    const levels = ["Unplayable", "Loads", "Runs", "Playable", "Perfect"];
    const level = Math.min(levels.indexOf(report.status), levels.indexOf(report.median));
    if (!known && !winner && report.reports >= 5 && level >= 1 && Date.parse(report.latestAt) >= Date.parse(today) - 90 * 86400000) {
      winner = { project: "Lichii", state: ["", "loads", "ingame", "playable", "playable"][level],
        reports: report.reports, text, source };
    }
  }
  if (!evidence.length) return base;
  const newerTest = known && winner && base.best?.project === winner.project &&
    base.evidence.some(e => e.kind === "wiki" && e.observedOn > winner.source.observedOn);
  if (known && (!winner || newerTest || base.reviewedOn || rank.indexOf(base.state) >= rank.indexOf(winner.state))) {
    return { ...base, notes: [base.notes, ...notes].filter(Boolean).join(" "), evidence: [...base.evidence, ...evidence] };
  }
  if (!winner) {
    if (held) return base;
    return { ...base, reported: true, summary: notes.join(" ") + " Compatibility is still unconfirmed.",
      evidence: [...evidence, ...base.evidence] };
  }

  const other = held && projects.find(p => p.name === base.best?.project && p.kind === "recomp" &&
    !p.archived && !p.repoStatus && p.repoUrl && p.checkedAt);
  if (other && other.name !== winner.project) {
    notes.push(other.name + " is a separate community-reported PC option.");
    evidence.push({ id: other.slug + "-project", name: other.name, tier: 1, kind: "repo",
      url: other.repoUrl, observedOn: other.checkedAt.slice(0, 10) });
  }
  if (known) {
    notes.push("Earlier result on " + base.best.project + " build " + base.best.build + " was " +
      label(base.state) + ". " + base.notes);
    evidence.push(...base.evidence);
  }
  return {
    state: winner.state, best: { project: winner.project, build: "unknown", gpu: "unknown", fps: "unknown" },
    confidence: "unknown", reports: winner.reports || 0, summary: winner.text, attributed: true,
    notes: notes.filter(s => s !== winner.text).join(" ") || (winner.reports
      ? "Results vary by build and hardware. The latest report was on " + report.latestAt.slice(0, 10) + "."
      : "The project did not specify a tested build."),
    evidence: [winner.source, ...evidence.filter(e => e !== winner.source)],
  };
}

// Keep the original wiki and manually reviewed rows intact. A withdrawn
// README claim disappears on the next successful scan, including cold builds.
export function applyPcResults(doc, projects, sources, today = todayIso()) {
  for (const game of doc.games) {
    const lane = resolvePc(game, projects.projects, sources, today);
    if (lane !== game.pcLane) {
      game.pcLane = lane;
      game.published = true;
    }
  }
  return doc;
}

export async function readPcGames() {
  const [games, projects, sources] = await Promise.all([
    readJson("games"), readJson("projects"), readJson("pc-evidence").catch(error => {
      if (error.code !== "ENOENT") throw error;
      return null;
    }),
  ]);
  return applyPcResults(games, projects, sources);
}
