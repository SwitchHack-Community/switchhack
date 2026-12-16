#!/usr/bin/env node
/**
 * Record a manual device/emulator test as first-party evidence.
 *
 *   node scripts/record-device-test.mjs \
 *     --game the-legend-of-zelda-ocarina-of-time \
 *     --state playable --build 1.0.0 --device "Switch 2" \
 *     --evidence https://example.com/test-log --notes "20 min gameplay"
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT, nowIso, readJson, slugify } from "./lib/refresh-utils.mjs";

const arg = (name, fallback = null) => {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};

const states = new Set(["perfect", "playable", "ingame", "intro", "loads", "nothing", "unknown"]);

const main = async () => {
  const slug = arg("--game");
  const state = arg("--state");
  const evidence = arg("--evidence");
  if (!slug || !state || !evidence) {
    throw new Error("Usage: --game slug --state perfect|playable|ingame|intro|loads|nothing --evidence https://...");
  }
  if (!states.has(state)) throw new Error(`Unknown state: ${state}`);
  if (!/^https:\/\//.test(evidence)) throw new Error("--evidence must be an https URL");
  const games = await readJson("games");
  const game = (games.games || []).find((item) => item.slug === slug);
  if (!game) throw new Error(`Unknown game: ${slug}`);
  const file = join(ROOT, "data", "hardware-tests.json");
  let doc = { updatedAt: null, tests: [] };
  try {
    doc = JSON.parse(await readFile(file, "utf8"));
  } catch {
    /* first test */
  }
  doc.tests.push({
    id: slugify(`${slug}-${nowIso()}-${state}`),
    game: slug,
    state,
    build: arg("--build", "unknown"),
    device: arg("--device", "Switch 2"),
    source: "first-party test",
    evidence,
    notes: arg("--notes", ""),
    testedAt: nowIso(),
  });
  doc.updatedAt = doc.tests.at(-1).testedAt;
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  console.log(`Recorded ${state} test for ${game.name} (${doc.tests.length} total)`);
};

await main();
