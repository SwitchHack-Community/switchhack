const HOUR = 3600000;
export const WINDOW_DAYS = 30;
const iso = ms => new Date(ms).toISOString();

// /new is newest first. Read the entire page that overlaps saved history,
// never treating a sticky as evidence that we've caught up.
export async function readWindow({ sub, previous, readPage, now = Date.now(), maxPages = 60 }) {
  const known = new Set(previous.posts?.filter(p => p.subreddit === sub).map(p => p.id));
  const state = previous.subreddits?.find(s => s.name === sub) || {};
  const last = state.checkedAt || previous.collectedAt;
  const date = new Date(now);
  const overnight = date.getHours() >= 2 && date.getHours() < 5
    && new Date(state.lastReconciledAt).toDateString() !== date.toDateString();
  const due = (at, hours) => !Number.isFinite(Date.parse(at)) || now - Date.parse(at) >= hours * HOUR;
  const since = now - WINDOW_DAYS * 24 * HOUR;
  const cutoffs = { latest: now, recent: now - 48 * HOUR, week: now - 168 * HOUR, deep: since };
  const seen = new Map(), cursors = new Set();
  // The legacy scroller only captured a few hundred rows per sub. Fill the
  // initial gap once. Catch up after a missed night (e.g. a sleeping Mac).
  const backfill = !state.checkedAt || !known.size || due(state.lastReconciledAt, 30);
  let mode = backfill || overnight ? "deep" : "latest";
  let cursor = null, pages = 0, overlap = false, oldest = Infinity, newest = -Infinity;
  for (;;) {
    if (pages >= maxPages || cursors.has(cursor)) throw Error("Reddit pagination incomplete");
    cursors.add(cursor);
    const { posts, next } = await readPage(cursor);
    pages++;
    const size = seen.size;
    for (const post of posts) {
      const time = Date.parse(post?.createdAt);
      if (!post?.id || !Number.isFinite(time) || post.subreddit !== sub) throw Error("Invalid Reddit listing");
      if (seen.has(post.id)) continue;
      seen.set(post.id, post);
      if (post.pinned) continue;
      oldest = Math.min(oldest, time);
      newest = Math.max(newest, time);
      if (known.has(post.id)) overlap = true;
    }
    if (size === seen.size) throw Error("Reddit listing empty or stalled");
    if (mode === "latest" && newest >= now - 24 * HOUR) {
      if (due(state.lastOlderAt || last, 6)) mode = "week";
      else if (due(state.lastRecentAt || last, 2)) mode = "recent";
    }
    if (oldest <= since || (overlap && oldest <= cutoffs[mode])) break;
    if (!next) {
      if (!Number.isFinite(oldest)) throw Error("No ordinary Reddit posts");
      if (pages === 1 && seen.size < known.size)
        throw Error("Missing Reddit continuation");
      break;
    }
    cursor = next;
  }
  const posts = [...seen.values()].filter(p => Date.parse(p.createdAt) >= since);
  return {
    posts,
    checks: {
      mode, pages, fresh: seen.size, checkedAt: iso(now),
      newPosts: posts.filter(p => !known.has(p.id)).length,
      lastRecentAt: mode !== "latest" ? iso(now) : state.lastRecentAt || last || iso(now),
      lastOlderAt: ["week", "deep"].includes(mode) ? iso(now) : state.lastOlderAt || last || iso(now),
      lastReconciledAt: mode === "deep" ? iso(now) : state.lastReconciledAt || null,
    },
  };
}
