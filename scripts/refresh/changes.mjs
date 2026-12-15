import {
  logStep,
  readJson,
  readPrevious,
  todayIso,
  writeJsonIfChanged,
} from "../lib/refresh-utils.mjs";

const byKey = (items, key) => new Map((items || []).map((item) => [item[key], item]));

const evidenceOf = (item) => (item && Array.isArray(item.evidence) && item.evidence[0]) || null;

const makeEntry = ({ type, title, diff, touches, evidence }) => ({
  date: todayIso(),
  type,
  title,
  diff,
  touches,
  evidence: evidence ? [evidence] : [],
});

const add = (entries, seen, entry) => {
  const key = `${entry.date}|${entry.type}|${entry.title}`;
  if (seen.has(key)) return;
  if (!entry.evidence.length) return;
  seen.add(key);
  entries.push(entry);
};

export const runChanges = async () => {
  const current = {
    firmware: await readJson("firmware"),
    projects: await readJson("projects"),
    games: await readJson("games"),
    bans: await readJson("bans"),
    physical: await readJson("physical").catch(() => ({ titles: [] })),
    changes: await readJson("changes"),
    community: await readJson("community").catch(() => null),
  };
  const previous = {
    firmware: await readPrevious("firmware"),
    projects: await readPrevious("projects"),
    games: await readPrevious("games"),
    bans: await readPrevious("bans"),
    physical: await readPrevious("physical"),
    changes: await readPrevious("changes"),
    community: await readPrevious("community"),
  };

  if (!previous.firmware || !previous.projects || !previous.games || !previous.bans) {
    logStep("changes: no previous snapshot; skipping diff");
    return [];
  }

  const entries = [];
  const seen = new Set((current.changes.entries || []).map((entry) => `${entry.date}|${entry.type}|${entry.title}`));

  // Firmware
  const oldFirmware = byKey(previous.firmware.releases, "version");
  for (const release of current.firmware.releases || []) {
    if (oldFirmware.has(release.version)) continue;
    add(
      entries,
      seen,
      makeEntry({
        type: "firmware",
        title: `Firmware ${release.version} added`,
        diff: `Official release date ${release.releasedOn}. The hack verdict is ${release.state}.`,
        touches: [
          { label: "Check", href: "/check/" },
          { label: "Answer", href: "/" },
        ],
        evidence: evidenceOf(release),
      })
    );
  }

  // Projects
  const oldProjects = byKey(previous.projects.projects, "slug");
  for (const project of current.projects.projects || []) {
    const old = oldProjects.get(project.slug);
    if (!old) continue;
    const versionChanged = old.latest?.version !== project.latest?.version;
    const stageChanged = old.stage !== project.stage;
    if (!versionChanged && !stageChanged) continue;
    add(
      entries,
      seen,
      makeEntry({
        type: "project",
        title: versionChanged ? `${project.name} ${project.latest.version}` : `${project.name} moved to ${project.stage}`,
        diff: versionChanged
          ? `Latest release ${old.latest?.version || "unknown"} → ${project.latest.version}; downloads ${project.latest.downloads}.`
          : `Stage ${old.stage} → ${project.stage}; score ${old.score} → ${project.score}.`,
        touches: [{ label: project.name, href: `/projects/${project.slug}/` }],
        evidence: evidenceOf(project),
      })
    );
  }

  // Games
  const oldGames = byKey(previous.games.games, "slug");
  const newGames = (current.games.games || []).filter((game) => !oldGames.has(game.slug));
  if (newGames.length) {
    const first = newGames[0];
    add(
      entries,
      seen,
      makeEntry({
        type: "game",
        title: `${newGames.length} game page${newGames.length === 1 ? "" : "s"} added`,
        diff: `New indexed pages include ${newGames
          .slice(0, 3)
          .map((game) => game.name)
          .join(", ")}${newGames.length > 3 ? ` and ${newGames.length - 3} more` : ""}. Unverified lanes stay marked unknown.`,
        touches: [{ label: "Games", href: "/games/" }],
        evidence: evidenceOf(first.physical) || evidenceOf(first.pcLane) || evidenceOf(first.switchLane),
      })
    );
  }

  for (const game of current.games.games || []) {
    const old = oldGames.get(game.slug);
    if (!old) continue;
    if (old.pcLane?.state !== game.pcLane?.state) {
      add(
        entries,
        seen,
        makeEntry({
          type: "game",
          title: `${game.name} PC lane is now ${game.pcLane.state}`,
          diff: `PC state ${old.pcLane?.state || "unknown"} → ${game.pcLane.state} on ${game.pcLane.best?.project || "unknown"} ${game.pcLane.best?.build || ""}.`,
          touches: [{ label: game.name, href: `/games/${game.slug}/` }],
          evidence: evidenceOf(game.pcLane),
        })
      );
    }
    if (old.switchLane?.state !== game.switchLane?.state) {
      add(
        entries,
        seen,
        makeEntry({
          type: "game",
          title: `${game.name} Switch lane is now ${game.switchLane.state}`,
          diff: `Switch state ${old.switchLane?.state || "unknown"} → ${game.switchLane.state}.`,
          touches: [{ label: game.name, href: `/games/${game.slug}/` }],
          evidence: evidenceOf(game.switchLane),
        })
      );
    }
    if (old.physical?.format !== game.physical?.format) {
      add(
        entries,
        seen,
        makeEntry({
          type: "physical",
          title: `${game.name} physical format corrected`,
          diff: `Format ${old.physical?.format || "unknown"} → ${game.physical.format}.`,
          touches: [{ label: game.name, href: `/games/${game.slug}/` }],
          evidence: evidenceOf(game.physical),
        })
      );
    }
  }

  // Physical index
  const oldPhysical = byKey((previous.physical?.titles || []), "slug");
  const newPhysical = (current.physical.titles || []).filter((title) => !oldPhysical.has(title.slug));
  if (newPhysical.length) {
    add(
      entries,
      seen,
      makeEntry({
        type: "physical",
        title: `${newPhysical.length} physical release${newPhysical.length === 1 ? "" : "s"} added`,
        diff: `The physical index now covers ${current.physical.titles.length} titles.`,
        touches: [{ label: "Physical", href: "/physical/" }],
        evidence: evidenceOf(newPhysical[0]),
      })
    );
  }

  // Bans
  const oldBans = byKey(previous.bans.events, "id");
  for (const event of current.bans.events || []) {
    if (oldBans.has(event.id)) continue;
    add(
      entries,
      seen,
      makeEntry({
        type: "ban",
        title: `Ban ledger: ${event.kind} ${event.code === "unknown" ? "" : event.code}`.trim(),
        diff: event.summary,
        touches: [{ label: "Bans", href: "/bans/" }],
        evidence: evidenceOf(event),
      })
    );
  }

  // Community (Reddit) signal flips, for every game that has a row here. The
  // build drops entries whose page is not generated, so a non-featured game that
  // already has a page still gets its update. The post is the evidence.
  if (current.community && previous.community) {
    const knownSlugs = new Set((current.games.games || []).map((game) => game.slug));
    const oldSignals = new Map((previous.community.games || []).map((game) => [game.slug, game.signal]));
    for (const game of current.community.games || []) {
      if (!knownSlugs.has(game.slug)) continue;
      const before = oldSignals.get(game.slug);
      if (!before || before === game.signal) continue;
      const sample = (game.samples || [])[0];
      add(
        entries,
        seen,
        makeEntry({
          type: "game",
          title: `Community reports on ${game.name} are now ${game.signal}`,
          diff: `Reddit signal ${before} → ${game.signal} across ${game.mentions} mention${game.mentions === 1 ? "" : "s"} in 30 days${sample ? `; latest thread “${sample.title}”` : ""}.`,
          touches: [{ label: game.name, href: `/games/${game.slug}/` }],
          evidence: sample
            ? {
                id: sample.id,
                tier: 2,
                name: `r/${sample.subreddit || "switch2hacks"} thread`,
                url: sample.url,
                kind: "report",
                observedOn: sample.createdAt.slice(0, 10),
              }
            : null,
        })
      );
    }
  }

  if (entries.length) {
    current.changes.entries = [...entries, ...(current.changes.entries || [])];
    current.changes.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    await writeJsonIfChanged("changes", current.changes);
  }

  logStep(`changes: ${entries.length} new entries`);
  return entries.map((entry) => ({
    kind: "change",
    title: entry.title,
    detail: entry.diff,
    url: entry.touches?.[0]?.href || "/changelog/",
  }));
};
