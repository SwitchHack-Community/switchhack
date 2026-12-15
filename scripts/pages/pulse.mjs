import { esc, fmtNumber } from "../lib/ui.mjs";
import { day } from "./parts.mjs";

/**
 * The pulse is community signal, not a verdict. Every block below keeps the
 * source visible: where the post was seen, how many upvotes it has, and whether
 * the topic already has a page here.
 */

const meta = (item) =>
  [
    item.where,
    `${fmtNumber(item.score)} upvote${item.score === 1 ? "" : "s"}`,
    `${fmtNumber(item.comments)} comment${item.comments === 1 ? "" : "s"}`,
  ]
    .filter(Boolean)
    .join(" · ");

const topicHref = (topic) =>
  topic.match?.href ? topic.match.href : topic.sample?.url || "/projects/";

/* --------------------------------------------------------------- home band */

export const pulseBand = ({ pulse, projectsSorted = [] }) => {
  if (!pulse?.lead) return "";
  const lead = pulse.lead;
  const leadProject =
    lead.match?.type === "project" ? projectsSorted.find((project) => project.slug === lead.match.slug) : null;
  const others = (pulse.topics || [])
    .filter((topic) => !topic.theme && topic.key !== lead.key)
    .slice(0, 4);
  const untracked = (pulse.blindSpots || []).filter((item) => item.name !== lead.name).slice(0, 4);
  const big = (pulse.hot || [])
    .filter((item) => !item.theme && item.topic !== lead.name && !others.some((topic) => topic.name === item.topic))
    .slice(0, 1);
  const stats = pulse.stats || {};
  const asOf = pulse.sourceTimes?.community ? ` · as of ${day(pulse.sourceTimes.community)}` : "";
  const leadSample = lead.sample || lead;
  const leadTitle = leadSample.title || lead.name;
  const leadUrl = leadProject?.website || leadProject?.repoUrl || leadSample.url || "/projects/";
  const leadText = lead.sample
    ? `${fmtNumber(lead.mentions)} posts in the last 30 days. ${
        lead.match?.href ? `<a href="${esc(lead.match.href)}">Project page</a>` : "No page here yet."
      }`
    : `${esc(lead.topic ? `Also trending: ${lead.topic}.` : "A single thread is getting the attention.")}`;

  return `<section class="wrap sec pulse" id="pulse" aria-labelledby="pulse-title">
  <div class="sh">
    <h2 id="pulse-title">What the scene is talking about</h2>
    <span class="pmeta">${fmtNumber(stats.posts || 0)} posts · ${fmtNumber(stats.subreddits || 0)} subreddits · ${fmtNumber(stats.members || 0)} Discord members${esc(asOf)}</span>
  </div>
  <div class="pg">
    <a class="pcard" href="${esc(leadUrl)}">
      <span class="ptag">Biggest story</span>
      <strong>${esc(leadTitle)}</strong>
      <span class="pmeta">${esc(meta(leadSample))}</span>
      <p>${leadText}</p>
    </a>
    <ol class="plist">
      ${others
        .map(
          (topic) => `<li><a href="${esc(topicHref(topic))}">
        <strong>${esc(topic.name)}</strong>
        <span>${fmtNumber(topic.mentions)} posts · ${fmtNumber(topic.score)} upvotes</span>
      </a></li>`
        )
        .join("")}
      ${big
        .map(
          (item) => `<li><a href="${esc(item.url)}">
        <strong>${esc(item.title)}</strong>
        <span>Big thread · ${fmtNumber(item.score)} upvotes</span>
      </a></li>`
        )
        .join("")}
    </ol>
  </div>
  ${
    untracked.length
      ? `<p class="pnote">Also being talked about, with no page here yet: ${untracked
          .map((item) => esc(item.name))
          .join(", ")}. <a href="/projects/#pulse">See the pulse</a></p>`
      : ""
  }
</section>`;
};

/* -------------------------------------------------------------- scene board */

const rankRow = (topic, index) => `<li>
  <span class="rk">${String(index + 1).padStart(2, "0")}</span>
  <a href="${esc(topicHref(topic))}">${esc(topic.name)}</a>
  <span>${fmtNumber(topic.mentions)} posts · ${fmtNumber(topic.score)} upvotes</span>
</li>`;

const blindRow = (item) => `<li>
  <strong>${esc(item.name)}</strong>
  <span>${fmtNumber(item.mentions)} post${item.mentions === 1 ? "" : "s"}${item.sample?.where ? ` · ${esc(item.sample.where)}` : ""}</span>
  ${item.sample?.url ? `<a href="${esc(item.sample.url)}">Latest thread</a>` : ""}
</li>`;

const threadRow = (thread) => `<li>
  <strong>${esc(thread.title)}</strong>
  <span>${fmtNumber(thread.replies)} repl${thread.replies === 1 ? "y" : "ies"}${thread.lastPostAt ? ` · ${day(thread.lastPostAt)}` : ""}</span>
  <a href="${esc(thread.url)}">Open</a>
</li>`;

const hotRow = (item) => `<li>
  <strong>${esc(item.title)}</strong>
  <span>${esc(item.where)} · ${fmtNumber(item.score)} upvotes · ${fmtNumber(item.comments)} comments</span>
  <a href="${esc(item.url)}">Open thread</a>
</li>`;

export const scenePulse = ({ pulse }) => {
  if (!pulse) return "";
  const topics = (pulse.topics || []).filter((topic) => !topic.theme).slice(0, 8);
  const blind = pulse.blindSpots || [];
  const threads = (pulse.threads || []).slice(0, 5);
  const rooms = pulse.discord?.rooms || [];
  const stats = pulse.stats || {};
  const themes = (pulse.topics || []).filter((topic) => topic.theme).slice(0, 8);
  const window =
    pulse.window?.from && pulse.window?.to
      ? ` Stored window ${day(pulse.window.from)}–${day(pulse.window.to)}.`
      : "";
  const seenTopics = new Set([pulse.lead?.name]);
  const bigThreads = (pulse.hot || [])
    .filter((item) => {
      if (item.theme || seenTopics.has(item.topic)) return false;
      seenTopics.add(item.topic);
      return true;
    })
    .slice(0, 6);

  return `<section class="bd pulse-scene" id="pulse" aria-labelledby="pulse-scene-title">
  <h2 id="pulse-scene-title">Talk of the scene</h2>
  <p class="intro">What the public subreddits and forums are discussing, read from ${fmtNumber(stats.posts || 0)} posts and ${fmtNumber(stats.threads || 0)} forum threads.${esc(window)} This is community signal, not a compatibility verdict. <a href="/method/#sources">How sources work</a></p>
  ${themes.length ? `<p class="themes">Recurring words: ${themes.map((topic) => `<span>${esc(topic.name)} <b>${fmtNumber(topic.mentions)}</b></span>`).join("")}</p>` : ""}
  <div class="two">
    <div>
      <h3>Most discussed</h3>
      <ol class="rank">${topics.map(rankRow).join("") || `<li><span class="rk">—</span><span>No ready topics in the current window.</span></li>`}</ol>
      <h3 class="gap">Big single threads</h3>
      <ul class="blind">${bigThreads.map(hotRow).join("") || `<li><strong>No big threads</strong><span>The stored community window has no standout post.</span></li>`}</ul>
    </div>
    <div>
      <h3>Mentioned, not tracked</h3>
      <ul class="blind">${blind.map(blindRow).join("") || `<li><strong>Nothing waiting</strong><span>Every recurring topic already has a page.</span></li>`}</ul>
      <h3 class="gap">Forum watch</h3>
      <ul class="blind">${threads.map(threadRow).join("") || `<li><strong>No forum threads</strong><span>The GBAtemp index was not available.</span></li>`}</ul>
    </div>
  </div>
  ${
    rooms.length
      ? `<h3 class="gap">Community rooms</h3>
  <p class="note">Public invite counts, refreshed from Discord’s invite API.</p>
  <div class="rooms">${rooms
    .map(
      (room) => `<div class="room">
    ${room.logo ? `<img class="room-logo" src="${esc(room.logo)}" alt="" width="42" height="42" loading="lazy">` : ""}
    <div class="room-body">
      <strong>${esc(room.name)}</strong>
      ${room.note ? `<span class="room-note">${esc(room.note)}</span>` : ""}
      <span>${fmtNumber(room.members)} members · ${fmtNumber(room.online)} online</span>
      ${Math.abs(room.change7d) >= 0.005 ? `<span class="${room.change7d > 0 ? "up" : "dn"}">${room.change7d > 0 ? "+" : ""}${(room.change7d * 100).toFixed(1)}% this week</span>` : ""}
      ${room.invite ? `<a href="${esc(room.invite)}">Join</a>` : ""}
    </div>
  </div>`
    )
    .join("")}</div>`
      : ""
  }
</section>`;
};
