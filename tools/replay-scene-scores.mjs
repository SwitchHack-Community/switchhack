// Offline counterfactuals against the exact inputs used by the current preview.
// No network, writes or past git checkout required.
import { readJson, todayIso } from "../scripts/lib/refresh-utils.mjs";
import { readPcGames } from "../scripts/lib/pc-results.mjs";
import { sceneScore } from "../scripts/lib/scene-score.mjs";
import { compareScores } from "../scripts/refresh/scene-scores.mjs";

const inputs = {
  benchmark: await readJson("scene-benchmark"), games: await readPcGames(),
  projects: await readJson("projects"), firmware: await readJson("firmware"),
  pcEvidence: await readJson("pc-evidence"), compat: await readJson("compat"), today: todayIso(),
};
const original = sceneScore(inputs);
const scenarios = new Map([
  ["Current evidence", () => {}],
  ["Add 1,000 untested game pages", i => {
    for (let n = 0; n < 1000; n++) i.games.games.push({
      slug: "untested-" + n, name: "Untested " + n, releasedOn: i.today,
      switchLane: { state: "unverified" }, pcLane: { state: "unknown", evidence: [], notes: "" },
    });
  }],
  ["Multiply submissions for one title by 100", i => { i.pcEvidence.reports[0].reports *= 100; }],
  ["Duplicate every loader test", i => { i.compat.rows.push(...i.compat.rows); }],
  ["Upgrade one in-game test to playable", i => {
    const game = i.games.games.find(g => g.pcLane.state === "ingame" && original.rows.some(r => r.slug === g.slug && r.pc === "ingame"));
    if (game) game.pcLane.state = "playable";
  }],
  ["One more limited firmware", i => {
    const old = i.firmware.releases.find(r => r.state === "partly");
    if (old) i.firmware.releases.push({ ...old, version: "999.0.0" });
  }],
  ["Full homebrew on the newest firmware", i => {
    i.firmware.releases.find(r => r.version === original.systems.at(-1).version).state = "yes";
  }],
  ["Restart support on an existing route", i => {
    const route = i.firmware.releases.find(r => r.state === "yes");
    if (route) route.persistence = true;
  }],
  ["Remove all full homebrew routes", i => {
    for (const r of i.firmware.releases) if (r.state === "yes") r.state = "partly";
  }],
]);
const results = [];
for (const [scenario, change] of scenarios) {
  const i = structuredClone(inputs);
  change(i);
  const next = sceneScore(i);
  results.push({ scenario, ...Object.fromEntries(next.bars.map(b => [b.id, +b.points.toFixed(2)])),
    moves: compareScores(original, next) });
}
if (process.argv.includes("--json")) console.log(JSON.stringify(results, null, 2));
else console.table(results.map(({ moves, ...r }) => r));
