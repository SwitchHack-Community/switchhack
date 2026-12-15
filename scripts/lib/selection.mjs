/**
 * Which games get a page.
 *
 * - featured: the 20 popular ones, whether or not anything is known
 * - watch:    manual additions for anticipated titles
 * - progress: any game with a real Switch or PC result
 * - upcoming: future release date, so the page exists before launch
 *
 * Shared by the build and by the art fetcher, so both agree on the set.
 */

export const isProgressed = (game) => game.switchLane.state !== "unverified" || game.pcLane.state !== "unknown";

export const isUpcoming = (game) => Boolean(game.releasedOn) && Date.parse(game.releasedOn) > Date.now();

export const selectBuiltGames = (gamesDoc, featuredDoc) => {
  const featured = new Map(featuredDoc.games.map((game, index) => [game.slug, { ...game, index }]));
  const watch = new Set(featuredDoc.watch || []);
  const games = (gamesDoc.games || []).filter(
    (game) => featured.has(game.slug) || watch.has(game.slug) || isProgressed(game) || isUpcoming(game)
  );
  const sorted = games.sort(
    (a, b) => (featured.get(a.slug)?.index ?? 999) - (featured.get(b.slug)?.index ?? 999) || a.name.localeCompare(b.name)
  );
  return { featured, watch, games: sorted };
};
