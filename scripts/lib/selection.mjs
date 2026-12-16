/**
 * Which games get a page.
 *
 * - featured: the 20 popular ones, whether or not anything is known
 * - watch:    manual additions for anticipated titles
 * - published: previously indexed catalog entries, even after launch
 * - progress: any game with a real Switch or PC result
 * - upcoming: future release date, so the page exists before launch
 *
 * Shared by the build and by the art fetcher, so both agree on the set.
 */

export function needsPcReview(lane) {
  return /^Community reports/.test(lane.notes) && !lane.reviewedOn && !lane.evidence.some(item => item.tier === 0);
}

export const isProgressed = (game) => game.switchLane.state !== "unverified" || game.pcLane.state !== "unknown";

export const isUpcoming = (game) => Boolean(game.releasedOn) && Date.parse(game.releasedOn) >= Date.parse(new Date().toISOString().slice(0, 10));

export const selectBuiltGames = (gamesDoc, featuredDoc) => {
  const featured = new Map(featuredDoc.games.map((game, index) => [game.slug, { ...game, index }]));
  const watch = new Set(featuredDoc.watch || []);
  const games = (gamesDoc.games || []).filter(
    (game) => game.published === true || featured.has(game.slug) || watch.has(game.slug) || isProgressed(game) || isUpcoming(game)
  );
  const sorted = games.sort(
    (a, b) => (featured.get(a.slug)?.index ?? 999) - (featured.get(b.slug)?.index ?? 999) || a.name.localeCompare(b.name)
  );
  return { featured, watch, games: sorted };
};
