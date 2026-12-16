import { readPcGames } from "../lib/pc-results.mjs";
import { logStep, nowIso, readJson, writeJsonIfChanged } from "../lib/refresh-utils.mjs";
import { selectBuiltGames } from "../lib/selection.mjs";
import { GAME_ALIASES } from "../lib/aliases.mjs";

/**
 * community + gbatemp + discord → data/pulse.json
 *
 * The raw Reddit and GBAtemp files are private research: they are gitignored and
 * never copied into dist. This step is the interpreter between them and the site.
 * It does not invent a verdict. It answers four plain questions:
 *
 *   1. What is the scene actually talking about, by how many posts and how much
 *      engagement? Recurring names are extracted from post titles, not a fixed
 *      allowlist, so a new tool can surface without a code change.
 *   2. Which of those things already has a page here, and which does not?
 *   3. What is the forum watching, and what are the public Discord rooms doing?
 *   4. What should a human look at next?
 *
 * The derived file stays in Git. Only approved project facts and room
 * metadata render on the site. Raw topic text is excluded from dist/.
 */

const WINDOW_DAYS = 30;
const MAX_TOPICS = 12;
const MAX_HOT = 20;
const MAX_THREADS = 6;
const MAX_BLIND_SPOTS = 8;
const MIN_TOPIC_POSTS = 2;
const MIN_TOPIC_SCORE = 150;

const SUBREDDITS = new Set(["switch2hacks", "switchpirates2", "switchhacks", "switch2", "nintendoswitch2"]);

/* Words that are true but not a topic: they describe every post. */
const STOP = new Set(
  `a an the and or but if then than that this these those i you he she it we they me my your our their
  is are was were be been being am to of in on for with without from by at as into over after before about
  up down out off again more most very can could will would should shall may might must do does did done
  have has had not no yes so just now new get got make made use using via per vs how what why when where who
  which one two three four five six seven eight nine ten first last next another other same own only also
  even still much many lot lots very really pretty quite too enough again ever never always often sometimes
  today yesterday tomorrow day days week weeks month months year years time times thing things people person
  anyone anyone's anyone someone everyone somebody nobody any some all both each every few several
  here there where when why how what who whom whose this that these those
  im i'm ive i've id i'd ill i'll dont don't doesnt doesn't cant can't wont won't isnt isn't thats that's
  lets let's hes he's shes she's theyre they're youre you're weve we've
  please thanks thank hi hello hey ok okay lol edit update updated post posts comment comments
  question questions answer answers help helpful info information news note notes guide guides
  possible impossible anyone anyone's anyone
  release releases released build builds building
  file files card cards save saves copy copies usb
  anyone anybody everything something nothing
  good great best better bad worse worst nice cool awesome amazing
  want wanted need needed try tried trying look looks looking think thought know knows
  going went come came take took give gave see seen say said tell told ask asked
  work works worked working run runs ran running play plays played playing
  get gets getting put puts use used using make makes making
  switch switch2 nintendo console consoles pc game games gaming player players
  edition version versions firmware update
  today week month year
  based people said says
  long story short`
    .split(/\s+/)
    .filter(Boolean)
);

/* Scene vocabulary. Lower-case words here are allowed through as themes.
   Specific product names are deliberately left out: a topic like "Chromium NX"
   should stay a named topic, not dissolve into a generic category. */
const SCENE = new Set(
  `kaihen homebrew recomp recompilation decomp decompilation firmware exploit jailbreak cfw modchip
  emulator emulation launcher loader backup backups nup xci nsp nro hbmenu sysnand emunand nand
  ban banned brick bricked unbrick payload entrypoint
  nx2 ns2
  steam steamdeck vulkan opengl raytracing rtx dlss fsr fps
  port ports native hack hacked hacking mod mods modded
  cartridge keycard eshop donor dumper dumping dump`
    .split(/\s+/)
    .filter(Boolean)
);

/* Words that describe a whole category, not one project. If a slug happens to
   contain one ("xc3-ns2-recomp"), it must not capture every recomp post. */
const GENERIC_ENTITY = new Set(
  `recomp recompilation decomp decompilation emulation emulator homebrew launcher loader
  backup backups port ports native exploit jailbreak cfw modchip firmware update
  switch switch2 nintendo game games project projects tool tools pc console android linux arch fps`
    .split(/\s+/)
    .filter(Boolean)
);

const tokenize = (text) =>
  (String(text || "").match(/[A-Za-z][A-Za-z0-9+.'’-]{1,}/g) || [])
    .map((raw) => ({
      raw: raw.replace(/^['’]|['’]$/g, ""),
      key: raw
        .toLowerCase()
        .replace(/['’]s$/, "")
        .replace(/[^a-z0-9+]/g, ""),
    }))
    .filter((token) => token.key.length >= 3 && token.key.length <= 28);

const displayToken = (token) => (token.raw[0] === token.raw[0].toUpperCase() ? token.raw : token.raw.toLowerCase());

const compactKey = (value) =>
  String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "");

const postWhere = (post) => (post.subreddit ? `r/${post.subreddit}` : "Reddit");

const slimSample = (post) => ({
  id: post.id,
  title: String(post.title || "").slice(0, 180),
  url: post.url,
  where: postWhere(post),
  date: String(post.createdAt || "").slice(0, 10),
  score: Number(post.score || 0),
  comments: Number(post.comments || 0),
});

/* ------------------------------------------------------------------ entities */

const wordsOf = (value) =>
  tokenize(value)
    .map((token) => token.key)
    .filter((key) => !STOP.has(key));

const indexEntities = ({ gamesDoc, featuredDoc, projectsDoc, community }) => {
  const { games } = selectBuiltGames(gamesDoc, featuredDoc);
  const byKey = new Map();

  const put = (keys, entity, { allowGeneric = false } = {}) => {
    for (const key of keys) {
      if (!key || STOP.has(key)) continue;
      if (!allowGeneric && GENERIC_ENTITY.has(key)) continue;
      if (!byKey.has(key)) byKey.set(key, entity);
    }
  };

  /* Projects come first: if a loader shares a name with a game (Seedsow), the
     Scene entry is the thing the homebrew posts are actually about. */
  for (const project of projectsDoc.projects || []) {
    const repoName = String(project.repo || "").split("/").pop() || "";
    const entity = { type: "project", slug: project.slug, name: project.name, href: `/projects/${project.slug}/` };
    put(
      new Set([
        ...wordsOf(project.name),
        ...wordsOf(project.slug.replace(/-/g, " ")),
        ...wordsOf(repoName),
        compactKey(project.name),
        compactKey(project.slug),
      ]),
      entity
    );
  }

  for (const game of games) {
    const entity = { type: "game", slug: game.slug, name: game.name, href: `/games/${game.slug}/` };
    const keys = new Set([
      ...wordsOf(game.name),
      ...wordsOf((game.aliases || []).join(" ")),
      ...wordsOf((GAME_ALIASES[game.slug] || []).join(" ")),
      ...wordsOf(game.slug.replace(/-/g, " ")),
    ]);
    put(keys, entity);
  }

  /* A tool hint that is not a project yet still tells us the topic is known. */
  for (const tool of community?.tools || []) {
    const entity = { type: "tool", slug: null, name: tool.name, href: null, tracked: Boolean(tool.tracked) };
    put([...wordsOf(tool.name), compactKey(tool.name)], entity, { allowGeneric: true });
  }

  return byKey;
};

/* ------------------------------------------------------------------- topics */

// Keep the monthly total for the research board. Weight only the hero ranking.
export const trendWeight = hours => hours <= 48 ? 3 : hours <= 72 ? 2 : hours <= 168 ? 1 : 0.5;

export function trendingProject(posts, projects, readiness, now = Date.now()) {
  const entities = indexEntities({
    projectsDoc: { projects }, gamesDoc: { games: [] }, featuredDoc: { games: [] },
  });
  const eligible = new Set(projects.filter(p =>
    (!p.discovered || readiness[p.slug]?.reviewedOn) && !p.archived && !p.repoStatus &&
    (p.website || p.repoUrl)).map(p => p.slug));
  const totals = new Map();
  const seen = new Set();
  for (const post of posts) {
    const hours = (now - Date.parse(post.createdAt)) / 3600000;
    const id = post.id || post.url;
    if (!id || seen.has(id) || !Number.isFinite(hours) || hours < 0 || hours > WINDOW_DAYS * 24) continue;
    seen.add(id);
    const matches = new Set(tokenize(post.title).map(token => entities.get(token.key)));
    for (const match of matches) {
      if (!match || !eligible.has(match.slug)) continue;
      const row = totals.get(match.slug) || {
        name: match.name, match, mentions: 0, score: 0, weightedScore: 0, lastSeen: "",
      };
      const points = Number(post.score) || 0;
      row.mentions++;
      row.score += points;
      row.weightedScore += points * trendWeight(hours);
      if (post.createdAt > row.lastSeen) {
        row.lastSeen = post.createdAt;
        row.sample = { date: post.createdAt.slice(0, 10) };
      }
      totals.set(match.slug, row);
    }
  }
  return [...totals.values()].filter(p => p.mentions >= MIN_TOPIC_POSTS && p.weightedScore > 0)
    .sort((a, b) => b.weightedScore - a.weightedScore || b.lastSeen.localeCompare(a.lastSeen) ||
      b.mentions - a.mentions || a.name.localeCompare(b.name))[0] || null;
}

const buildTopics = (posts, entities, since) => {
  const topics = new Map();

  for (const post of posts) {
    if (!post.title || Date.parse(post.createdAt) < since) continue;
    const seen = new Set();
    for (const token of tokenize(post.title)) {
      const { key } = token;
      if (STOP.has(key) || SUBREDDITS.has(key) || /^\d+$/.test(key) || seen.has(key)) continue;
      seen.add(key);
      const entry = topics.get(key) || {
        key,
        names: new Map(),
        posts: 0,
        score: 0,
        comments: 0,
        firstSeen: post.createdAt,
        lastSeen: post.createdAt,
        sample: null,
      };
      entry.names.set(displayToken(token), (entry.names.get(displayToken(token)) || 0) + 1);
      entry.posts += 1;
      entry.score += Number(post.score || 0);
      entry.comments += Number(post.comments || 0);
      if (post.createdAt < entry.firstSeen) entry.firstSeen = post.createdAt;
      if (post.createdAt > entry.lastSeen) entry.lastSeen = post.createdAt;
      if (
        !entry.sample ||
        Number(post.score || 0) > entry.sample.score ||
        (Number(post.score || 0) === entry.sample.score && post.createdAt > entry.sample.date)
      ) {
        entry.sample = slimSample(post);
      }
      topics.set(key, entry);
    }
  }

  const ranked = [...topics.values()]
    .map((entry) => {
      const name = [...entry.names.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return {
        key: entry.key,
        name,
        mentions: entry.posts,
        score: entry.score,
        comments: entry.comments,
        firstSeen: entry.firstSeen,
        lastSeen: entry.lastSeen,
        sample: entry.sample,
        match: entities.get(entry.key) || null,
        theme: SCENE.has(entry.key) && !entities.has(entry.key),
      };
    })
    .filter((entry) => {
      if (entry.mentions < MIN_TOPIC_POSTS && entry.score < MIN_TOPIC_SCORE) return false;
      /* A lower-case one-off is usually grammar, not a name. Proper nouns and
         scene vocabulary are allowed through; everything else needs repetition. */
      const capitalised = [...entry.name].some((char) => char >= "A" && char <= "Z");
      if (!capitalised && !entry.theme && !entry.match) return false;
      return entry.mentions >= MIN_TOPIC_POSTS || entry.score >= MIN_TOPIC_SCORE;
    })
    .sort((a, b) => b.mentions - a.mentions || b.score - a.score || a.name.localeCompare(b.name));

  /* The same game often has several short names in the wild (Civ / Civ7). Keep
     the best-ranked one so the board reads as topics, not aliases. */
  const matched = new Set();
  return ranked.filter((topic) => {
    const href = topic.match?.href;
    if (!href) return true;
    if (matched.has(href)) return false;
    matched.add(href);
    return true;
  });
};

const buildHot = (posts, topics, since) => {
  const byKey = new Map(topics.map((topic, index) => [topic.key, { topic, index }]));
  const relevant = [];

  for (const post of posts) {
    if (!post.title || Date.parse(post.createdAt) < since) continue;
    let best = null;
    for (const token of tokenize(post.title)) {
      const found = byKey.get(token.key);
      if (found && (!best || found.index < best.index)) best = found;
    }
    if (!best) continue;
    relevant.push({ post, topic: best.topic });
  }

  const seen = new Set();
  return relevant
    .filter(({ post }) => {
      if (seen.has(post.id)) return false;
      seen.add(post.id);
      return true;
    })
    .sort((a, b) => Number(b.post.score || 0) - Number(a.post.score || 0) || b.post.createdAt.localeCompare(a.post.createdAt))
    .slice(0, MAX_HOT)
    .map(({ post, topic }) => ({
      ...slimSample(post),
      topic: topic.name,
      theme: Boolean(topic.theme),
      match: topic.match,
    }));
};

/* -------------------------------------------------------------------- tools */

const buildTools = (community, entities) => {
  const seen = new Set();
  return (community?.tools || [])
    .filter((tool) => tool && tool.name && tool.mentions >= 3)
    .map((tool) => {
      const keys = wordsOf(tool.name);
      const match = entities.get(compactKey(tool.name)) || keys.map((key) => entities.get(key)).find(Boolean) || null;
      return {
        name: tool.name,
        mentions: Number(tool.mentions || 0),
        tracked: Boolean(tool.tracked) || match?.type === "project",
        match,
        sample: tool.sample ? slimSample(tool.sample) : null,
      };
    })
    .filter((tool) => {
      const key = tool.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.mentions - a.mentions);
};

/* ------------------------------------------------------------------ pc games */

const buildPcGames = (community) =>
  (community?.games || [])
    .filter((game) => game.pc && game.pc.mentions > 0)
    .map((game) => ({
      slug: game.slug,
      name: game.name,
      signal: game.pc.signal,
      mentions: game.pc.mentions,
      works: game.pc.works,
      issues: game.pc.issues,
      asks: game.pc.asks,
      samples: game.pc.samples || [],
    }))
    .sort((a, b) => b.works - a.works || b.mentions - a.mentions || a.name.localeCompare(b.name));

/* ------------------------------------------------------------------ discord */

const buildDiscord = (discords, messages = null) => {
  if (!discords?.servers?.length) return null;
  const rooms = [...discords.servers]
    .filter((server) => server && server.name)
    .map((server) => {
      const recent = (server.history || []).filter(
        (point) => point && point.members && Date.parse(point.at) > Date.now() - 7 * 86400000
      );
      const first = recent[0];
      const change7d = first && first.members ? (Number(server.members || 0) - first.members) / first.members : 0;
      return {
        name: server.name,
        note: server.note || "",
        logo: server.logo || null,
        invite: server.invite || null,
        members: Number(server.members || 0),
        online: Number(server.online || 0),
        change7d: Number.isFinite(change7d) ? change7d : 0,
      };
    })
    .sort((a, b) => b.members - a.members);
  const announcements = (messages?.messages || [])
    .filter((message) => message && !message.missingAt && message.content)
    .slice()
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .slice(0, 12)
    .map((message) => ({
      server: message.server || "Discord",
      text: String(message.content).slice(0, 240),
      url: message.guildId
        ? `https://discord.com/channels/${message.guildId}/${message.channelId}/${message.id}`
        : null,
      date: String(message.createdAt || "").slice(0, 10),
      editedAt: message.editedAt || null,
    }));
  return {
    updatedAt: discords.updatedAt || null,
    servers: rooms.length,
    members: rooms.reduce((sum, room) => sum + room.members, 0),
    online: rooms.reduce((sum, room) => sum + room.online, 0),
    rooms,
    announcements,
  };
};

/* ------------------------------------------------------------------ threads */

const buildThreads = (gbatemp) => {
  if (!gbatemp?.threads?.length) return [];
  const seen = new Set();
  return [...gbatemp.threads]
    .filter((thread) => thread && thread.title && thread.url)
    .filter((thread) => {
      if (seen.has(thread.id)) return false;
      seen.add(thread.id);
      return true;
    })
    .sort((a, b) => Number(b.replies || 0) - Number(a.replies || 0) || String(b.lastPostAt || "").localeCompare(String(a.lastPostAt || "")))
    .slice(0, MAX_THREADS)
    .map((thread) => ({
      title: String(thread.title).slice(0, 180),
      url: thread.url,
      replies: Number(thread.replies || 0),
      lastPostAt: thread.lastPostAt || null,
      relevant: Boolean(thread.relevant),
    }));
};

/* ------------------------------------------------------------------- output */

const blindSpotsOf = (topics, tools) => {
  const items = [];
  const seen = new Set();
  for (const topic of topics) {
    if (topic.theme) continue;
    if (topic.match && topic.match.type !== "tool") continue;
    if (topic.match?.type === "tool" && topic.match.tracked) continue;
    const key = topic.key;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      name: topic.name,
      mentions: topic.mentions,
      score: topic.score,
      sample: topic.sample,
      kind: "topic",
    });
  }
  for (const tool of tools) {
    if (tool.tracked) continue;
    const key = tool.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      name: tool.name,
      mentions: tool.mentions,
      score: tool.sample?.score || 0,
      sample: tool.sample,
      kind: "tool",
    });
  }
  return items.sort((a, b) => b.mentions - a.mentions || b.score - a.score).slice(0, MAX_BLIND_SPOTS);
};

export const runPulse = async () => {
  const now = nowIso();
  const previous = await readJson("pulse").catch(() => null);
  const [community, gbatemp, discords, discordMessages, gamesDoc, featuredDoc, projectsDoc] = await Promise.all([
    readJson("community").catch(() => null),
    readJson("gbatemp").catch(() => null),
    readJson("discords").catch(() => null),
    readJson("discord-messages").catch(() => null),
    readPcGames(),
    readJson("featured").catch(() => ({ games: [] })),
    readJson("projects"),
  ]);

  const observed = community && "collectedAt" in community ? community.collectedAt
    : community?.updatedAt || previous?.sourceTimes?.community;
  const age = Date.now() - Date.parse(observed);
  const expired = !Number.isFinite(age) || age < 0 || age > 72 * 3600000;
  const since = Date.now() - WINDOW_DAYS * 86400000;
  const posts = (community?.posts || []).filter((post) => post?.title && Date.parse(post.createdAt) >= since);
  const entities = indexEntities({ gamesDoc, featuredDoc, projectsDoc, community });
  const hasCommunity = posts.length > 0;
  const hasGbatemp = Boolean(gbatemp?.threads?.length);

  const topics = hasCommunity ? buildTopics(posts, entities, since) : previous?.topics || [];
  const hot = hasCommunity ? buildHot(posts, topics.filter((topic) => topic.mentions >= 1), since) : previous?.hot || [];
  const tools = hasCommunity ? buildTools(community, entities) : previous?.tools || [];
  const pcGames = hasCommunity ? buildPcGames(community) : previous?.pcGames || [];
  const threads = hasGbatemp ? buildThreads(gbatemp) : previous?.threads || [];
  const discord = buildDiscord(discords, discordMessages) || previous?.discord || null;
  const blindSpots = hasCommunity ? blindSpotsOf(topics.slice(0, MAX_TOPICS), tools) : previous?.blindSpots || [];
  const lead = community?.posts
    ? trendingProject(posts, projectsDoc.projects, await readJson("readiness"))
    : previous?.lead || null;

  const coverage = community?.coverage || previous?.window || null;
  const stats = {
    posts: Number(community?.summary?.posts ?? coverage?.posts ?? previous?.stats?.posts ?? 0),
    subreddits: Number(community?.subreddits?.length ?? previous?.stats?.subreddits ?? 0),
    threads: Number(gbatemp?.threads?.length ?? previous?.stats?.threads ?? 0),
    servers: discord?.servers ?? previous?.stats?.servers ?? 0,
    members: discord?.members ?? previous?.stats?.members ?? 0,
    online: discord?.online ?? previous?.stats?.online ?? 0,
  };

  const doc = {
    updatedAt: now,
    sourceTimes: {
      community: observed || null,
      gbatemp: gbatemp?.updatedAt || previous?.sourceTimes?.gbatemp || null,
      discords: discords?.updatedAt || previous?.sourceTimes?.discords || null,
    },
    window: coverage
      ? { days: WINDOW_DAYS, from: coverage.from || null, to: coverage.to || null }
      : previous?.window || { days: WINDOW_DAYS, from: null, to: null },
    stats,
    lead: !expired && Date.parse(lead?.sample?.date) >= since ? lead : null,
    topics: topics.slice(0, MAX_TOPICS),
    hot,
    tools,
    pcGames,
    blindSpots,
    threads,
    discord,
  };

  const wrote = await writeJsonIfChanged("pulse", doc);
  logStep(
    `pulse: ${topics.length} topics, ${hot.length} hot posts, ${pcGames.length} PC game signal(s), ${blindSpots.length} blind spots` +
      `${wrote ? "" : " (unchanged)"}`
  );

  const review = [];
  for (const spot of blindSpots.slice(0, 3)) {
    review.push({
      kind: "signal",
      title: `Scene is talking about ${spot.name}`,
      detail: `${spot.mentions} post${spot.mentions === 1 ? "" : "s"} in ${WINDOW_DAYS} days (${spot.score.toLocaleString("en-US")} upvotes); ${
        spot.sample?.title ? `“${spot.sample.title}”` : "no sample"
      }. It has no page on this site yet.`,
      url: spot.sample?.url || "/projects/",
    });
  }
  if (expired) {
    review.push({kind:"source", title:"Community window stale or missing", detail:"Run the local community refresh before using new signals."});
  }

  return review;
};
