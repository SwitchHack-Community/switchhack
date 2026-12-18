import {
  addEvidence,
  fetchText,
  logStep,
  normalizeTitle,
  nowIso,
  readJson,
  todayIso,
  writeJsonIfChanged,
} from "../lib/refresh-utils.mjs";

const WIKI_URL = "https://raw.githubusercontent.com/wiki/Eglantine-Community/Eglantine/Game-Compatibility.md";

const STATUS_MAP = {
  playable: "playable",
  ingame: "ingame",
  intro: "intro",
  loadable: "loads",
  nothing: "nothing",
};

const plain = (value) =>
  String(value || "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();

export const parseWiki = (markdown) => {
  const rows = [];
  for (const line of markdown.split("\n")) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
    if (cells.length < 5) continue;
    const [title, gameVersion, statusCell, updated, ...notesParts] = cells;
    if (!title || title.toLowerCase() === "game title") continue;
    if (/^:?-{2,}/.test(title)) continue;
    const statusKey = (statusCell.match(/\[([a-z]+)\]/i) || [])[1]?.toLowerCase();
    if (!statusKey || !STATUS_MAP[statusKey]) continue;
    const buildMatch = updated.match(/build\s+(\d+)/i);
    const dateMatch = updated.match(/(\d{4}-\d{2}-\d{2})/);
    const notesRaw = notesParts.join("|");
    const fpsMatch = notesRaw.match(/(\d+)\s*fps/i);
    rows.push({
      title: plain(title),
      gameVersion: plain(gameVersion),
      state: STATUS_MAP[statusKey],
      build: buildMatch ? buildMatch[1] : null,
      reportedOn: dateMatch?.[1] || null,
      date: dateMatch ? dateMatch[1] : todayIso(),
      notes: plain(notesRaw),
      fps: fpsMatch ? fpsMatch[1] : null,
      sourceUrl: WIKI_URL,
    });
  }
  return rows;
};

const confidenceFor = (reports) => {
  if (reports >= 30) return "high";
  if (reports >= 10) return "medium";
  if (reports >= 5) return "low";
  return "unknown";
};

export const runEmulation = async () => {
  const gamesDoc = await readJson("games");

  const games = gamesDoc.games || [];

  const review = [];
  let changed = false;
  let wikiRows = [];

  try {
    const { text, status, stale } = await fetchText(WIKI_URL, {
      cacheKey: "eglantine-wiki",
      ttlMs: 2 * 60 * 60 * 1000,
      timeoutMs: 30000,
    });
    if (status !== 200 || stale) throw new Error("Wiki unavailable or stale, HTTP " + status);
    wikiRows = parseWiki(text);
    if (!wikiRows.length) throw new Error("No compatibility rows parsed");
    logStep(`emulation: parsed ${wikiRows.length} Eglantine wiki rows`);
  } catch (error) {
    review.push({
      kind: "source", refreshFailed: true,
      title: "Eglantine wiki refresh failed",
      detail: error.message,
      url: WIKI_URL,
    });
  }

  for (const row of wikiRows) {
    const key = normalizeTitle(row.title);
    const game = games.find(
      (item) => normalizeTitle(item.name) === key || (item.aliases || []).some((alias) => normalizeTitle(alias) === key)
    );
    if (!game) {
      review.push({
        kind: "game",
        title: `Eglantine tracks ${row.title}`,
        detail: `The wiki reports ${row.state} on build ${row.build || "unknown"}; there is no game row yet.`,
        url: row.sourceUrl,
      });
      continue;
    }

    if (game.releasedOn && (game.releasedOn > nowIso().slice(0,10) || row.date < game.releasedOn)) {
      review.push({kind:"game",title:"Pre-release PC result: " + game.name, detail:"Confirm the retail build before applying this result."});
      continue;
    }
    const before = JSON.stringify(game.pcLane);
    const sameBuild = game.pcLane.best?.project === "Eglantine" && game.pcLane.best.build === row.build;
    const reports = sameBuild ? Number(game.pcLane.reports || 0) : 0;
    const knownFps = row.fps || (sameBuild && game.pcLane.best?.fps) || "Unknown";
    const evidence = addEvidence(
      addEvidence(game.pcLane.evidence, {
        id: "eglantine-wiki",
        tier: 1,
        name: "Eglantine compatibility wiki",
        url: WIKI_URL,
        kind: "wiki",
        observedOn: row.date,
      }),
      row.build
        ? {
            id: `eglantine-build-${row.build}`,
            tier: 0,
            name: `Eglantine build ${row.build}`,
            url: `https://github.com/Djihads80/Eglantine/releases/tag/build-${row.build}`,
            kind: "release",
            observedOn: row.date,
          }
        : {
            id: "eglantine-releases",
            tier: 0,
            name: "Eglantine releases",
            url: "https://github.com/Eglantine-Community/Eglantine/releases",
            kind: "release",
            observedOn: row.date,
          }
    );

    game.pcLane = {
      ...game.pcLane,
      state: row.state,
      best: {
        project: "Eglantine",
        build: row.build || "unknown",
        gpu: (sameBuild && game.pcLane.best?.gpu) || "Unknown",
        fps: knownFps,
      },
      confidence: confidenceFor(reports),
      reports,
      summary:
        sameBuild && game.pcLane.state === row.state
          ? game.pcLane.summary
          : `${game.name} is ${row.state === "ingame" ? "in-game" : row.state} on Eglantine build ${row.build || "unknown"}.`,
      notes: row.notes || (sameBuild && game.pcLane.notes) || "Eglantine compatibility table.",
      evidence,
    };
    game.checkedAt = nowIso();

    if (before !== JSON.stringify(game.pcLane)) {
      changed = true;
      review.push({
        kind: "game",
        title: `${game.name} PC lane changed`,
        detail: `Eglantine wiki now reports ${row.state} on build ${row.build || "unknown"} (${row.date}).`,
        url: WIKI_URL,
      });
    }

  }

  if (changed) {
    gamesDoc.updatedAt = nowIso();
    await writeJsonIfChanged("games", gamesDoc);
  }

  logStep(`emulation: ${wikiRows.length} wiki rows`);
  return review;
};
