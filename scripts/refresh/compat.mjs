import {
  addEvidence,
  fetchText,
  logStep,
  normalizeTitle,
  nowIso,
  readJson,
  writeJsonIfChanged,
} from "../lib/refresh-utils.mjs";

/**
 * Maintainer compatibility tables → data/compat.json (+ games.json verdicts).
 *
 * Each source is a hand-maintained list in a project repo: a tier-0 claim by the
 * people who actually boot the games. Tables disagree because they test
 * different loaders on different hosts. Keep the last result and request
 * review when labelled sources disagree.
 * Only labelled rows are applied. A title with no row keeps its verdict.
 */

const plain = (value) =>
  String(value || "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const isDivider = (cell) => /^:?-{2,}:?$/.test(cell.replace(/\s/g, ""));
const isHeader = (cell) => /^(title|game)$/i.test(plain(cell));

const tableRows = (markdown) => {
  const rows = [];
  let section = "";
  for (const line of markdown.split("\n")) {
    const heading = line.match(/^#{2,3}\s+(.+)$/);
    if (heading) {
      section = plain(heading[1]);
      continue;
    }
    if (!line.trim().startsWith("|")) continue;
    const cells = line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
    if (cells.length < 3) continue;
    if (cells.every((cell) => isDivider(cell))) continue;
    rows.push({ cells, section });
  }
  return rows;
};

const SWITCH_STATE = [
  [/^working$/i, "yes"],
  [/^playable$/i, "yes"],
  [/^plays?\b/i, "yes"],
  [/^in-?game$/i, "partly"],
  [/^menus?$/i, "partly"],
  [/^boots?$/i, "partly"],
  [/^partly|^partially|^issues/i, "partly"],
  [/^broken$|^not working|^doesn'?t work|^no$/i, "no"],
  [/^untested|^not tested|^unknown$/i, "unverified"],
];

const stateFor = (status) => {
  for (const [pattern, state] of SWITCH_STATE) if (pattern.test(status)) return state;
  return "unverified";
};

/* ------------------------------------------------------------------ */
/* Adapters                                                            */
/* ------------------------------------------------------------------ */

const SOURCES = [
  {
    id: "n-launcher",
    name: "N Launcher compatibility list",
    short: "N Launcher",
    url: "https://raw.githubusercontent.com/davidkalil10/n-launcher/main/docs/COMPATIBILITY.md",
    repo: "https://github.com/davidkalil10/n-launcher",
    releases: "https://github.com/davidkalil10/n-launcher/releases",
    parse: (markdown) =>
      tableRows(markdown)
        .filter(({ cells }) => !isHeader(cells[0]))
        .map(({ cells, section }) => {
          const [title, format, status, version, ...notes] = cells;
          return {
            title: plain(title),
            lane: /switch 1/i.test(section) ? "switch1" : "switch2",
            format: plain(format),
            status: plain(status),
            version: plain(version),
            notes: plain(notes.join(" | ")).slice(0, 600),
          };
        }),
  },
  {
    id: "nx2-over-civ7",
    name: "nx2-over-civ7 test list",
    short: "nx2-over-civ7",
    url: "https://raw.githubusercontent.com/superzeldalink/nx2-over-civ7/main/README.md",
    repo: "https://github.com/superzeldalink/nx2-over-civ7",
    releases: "https://github.com/superzeldalink/nx2-over-civ7/releases",
    parse: (markdown) =>
      tableRows(markdown)
        .filter(
          ({ cells }) => cells.length >= 4 && !isHeader(cells[0]) && /\d{4}\s*[0-9a-f]{4,}/i.test(cells[1] || ""),
        )
        .map(({ cells }) => ({
          title: plain(cells[0]),
          lane: "switch2",
          format: "",
          status: plain(cells[2]),
          version: "",
          notes: plain(cells[3]).slice(0, 600),
        })),
  },
  {
    id: "kanso",
    name: "Kanso compatibility list",
    short: "Kanso",
    url: "https://raw.githubusercontent.com/v0lumehi/kanso/main/docs/compatibility.md",
    repo: "https://github.com/v0lumehi/kanso",
    releases: "https://github.com/v0lumehi/kanso/releases",
    parse: (markdown) => {
      const build = markdown.match(/Last update:\s*(.+?),\s*(\d{4}-\d{2}-\d{2})/i);
      const version = build ? plain(build[1]).replace(/^Kanso\s*/i, "") : "";
      return tableRows(markdown)
        .filter(({ cells }) => !isHeader(cells[0]))
        .map(({ cells, section }) => {
          const [title, , status, ...notes] = cells;
          return {
            title: plain(title),
            lane: /switch 1/i.test(section) ? "switch1" : "switch2",
            format: "",
            status: plain(status),
            version,
            notes: plain(notes.join(" | ")).slice(0, 600),
          };
        })
        .filter((row) => row.title && row.status);
    },
  },
];

/* ------------------------------------------------------------------ */

const RANK = { yes: 3, partly: 2, no: 1, unverified: 0 };
const mergeState = (states) => {
  let best = "unverified";
  for (const state of states) if (RANK[state] > RANK[best]) best = state;
  return best;
};

const titleKeys = (game) => [normalizeTitle(game.name), ...(game.aliases || [])].map(normalizeTitle);

export const runCompat = async () => {
  const gamesDoc = await readJson("games");
  const games = gamesDoc.games || [];
  const review = [];
  const now = nowIso();
  const today = now.slice(0, 10);

  const prior = await readJson("compat");
  const sourceDocs = [];
  const rows = [];

  for (const source of SOURCES) {
    let parsed = [];
    let status = 0;
    let fetchedAt;
    try {
      const response = await fetchText(source.url, {
        cacheKey: `compat-${source.id}`,
        ttlMs: 30 * 60 * 1000,
        timeoutMs: 30000,
      });
      status = response.status;
      if (status !== 200 || response.stale) throw new Error(`HTTP ${status}`);
      fetchedAt = response.fetchedAt || now;
      parsed = source.parse(response.text, "").filter((row) => row.title && row.status);
      logStep(`compat: ${parsed.length} rows from ${source.name}`);
    } catch (error) {
      review.push({
        kind: "source",
        refreshFailed: true,
        title: `${source.name} failed`,
        detail: error.message,
        url: source.url,
      });
    }
    const rowsForSource = parsed
      .map((row) => ({ ...row, state: stateFor(row.status), source: source.id }))
      .filter((row) => row.state !== "unverified" || /not tested|untested/i.test(row.status));
    if (!rowsForSource.length) {
      if (status === 200)
        review.push({ kind: "source", refreshFailed: true, title: source.name + " has no usable rows" });
      // Retain the last good rows, including contrary evidence during an outage.
      rowsForSource.push(
        ...prior.rows.filter((row) => row.source === source.id).map((row) => ({ ...row, stale: true })),
      );
    }
    rows.push(...rowsForSource);
    sourceDocs.push({
      id: source.id,
      name: source.name,
      url: source.url,
      repo: source.repo,
      tier: 0,
      status,
      rows: rowsForSource.length,
      verifiedAt: rowsForSource.some(r => !r.stale) ? fetchedAt : prior.sources.find(s => s.id === source.id)?.verifiedAt,
    });
  }

  const evidenceFor = (sourceId) => {
    const source = SOURCES.find((item) => item.id === sourceId);
    if (!source) return [];
    return [
      {
        id: `${source.id}-compat-list`,
        tier: 0,
        name: `${source.name} (maintainer table)`,
        url: source.url,
        kind: "repo",
        observedOn: today,
      },
      {
        id: `${source.id}-repo`,
        tier: 0,
        name: `${source.name.split(" compatibility")[0]} repository`,
        url: source.repo,
        kind: "repo",
        observedOn: today,
      },
      {
        id: `${source.id}-releases`,
        tier: 0,
        name: `${source.name.split(" compatibility")[0]} releases`,
        url: source.releases,
        kind: "release",
        observedOn: today,
      },
    ];
  };

  let changed = false;
  const applied = [];

  for (const game of games) {
    const keys = titleKeys(game);
    const own = rows.filter((row) => keys.includes(normalizeTitle(row.title)));
    if (!own.length) continue;

    // A Switch 1 row proves the Switch 1 build, not a separate "Switch 2 Edition" SKU.
    const usable = own.filter((row) => !(row.lane === "switch1" && /switch 2 edition/i.test(game.name)));
    if (!usable.length) continue;

    if (game.releasedOn && game.releasedOn > today) {
      review.push({
        kind: "game",
        title: "Pre-release console result: " + game.name,
        detail: "Confirm the edition and retail build before publishing.",
      });
      continue;
    }
    const labelled = usable.filter((row) => row.state !== "unverified");
    if (new Set(labelled.map((row) => row.state)).size > 1) {
      review.push({
        kind: "game",
        title: "Compatibility conflict: " + game.name,
        detail: labelled.map((row) => row.source + " " + row.version + " " + row.state).join(", "),
      });
      // A conflict must not flip the verdict. A new version of the same
      // source can still update the existing method when its result agrees.
      const lane = game.switchLane;
      const matching = labelled.find(
        (row) =>
          !row.stale &&
          row.version &&
          row.state === lane?.state &&
          lane.method?.startsWith(SOURCES.find((source) => source.id === row.source).short + " "),
      );
      if (matching) {
        const name = SOURCES.find((source) => source.id === matching.source).short;
        const method = name + " " + matching.version;
        if (lane.method !== method) {
          lane.summary = lane.summary.replace(lane.method, method);
          lane.method = method;
          changed = true;
        }
      }
      continue;
    }
    const active = labelled.filter((row) => !row.stale);
    if (!active.length) continue;
    const state = mergeState(active.map((row) => row.state));
    if (state === "unverified") continue;
    const best = active.slice().sort((a, b) => RANK[b.state] - RANK[a.state])[0];
    const before = game.switchLane?.state;
    const source = SOURCES.find((item) => item.id === best.source);
    const method = (source.short + " " + (best.version || "unknown")).trim();
    if (before === state && (game.switchLane.method === method || !best.version)) {
      // Still refresh evidence, so the source stays visible on the page.
      const lane = game.switchLane || {};
      let evidence = lane.evidence || [];
      for (const row of active)
        for (const entry of evidenceFor(row.source)) evidence = addEvidence(evidence, entry);
      if (JSON.stringify(evidence) !== JSON.stringify(lane.evidence)) {
        game.switchLane = { ...lane, evidence };
        changed = true;
      }
      continue;
    }

    const lane = game.switchLane || {};
    const placeholder = /not verified yet|needs a public source/i.test(`${lane.summary || ""} ${lane.notes || ""}`);
    let evidence = lane.evidence || [];
    for (const row of active) for (const entry of evidenceFor(row.source)) evidence = addEvidence(evidence, entry);

    game.switchLane = {
      ...lane,
      state,
      method,
      summary:
        placeholder || before !== state || method !== lane.method
          ? `${game.name} is ${best.status.toLowerCase()} on ${source?.short || "the maintainer list"} ${best.version || "unknown"}.`
          : lane.summary,
      notes: best.notes || lane.notes,
      evidence,
    };
    game.checkedAt = now;
    changed = true;
    if (before === state) continue;
    applied.push({
      title: game.name,
      slug: game.slug,
      from: before,
      to: state,
      source: best.source,
      version: best.version,
    });
    review.push({
      kind: "game",
      title: `${game.name}: Switch lane ${before} → ${state}`,
      detail: `${source?.name || best.source} labels it “${best.status}” on ${best.version || "unknown"} (${best.lane}).`,
      url: `/games/${game.slug}/`,
    });
  }

  const doc = {
    updatedAt: now,
    sources: sourceDocs,
    counts: {
      rows: rows.length,
      bySource: Object.fromEntries(sourceDocs.map((item) => [item.id, item.rows])),
      matched: applied.length,
      yes: rows.filter((row) => row.state === "yes").length,
      partly: rows.filter((row) => row.state === "partly").length,
      no: rows.filter((row) => row.state === "no").length,
    },
    rows,
  };

  await writeJsonIfChanged("compat", doc);
  if (changed) {
    gamesDoc.updatedAt = now;
    await writeJsonIfChanged("games", gamesDoc);
  }

  logStep(
    `compat: ${rows.length} rows from ${sourceDocs.length} lists, ${applied.length} verdict changes, ${rows.length ? "" : "no rows "}(${sourceDocs.map((item) => `${item.id}:${item.rows}`).join(", ")})`,
  );
  return review;
};
