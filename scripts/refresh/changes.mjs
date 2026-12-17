import { readPcGames } from "../lib/pc-results.mjs";
import { needsPcReview, selectBuiltGames } from "../lib/selection.mjs";
import { logStep, readJson, readPrevious, todayIso, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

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
  const key = entry.eventId || `${entry.date}|${entry.type}|${entry.title}`;
  if (seen.has(key)) return;
  if (!entry.evidence.length) return;
  seen.add(key);
  entries.push(entry);
};

export const runChanges = async () => {
  const current = {
    firmware: await readJson("firmware"),
    projects: await readJson("projects"),
    games: await readPcGames(),
    bans: await readJson("bans"),
    physical: await readJson("physical").catch(() => ({ titles: [] })),
    changes: await readJson("changes"),
  };
  // The private snapshot seeds this once. After that, the comparison state and
  // its News entries travel in the same write, even across two CI checkouts.
  // Persist only the fields used by this diff. Never copy raw source records.
  const previous = current.changes.comparison || {
    firmware: await readPrevious("firmware"),
    projects: await readPrevious("projects"),
    games: await readPrevious("games"),
    bans: await readPrevious("bans"),
    physical: await readPrevious("physical"),
  };

  if (!previous.firmware || !previous.projects || !previous.games || !previous.bans) {
    logStep("changes: no previous snapshot; skipping diff");
    return [];
  }

  const entries = [];
  const seen = new Set(
    (current.changes.entries || []).map((entry) => entry.eventId || `${entry.date}|${entry.type}|${entry.title}`),
  );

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
      }),
    );
  }

  // Projects
  const oldProjects = byKey(previous.projects.projects, "slug");
  // A durable cursor survives separate --only runs and a fresh runner.
  const cursors = (current.changes.projectCursors ??= {});
  for (const project of current.projects.projects || []) {
    const old = oldProjects.get(project.slug);
    const latest = project.upstream || project.latest;
    const cursor = cursors[project.slug];
    // Initial discovery of an upstream tag is not a change to a community report.
    const prior = project.upstream && !cursor?.upstream ? old?.upstream : cursor || old?.upstream || old?.latest;
    const journal = project.releaseEvents || [];
    const events = journal.filter((event) => event.seq > (cursor?.seq ?? 0));
    const from = events.at(-1)?.version ?? prior?.version;
    if (from && (from !== latest.version || (!events.length && prior.publishedOn !== latest.publishedOn))) {
      events.push({ from, version: latest.version, kind: from === latest.version ? "reissue" : "release" });
    }
    const label = { release: "", rollback: "rollback to ", restored: "restored ", reissue: "republished " };
    for (const event of events) {
      const title = project.name + " " + label[event.kind] + event.version;
      const entry = makeEntry({
        type: "project",
        title,
        diff: "Latest release " + event.from + " → " + event.version + ".",
        touches: [{ label: project.name, href: "/projects/" + project.slug + "/" }],
        evidence: project.evidence.find((e) => e.kind === "release") || evidenceOf(project),
      });
      if (event.seq) entry.eventId = project.slug + ":" + event.seq;
      add(entries, seen, entry);
    }
    if (old && old.stage !== project.stage)
      add(
        entries,
        seen,
        makeEntry({
          type: "project",
          title: project.name + " moved to " + project.stage,
          diff: "Stage " + old.stage + " → " + project.stage + ".",
          touches: [{ label: project.name, href: "/projects/" + project.slug + "/" }],
          evidence: evidenceOf(project),
        }),
      );
    cursors[project.slug] = {
      version: latest.version,
      publishedOn: latest.publishedOn,
      seq: journal.at(-1)?.seq ?? 0,
      upstream: Boolean(project.upstream),
    };
  }

  // Games
  const oldGames = byKey(previous.games.games, "slug");
  const { games: listed } = selectBuiltGames(current.games, await readJson("featured"));
  const oldPages = new Set(previous.pages || oldGames.keys());
  for (const game of listed.filter((game) => !oldPages.has(game.slug))) {
    add(
      entries,
      seen,
      makeEntry({
        type: "game",
        title: game.name + " game page added",
        diff: "Newly indexed title. Check individual results for compatibility.",
        touches: [{ label: game.name, href: "/games/" + game.slug + "/" }],
        evidence: evidenceOf(game.physical) || evidenceOf(game.pcLane) || evidenceOf(game.switchLane),
      }),
    );
  }

  for (const game of current.games.games || []) {
    const old = oldGames.get(game.slug);
    if (!old) continue;
    const pc = game.pcLane;
    const pcState = needsPcReview(pc) ? "unknown" : pc.state;
    const newSource = pc.attributed && old.pcLane?.source !== pc.evidence[0].id;
    if (old.pcLane?.state !== pcState || newSource) {
      add(
        entries,
        seen,
        makeEntry({
          type: "game",
          title: pc.attributed
            ? game.name + " " + ({ playable: "is reported playable", loads: "loads", intro: "reaches the opening",
                ingame: "reaches gameplay" })[pcState] + " on " + pc.best.project
            : `${game.name} PC lane is now ${pcState}`,
          diff: pc.attributed || pcState === "unknown" ? pc.summary :
            `PC state ${old.pcLane?.state || "unknown"} → ${pcState} on ${pc.best?.project || "unknown"} ${pc.best?.build || ""}.`,
          touches: [{ label: game.name, href: `/games/${game.slug}/` }],
          evidence: evidenceOf(game.pcLane),
        }),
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
        }),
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
        }),
      );
    }
  }

  // Physical index
  const oldPhysical = byKey(previous.physical?.titles || [], "slug");
  const newPhysical = (current.physical.titles || []).filter((title) => !oldPhysical.has(title.slug));
  if (newPhysical.length) {
    const entry = makeEntry({
      type: "physical",
      title: `${newPhysical.length} physical release${newPhysical.length === 1 ? "" : "s"} added`,
      diff: `The physical index now covers ${current.physical.titles.length} titles.`,
      touches: [{ label: "Physical", href: "/physical/" }],
      evidence: evidenceOf(newPhysical[0]),
    });
    // Equally sized batches on the same day share a headline, not an identity.
    entry.eventId = `physical:${entry.date}:${newPhysical.map(item => item.slug).sort().join(",")}`;
    add(entries, seen, entry);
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
      }),
    );
  }

  // Unverified community signals stay in the review pipeline.
  if (entries.length) {
    current.changes.entries = [...entries, ...(current.changes.entries || [])];
    current.changes.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  current.changes.comparison = {
    firmware: { releases: current.firmware.releases.map(({ version }) => ({ version })) },
    projects: { projects: current.projects.projects.map(({ slug, stage }) => ({ slug, stage })) },
    games: {
      games: current.games.games.map(({ slug, pcLane, switchLane, physical }) => ({
        slug,
        pcLane: { state: needsPcReview(pcLane) ? "unknown" : pcLane.state, source: pcLane.attributed ? pcLane.evidence[0].id : undefined },
        switchLane: { state: switchLane.state },
        physical: { format: physical.format },
      })),
    },
    pages: listed.map((game) => game.slug),
    physical: { titles: current.physical.titles.map(({ slug }) => ({ slug })) },
    bans: { events: current.bans.events.map(({ id }) => ({ id })) },
  };
  await writeJsonIfChanged("changes", current.changes);

  logStep(`changes: ${entries.length} new entries`);
  return entries.map((entry) => ({
    kind: "change",
    title: entry.title,
    detail: entry.diff,
    url: entry.touches?.[0]?.href || "/changelog/",
  }));
};
