import { scoreMethod } from "./score-meter.mjs";
import { STAGE_LABELS, STAGE_NOTES, STAGE_ORDER, STAGE_SCORES, esc } from "../lib/ui.mjs";
import { CORRECTION_URL, state } from "./parts.mjs";

const ladder = (rows) => `<dl class="kv lad">${rows.map(([term, text]) => `<div><dt>${term}</dt><dd>${esc(text)}</dd></div>`).join("")}</dl>`;

const fold = (id, title, body) => `<details class="fold" id="${id}"><summary><h2>${title}</h2></summary><div>${body}</div></details>`;

const SWITCH_STATES = [
  ["yes", "It works today on the firmware shown."],
  ["partly", "It works on some firmware, until a reboot, or only inside a game."],
  ["no", "Nobody has shown a public way to do it."],
  ["unverified", "People say so, but there is no public proof. It never counts as progress."],
];
const PC_STATES = [
  ["perfect", "Holds 60 fps with no major glitches."],
  ["playable", "30 fps or better, with some rough edges."],
  ["ingame", "You can start playing, but it isn’t stable."],
  ["intro", "Logos or menus, then it stops."],
  ["unknown", "No public result yet."],
];
const WORDS = [
  ["Hack", "Running code on the console that Nintendo didn’t intend."],
  ["Homebrew", "Programs made outside the official store."],
  ["Backup", "A copy of a game loaded from storage instead of the cartridge."],
  ["Donor game", "A game you need to own because the first boot starts from it."],
  ["Emulator", "A PC program that plays console games. It says nothing about hacking the console."],
  ["Recomp", "A console game rebuilt as a normal PC program."],
  ["Persistence", "The hack survives a reboot."],
  ["Coldboot", "The hack starts from a console that was fully off, with no PC or donor game."],
];

/* The home progress bars: every line, where each done line comes from, and what would move them. */
const meterLines = (lines) =>
  `<ul class="mk">${lines
    .map((line) => `<li${line.done ? ' class="on"' : ""}><span>${esc(line.text)}${line.source ? ` · <a href="${esc(line.source)}">source</a>` : ""}</span></li>`)
    .join("")}</ul>`;

const meterSection = (meter) => {
  const bars = meter.bars
    .map(
      (bar) => `<h3>${esc(bar.title)}: ${bar.score}/100</h3>
    <div class="mc${bar.parts.length === 2 ? " two" : ""}">${bar.parts.map((part) => `<div><h4>${esc(part.title)} <small>${part.score}/100</small></h4>${meterLines(part.lines)}</div>`).join("")}</div>`
    )
    .join("");
  const up = meter.up
    .map((item) => `<div><dt>${esc(item.text)}</dt><dd>${item.gain.map(([title, points]) => `${esc(title)} +${points}`).join(", ")}</dd></div>`)
    .join("");
  const down = meter.down.map((item) => `<div><dt>${esc(item.text)}</dt><dd>${esc(item.detail)}</dd></div>`).join("");
  return `<p>Each bar is split into equal parts. Each part is a short list, and every line on it is a step Switch 1 has already passed, so Switch 1 scores 100 on both bars. A part scores the share of its lines Switch 2 has passed, and the bar is the average of its parts.</p>
  <p>Nothing here counts games. A bar only moves when something changes in the scene, and every green line links to a public source.</p>
  <p>The green part of the timeline runs from the Switch 2 launch to the day firmware ${esc(meter.timeline.cutoff.split(" · ")[1])} came out. Every game released before then runs on 23.0.1, so it can be dumped and played from a backup. Newer games only work if they don’t need newer firmware.</p>
  <div class="tl" style="--c:${meter.timeline.share.toFixed(1)}%" aria-hidden="true"><span></span><span></span></div>
  <p class="tll"><span>Switch 2 launch</span><span>${esc(meter.timeline.cutoff)}</span><span>Today</span></p>
  ${bars}
  <h3>What would move the bars</h3><dl class="kv mv">${up}</dl>
  <h3>What would set them back</h3><dl class="kv mv">${down}</dl>`;
};

export const methodPage = ({ meter }) => `<div class="wrap page read">
  <h1>Method</h1>
  <p class="intro">Every answer here comes from a public source with a date on it. If nobody has proven something, we say unknown.</p>
  <ul class="rules">
    <li><strong>The closest source wins.</strong> A project’s own release page beats a forum post.</li>
    <li><strong>Disagreements stay visible.</strong> We don’t average two answers into a nicer one.</li>
    <li><strong>Old results fade.</strong> A result only describes the build it was tested on.</li>
    <li><strong>No files are hosted.</strong> We link to public pages and nothing else.</li>
  </ul>
  ${fold("bars", "How the progress bars work", meter.dynamic ? scoreMethod(meter) : meterSection(meter))}
  ${fold("answers", "What the answers mean", `<h3>On Switch 2</h3>${ladder(SWITCH_STATES.map(([key, text]) => [state(key), text]))}<h3>On PC</h3>${ladder(PC_STATES.map(([key, text]) => [state(key), text]))}<p class="note">PC results use maintainer compatibility tables and explicit README claims. Where those are missing, we use the lower of Lichii’s overall and median ratings after five reports, capped at Playable. Frame rates need at least five reports. Ten make it medium confidence and thirty make it high.</p>`)}
  ${fold("recommendations", "How we choose where to play", `<p>We compare PC and Switch 2 homebrew separately. A game can have several options. The recommendation is a starting point for a particular setup. It doesn’t affect progress scores.</p>
    <p>We first look for a playable median and latest rating across at least five Lichii reports, with a recent playable test on a named build. We then look for a documented test identifying a game version and loader settings or emulator build. A tie can leave us without a pick.</p>
    <p>We use the last 30 days of available discussion on Reddit, GitHub, GBAtemp and configured Discord channels. A firsthand report can help separate similar setups. Matching issue reports from two different sources can pause a pick for that build. Multiplayer problems stay specific to that mode. We never upgrade a result because a release shipped.</p>
    <p>Build reports older than 90 days and source checks older than a day cannot win a recommendation. Some maintainer lists have no individual test date. We label the list check separately. Coverage varies when a source cannot be reached.</p>`)}
  ${fold("scores", "How project scores work", `<p>Standings show readiness in quarters. One quarter means in development, two mean experimental, three mean working with limits and four mean working reliably. Empty bars are unverified. Stars show repository popularity. The numeric history on project pages follows the original milestones.</p><p>A score is the furthest stage a project has shown in public. Stars, downloads and promises don’t add to it.</p>${ladder(STAGE_ORDER.filter((stage) => STAGE_SCORES[stage] > 0).map((stage) => [`${STAGE_SCORES[stage]} ${esc(STAGE_LABELS[stage])}`, STAGE_NOTES[stage]]))}`)}
  ${fold("words", "Words you’ll see", ladder(WORDS.map(([term, text]) => [esc(term), text])))}
  <p id="sources"><a href="/sources/">Browse all sources</a> · <a href="/intel/">Game cards and digital access</a></p>
  <section id="correction"><h2>Something wrong?</h2><p>Open an issue on GitHub with the page, what’s wrong, and a public link that shows it.</p><p><a class="btn" href="${CORRECTION_URL}">Report it on GitHub</a></p></section>
  <section id="legal"><h2>Legal</h2>
    <p>SwitchHack is fan-made and not affiliated with Nintendo. Game and console names belong to their owners and are used only to identify them.</p>
    <p>This site hosts no game files, keys or ROMs. Rights holders can ask for a link to be removed by opening an issue on GitHub.</p>
    <p>These are reports about public sources, not guarantees. Modifying a console can break it, and going online can get it banned. You take that risk yourself.</p>
  </section>
</div>`;
