import {
  logStep,
  normalizeTitle,
  nowIso,
  readJson,
  slugify,
  todayIso,
  writeJsonIfChanged,
} from "../lib/refresh-utils.mjs";
import { fetchFullGameList, fetchKeyCardList, fetchKeyCardListNL, FULL_GAME_URL, KEY_CARD_URL, NL_KEY_CARD_URL } from "../lib/list-sources.mjs";

const evidenceFor = (sourceName, url) => ({
  id: url === FULL_GAME_URL ? "nintendolife-physical" : "nintendoeverything-keycard",
  tier: 1,
  name: sourceName,
  url,
  kind: "news",
  observedOn: todayIso(),
});

const titleKeys = (game) => [normalizeTitle(game.name), ...(game.aliases || []).map((alias) => normalizeTitle(alias))];

const findGameId = (games, title) => {
  const key = normalizeTitle(title);
  const game = games.find((item) => titleKeys(item).includes(key));
  return game ? game.slug : null;
};

export const runPhysical = async () => {
  const gamesDoc = await readJson("games");
  const games = gamesDoc.games || [];
  const review = [];
  let fullList = [];
  let keyList = [];
  let nlKeyList = [];

  try {
    fullList = await fetchFullGameList();
  } catch (error) {
    review.push({ kind: "source", refreshFailed: true, title: "Nintendo Life full-game list failed", detail: error.message, url: FULL_GAME_URL });
  }
  try {
    keyList = await fetchKeyCardList();
  } catch (error) {
    review.push({ kind: "source", refreshFailed: true, title: "Nintendo Everything key-card list failed", detail: error.message, url: KEY_CARD_URL });
  }
  try {
    nlKeyList = await fetchKeyCardListNL();
  } catch (error) {
    review.push({ kind: "source", refreshFailed: true, title: "Nintendo Life key-card list failed", detail: error.message, url: NL_KEY_CARD_URL });
  }

  const byKey = new Map();

  for (const entry of fullList) {
    const key = normalizeTitle(entry.title);
    byKey.set(key, {
      slug: slugify(entry.title),
      title: entry.title,
      releasedOn: entry.releasedOn,
      publisher: entry.publisher || null,
      format: "complete",
      offline: true,
      downloadSize: null,
      firstLaunchOnline: false,
      resale: null,
      gameId: findGameId(games, entry.title),
      notes: "",
      checkedAt: nowIso(),
      evidence: [evidenceFor("Nintendo Life full-game list", FULL_GAME_URL)],
    });
  }

  for (const entry of [...keyList, ...nlKeyList]) {
    const key = normalizeTitle(entry.title);
    if (byKey.has(key)) continue;
    byKey.set(key, {
      slug: slugify(entry.title),
      title: entry.title,
      releasedOn: null,
      publisher: null,
      format: "key-card",
      offline: false,
      downloadSize: "unknown",
      firstLaunchOnline: true,
      resale: null,
      gameId: findGameId(games, entry.title),
      notes: entry.notes || "",
      checkedAt: nowIso(),
      evidence: [evidenceFor(entry.sourceName || "Nintendo Everything key-card list", entry.sourceUrl || KEY_CARD_URL)],
    });
  }

  const titles = [...byKey.values()].sort((a, b) => a.title.localeCompare(b.title));
  const doc = {
    seed: false,
    updatedAt: nowIso(),
    sources: [
      { name: "Nintendo Life full-game list", url: FULL_GAME_URL, tier: 1 },
      { name: "Nintendo Everything key-card list", url: KEY_CARD_URL, tier: 1 },
      { name: "Nintendo Life key-card list", url: NL_KEY_CARD_URL, tier: 1 },
    ],
    titles,
  };

  const changed = await writeJsonIfChanged("physical", doc);
  logStep(`physical: ${titles.length} titles (${fullList.length} complete, ${titles.length - fullList.length} key-card)`);
  return { review, changed };
};
