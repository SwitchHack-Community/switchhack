import { logStep, readJson, todayIso, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

/* Five weeks: one full week to compare, with room for missed runs. */
const KEEP_DAYS = 35;

/**
 * Keep one download count per project per day, read from projects.json after it refreshes.
 * The last run of a day overwrites that day. The Scene page subtracts a week-old day from
 * the newest one to find the most downloaded project this week. No network calls.
 */
export const runDownloads = async () => {
  const { projects } = await readJson("projects");
  const history = await readJson("downloads").catch(() => ({ days: {} }));
  const checked = projects
    .map((project) => project.checkedAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  const day = todayIso();
  const counts = Object.fromEntries(
    projects.map((project) => {
      const item = project.upstream || project.latest;
      return [
        project.slug,
        {
          version: item.version,
          publishedOn: item.publishedOn,
          releaseId: item.releaseId,
          downloads: Number(item.downloads || 0),
        },
      ];
    }),
  );
  const days = Object.fromEntries(
    Object.entries({ ...history.days, [day]: counts })
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-KEEP_DAYS),
  );
  const changed = await writeJsonIfChanged("downloads", { updatedAt: checked || `${day}T00:00:00Z`, days });
  logStep(`downloads: ${Object.keys(days).length} day(s) kept${changed ? ", updated" : ""}`);
  return [];
};
