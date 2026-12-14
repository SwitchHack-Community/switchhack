import {
  addEvidence,
  fetchJson,
  fetchText,
  logStep,
  normalizeTitle,
  nowIso,
  readJson,
  todayIso,
  writeJsonIfChanged,
} from "../lib/refresh-utils.mjs";

const WIKI_URL = "https://raw.githubusercontent.com/wiki/Eglantine-Community/Eglantine/Game-Compatibility.md";
const RELEASES_URL = "https://api.github.com/repos/Eglantine-Community/Eglantine/releases?per_page=10";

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

const parseWiki = (markdown) => {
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

const ensureBuild = (builds, row) => {
  if (!row.build) return null;
  const id = `eglantine-${row.build}`;
  let build = builds.find((item) => item.id === id);
  if (!build) {
    build = {
      id,
      project: "Eglantine",
      version: row.build,
      publishedOn: row.date,
      downloads: 0,
      results: {},
      evidence: [
        {
          id: `eglantine-build-${row.build}`,
          tier: 0,
          name: `Eglantine build ${row.build}`,
          url: `https://github.com/Djihads80/Eglantine/releases/tag/build-${row.build}`,
          kind: "release",
          observedOn: row.date,
        },
      ],
    };
    builds.push(build);
  }
  return build;
};

export const runEmulation = async () => {
  const gamesDoc = await readJson("games");
  const buildsDoc = await readJson("builds");
  const games = gamesDoc.games || [];
  const builds = buildsDoc.builds || [];
  const review = [];
  let changed = false;
  let wikiRows = [];

  try {
    const { text } = await fetchText(WIKI_URL, {
      cacheKey: "eglantine-wiki",
      ttlMs: 2 * 60 * 60 * 1000,
      timeoutMs: 30000,
    });
    wikiRows = parseWiki(text);
    logStep(`emulation: parsed ${wikiRows.length} Eglantine wiki rows`);
  } catch (error) {
    review.push({
      kind: "source",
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

    const before = JSON.stringify(game.pcLane);
    const reports = Number(game.pcLane.reports || 0);
    const knownFps = row.fps || game.pcLane.best?.fps || "Unknown";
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
        build: row.build || game.pcLane.best?.build || "unknown",
        gpu: game.pcLane.best?.gpu || "Unknown",
        fps: knownFps,
      },
      confidence: confidenceFor(reports),
      reports,
      summary:
        game.pcLane.state === row.state
          ? game.pcLane.summary
          : `${game.name} is ${row.state === "ingame" ? "in-game" : row.state} on Eglantine build ${row.build || "unknown"}.`,
      notes: row.notes || game.pcLane.notes,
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

    const build = ensureBuild(builds, row);
    if (build) {
      const result = {
        state: row.state,
        fps: knownFps,
        reports,
        confidence: confidenceFor(reports),
      };
      const previous = JSON.stringify(build.results[game.slug]);
      build.results[game.slug] = result;
      if (previous !== JSON.stringify(result)) changed = true;
    }
  }

  try {
    const { json } = await fetchJson(RELEASES_URL, {
      cacheKey: "eglantine-releases",
      ttlMs: 20 * 60 * 1000,
      timeoutMs: 30000,
    });
    const releases = Array.isArray(json) ? json : [];
    for (const release of releases.slice(0, 10)) {
      const tag = release.tag_name || release.name;
      if (!tag) continue;
      const id = `eglantine-${tag}`;
      const exists = builds.find((item) => item.id === id);
      if (exists) {
        const downloads = (release.assets || []).reduce((sum, asset) => sum + Number(asset.download_count || 0), 0);
        if (exists.downloads !== downloads || exists.publishedOn !== (release.published_at || "").slice(0, 10)) {
          exists.downloads = downloads;
          exists.publishedOn = (release.published_at || exists.publishedOn).slice(0, 10);
          changed = true;
        }
        continue;
      }
      builds.push({
        id,
        project: "Eglantine",
        version: tag,
        publishedOn: (release.published_at || todayIso()).slice(0, 10),
        downloads: (release.assets || []).reduce((sum, asset) => sum + Number(asset.download_count || 0), 0),
        results: {},
        evidence: [
          {
            id: `eglantine-release-${tag}`,
            tier: 0,
            name: `Eglantine ${tag}`,
            url: `https://github.com/Eglantine-Community/Eglantine/releases/tag/${tag}`,
            kind: "release",
            observedOn: (release.published_at || todayIso()).slice(0, 10),
          },
        ],
      });
      changed = true;
    }
  } catch (error) {
    review.push({
      kind: "source",
      title: "Eglantine releases refresh failed",
      detail: error.message,
      url: "https://github.com/Eglantine-Community/Eglantine/releases",
    });
  }

  if (changed) {
    gamesDoc.updatedAt = nowIso();
    buildsDoc.updatedAt = nowIso();
    await writeJsonIfChanged("games", gamesDoc);
    await writeJsonIfChanged("builds", buildsDoc);
  }

  logStep(`emulation: ${wikiRows.length} wiki rows, ${builds.length} builds`);
  return review;
};
