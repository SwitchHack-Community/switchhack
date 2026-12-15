import { addEvidence, logStep, nowIso, readJson, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

/**
 * pulse.pcGames → games.pcLane
 *
 * The Eglantine wiki is the main PC lane source, but it only covers the games
 * that emulator tracks. Recomps and community PC builds (Ocarina of Time,
 * Longshot, the 3DS/recomp side of the scene) never reach it. The pulse already
 * separates PC/recomp language from console reports; this step turns a strong
 * PC report cluster into a dated pcLane answer.
 *
 * Rules:
 *   - only fill a lane that is still "unknown"; a tier-0/1 source always wins;
 *   - at least 2 working reports, and works must clearly outweigh issues;
 *   - confidence follows the same report counts the Method page describes;
 *   - every source is a public Reddit thread (tier 2), never a made-up release.
 */

const MIN_WORKS = 2;

const confidenceFor = (reports) => {
  if (reports >= 30) return "high";
  if (reports >= 10) return "medium";
  if (reports >= MIN_WORKS) return "low";
  return "unknown";
};

const fpsFrom = (samples) => {
  const text = samples.map((sample) => `${sample.title} ${sample.quote}`).join(" ");
  const matches = [...text.matchAll(/(\d{2,3})\s*(?:[-–]\s*(\d{2,3}))?\s*fps/gi)];
  const values = matches
    .map((match) => Number(match[2] || match[1]))
    .filter((value) => Number.isFinite(value) && value >= 24 && value <= 240);
  return values.length ? String(Math.max(...values)) : "Unknown";
};

const gpuFrom = (samples) => {
  const text = samples.map((sample) => `${sample.title} ${sample.quote}`).join(" ");
  const match = text.match(/\b(?:RTX|GTX|RX)\s?\d{3,4}(?:\s?(?:Ti|Super|XT|Laptop))?\b/i);
  return match ? match[0] : "Unknown";
};

const projectFor = (samples, projects) => {
  const text = samples.map((sample) => `${sample.title} ${sample.quote}`).join(" ").toLowerCase();
  return (
    projects
      .filter((project) => project.name.length >= 4 && text.includes(project.name.toLowerCase()))
      .sort((a, b) => b.name.length - a.name.length)[0] || null
  );
};

const stateFor = (pc) => {
  if (!pc || pc.works < MIN_WORKS) return null;
  /* The validator (and the Method page) only allows playable/perfect below
     five reports when a tier-0 source backs it. Community reports alone need
     five working reports before they can say "playable". */
  if (pc.works >= 5 && pc.works >= pc.issues * 2) return "playable";
  if (pc.works >= MIN_WORKS && pc.works >= pc.issues * 2) return "ingame";
  if (pc.issues > pc.works) return "ingame";
  return null;
};

export const runPcLane = async () => {
  const [pulse, gamesDoc, projectsDoc] = await Promise.all([
    readJson("pulse").catch(() => ({ pcGames: [] })),
    readJson("games"),
    readJson("projects"),
  ]);
  const pcGames = pulse.pcGames || [];
  if (!pcGames.length) {
    logStep("pcLane: no PC community signal in the pulse");
    return [];
  }

  const projects = projectsDoc.projects || [];
  const review = [];
  let changed = false;

  for (const signal of pcGames) {
    const game = (gamesDoc.games || []).find((item) => item.slug === signal.slug);
    if (!game) continue;
    /* Fill an unknown lane, or refresh one this step filled earlier. A tier-0/1
       result is never overwritten. */
    const communityFilled = /^Community reports/.test(game.pcLane?.notes || "");
    if (game.pcLane?.state && game.pcLane.state !== "unknown" && !communityFilled) continue;

    const state = stateFor(signal);
    if (!state) continue;

    const samples = signal.samples || [];
    if (!samples.length) continue;
    const project = projectFor(samples, projects);
    /* Put the community reports first: they are the source for this lane.
       Existing tier-1 evidence is kept behind them. */
    let evidence = [];
    for (const sample of samples.slice(0, 3)) {
      evidence = addEvidence(evidence, {
        id: `reddit-${sample.id}`,
        tier: 2,
        name: "Reddit report",
        url: sample.url,
        kind: "report",
        observedOn: String(sample.createdAt || "").slice(0, 10),
      });
    }
    for (const item of game.pcLane.evidence || []) evidence = addEvidence(evidence, item);

    const before = JSON.stringify(game.pcLane);
    game.pcLane = {
      ...game.pcLane,
      state,
      best: {
        project: project?.name || "Community recomp",
        build: project?.latest?.version || "various builds",
        gpu: gpuFrom(samples),
        fps: fpsFrom(samples),
      },
      confidence: confidenceFor(signal.works),
      reports: signal.works,
      summary: project
        ? `${game.name} is ${state} on PC in community reports with ${project.name} ${project.latest.version}.`
        : `${game.name} is ${state} on PC in community reports.`,
      notes: "Community reports from Reddit; no tier-0 compatibility table for this lane yet.",
      evidence,
    };
    game.checkedAt = nowIso();
    if (JSON.stringify(game.pcLane) === before) continue;
    changed = true;

    review.push({
      kind: "game",
      title: `${game.name} PC lane set to ${state}`,
      detail: `${signal.works} working PC report${signal.works === 1 ? "" : "s"} across ${signal.mentions} PC mention${
        signal.mentions === 1 ? "" : "s"
      }${project ? `; best match ${project.name} ${project.latest.version}` : ""}.`,
      url: samples[0].url,
    });
  }

  if (changed) {
    gamesDoc.updatedAt = nowIso();
    await writeJsonIfChanged("games", gamesDoc);
  }
  logStep(`pcLane: ${pcGames.length} PC signal(s), ${review.length} lane(s) filled`);
  return review;
};
