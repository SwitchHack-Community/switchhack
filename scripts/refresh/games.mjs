import {
  addEvidence,
  logStep,
  normalizeTitle,
  nowIso,
  readJson,
  slugify,
  todayIso,
  writeJsonIfChanged,
} from "../lib/refresh-utils.mjs";
import { fetchFullGameList, fetchKeyCardList, fetchKeyCardListNL, FULL_GAME_URL, KEY_CARD_URL, NL_KEY_CARD_URL } from "../lib/list-sources.mjs";

const WIKI_TOP_SELLERS = "https://en.wikipedia.org/wiki/List_of_best-selling_Nintendo_Switch_2_games";

const CURATED = [
  { name: "The Legend of Zelda: Ocarina of Time", releasedOn: "2026-11-05", publisher: "Nintendo", sales: 5200000 },
  { name: "Pokémon Pokopia", releasedOn: "2026-03-05", publisher: "The Pokémon Company", sales: 5180000 },
  { name: "Splatoon Raiders", releasedOn: "2026-07-23", publisher: "Nintendo", sales: 2420000 },
  { name: "Nintendo Switch 2 Welcome Tour", releasedOn: "2025-06-05", publisher: "Nintendo", sales: null },
  { name: "Super Mario Bros. Wonder", releasedOn: "2023-10-20", publisher: "Nintendo", sales: null },
  { name: "The Legend of Zelda: Breath of the Wild", releasedOn: "2017-03-03", publisher: "Nintendo", sales: null },
  { name: "Xenoblade Chronicles 2", releasedOn: "2017-12-01", publisher: "Nintendo", sales: null },
  { name: "Minecraft", releasedOn: "2017-05-11", publisher: "Mojang Studios", sales: null },
  { name: "Super Smash Bros. Ultimate", releasedOn: "2018-12-07", publisher: "Nintendo", sales: null },
];

const evidenceFor = (name, url, observedOn = todayIso()) => ({
  id: slugify(name).slice(0, 48),
  tier: 1,
  name,
  url,
  kind: "news",
  observedOn,
});

const blankGame = (entry, now) => {
  const key = normalizeTitle(entry.name);
  const physicalFormat = entry.format || "unknown";
  const source = evidenceFor(entry.sourceName || "Physical release list", entry.sourceUrl, entry.observedOn || todayIso());
  return {
    slug: slugify(entry.name) || `game-${key.replace(/\s+/g, "-")}`,
    name: entry.name,
    published: true,
    aliases: [],
    releasedOn: entry.releasedOn,
    publisher: entry.publisher || "Unknown",
    sales: entry.sales ?? null,
    switchLane: {
      state: "unverified",
      firmware: "unknown",
      method: "unknown",
      summary: "The Switch lane is not verified yet.",
      banRisk: "unknown",
      notes: "A physical release is listed; the hack lane still needs a public source.",
      evidence: [source],
    },
    pcLane: {
      state: "unknown",
      best: { project: "unknown", build: "unknown", gpu: "unknown", fps: "unknown" },
      confidence: "unknown",
      reports: 0,
      summary: "The PC lane is not verified yet.",
      notes: "No public emulator result has been recorded for this title.",
      evidence: [source],
    },
    physical: {
      format: physicalFormat,
      offline: physicalFormat === "complete",
      downloadSize: null,
      firstLaunchOnline: physicalFormat === "key-card",
      resale: null,
      evidence: [source],
    },
    mods: [],
    recipe: {
      state: "none",
      switch: "Switch recipe not written yet.",
      pc: "PC recipe not written yet.",
    },
    checkedAt: now,
  };
};

const titleKeys = (game) => [normalizeTitle(game.name), ...(game.aliases || []).map((alias) => normalizeTitle(alias))];

const findGame = (games, title) => {
  const key = normalizeTitle(title);
  return games.find((game) => titleKeys(game).includes(key));
};

const applyPhysical = (game, entry, format, now) => {
  const source = evidenceFor(entry.sourceName || (format === "complete" ? "Nintendo Life full-game list" : "Nintendo Everything key-card list"), entry.sourceUrl, entry.observedOn || todayIso());
  game.physical = {
    ...game.physical,
    format,
    offline: format === "complete",
    firstLaunchOnline: format === "key-card",
    evidence: addEvidence(game.physical.evidence, source),
  };
  if (entry.releasedOn && !game.releasedOn) game.releasedOn = entry.releasedOn;
  if (entry.publisher && /^unknown$/i.test(game.publisher || "")) game.publisher = entry.publisher;
  game.checkedAt = now;
};

export const runGames = async () => {
  const doc = await readJson("games");
  const games = doc.games || [];
  const review = [];
  const now = nowIso();
  let changed = false;

  let fullList = [];
  let keyList = [];
  try {
    fullList = await fetchFullGameList();
    logStep(`games: parsed ${fullList.length} full-game physical entries`);
  } catch (error) {
    review.push({ kind: "source", refreshFailed: true, title: "Nintendo Life full-game list failed", detail: error.message, url: FULL_GAME_URL });
  }
  try {
    keyList = await fetchKeyCardList();
    logStep(`games: parsed ${keyList.length} key-card entries`);
  } catch (error) {
    review.push({ kind: "source", refreshFailed: true, title: "Nintendo Everything key-card list failed", detail: error.message, url: KEY_CARD_URL });
  }
  try {
    const nlKeyList = await fetchKeyCardListNL();
    logStep(`games: parsed ${nlKeyList.length} Nintendo Life key-card entries`);
    keyList = [...keyList, ...nlKeyList];
  } catch (error) {
    review.push({ kind: "source", refreshFailed: true, title: "Nintendo Life key-card list failed", detail: error.message, url: NL_KEY_CARD_URL });
  }

  const fullByKey = new Map(fullList.map((entry) => [normalizeTitle(entry.title), entry]));
  const keyByKey = new Map(keyList.map((entry) => [normalizeTitle(entry.title), entry]));

  // Add missing full-game physical releases as game pages.
  for (const entry of fullList) {
    const key = normalizeTitle(entry.title);
    if (findGame(games, entry.title)) continue;
    const game = blankGame(
      {
        name: entry.title,
        releasedOn: entry.releasedOn,
        publisher: entry.publisher,
        format: "complete",
        sourceUrl: FULL_GAME_URL,
        sourceName: "Nintendo Life full-game list",
        observedOn: todayIso(),
      },
      now
    );
    let slug = game.slug;
    let suffix = 2;
    while (games.some((item) => item.slug === slug)) slug = `${game.slug}-${suffix++}`;
    game.slug = slug;
    games.push(game);
    changed = true;
  }

  // Add a small curated set of major titles that are not on the physical full-game list.
  for (const entry of CURATED) {
    if (findGame(games, entry.name)) continue;
    const game = blankGame(
      {
        ...entry,
        format: "unknown",
        sourceUrl: WIKI_TOP_SELLERS,
        sourceName: "List of best-selling Nintendo Switch 2 games",
        observedOn: todayIso(),
      },
      now
    );
    let slug = game.slug;
    let suffix = 2;
    while (games.some((item) => item.slug === slug)) slug = `${game.slug}-${suffix++}`;
    game.slug = slug;
    games.push(game);
    changed = true;
  }

  // Keep a durable record when an upcoming title is indexed.
  for (const game of games) {
    if (!game.published && game.releasedOn && game.releasedOn >= todayIso()) {
      game.published = true;
      changed = true;
    }
  }

  // Correct physical format for existing games from the two live lists.
  for (const game of games) {
    const full = fullByKey.get(normalizeTitle(game.name));
    const keyCard = keyByKey.get(normalizeTitle(game.name));
    if (full) {
      const before = JSON.stringify(game.physical);
      applyPhysical(game, full, "complete", now);
      if (before !== JSON.stringify(game.physical)) changed = true;
    } else if (keyCard && fullList.length) {
      const before = JSON.stringify(game.physical);
      applyPhysical(game, keyCard, "key-card", now);
      if (before !== JSON.stringify(game.physical)) changed = true;
    }
  }

  if (changed) {
    doc.updatedAt = now;
    await writeJsonIfChanged("games", doc);
  }

  logStep(`games: ${games.length} rows (${fullList.length} full-game, ${keyList.length} key-card entries)`);
  return review;
};
