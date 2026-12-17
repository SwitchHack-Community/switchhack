import { esc } from "../lib/ui.mjs";
import { targeted } from "../lib/scene-score.mjs";

const points = value => value.toFixed(1);
const line = (text, source, done = true) => ({ text, source, done });
const all = bar => bar.parts.flatMap(p => p.inputs);
const test = (bar, id) => all(bar).find(i => i.id === id);
const passed = (bar, id) => test(bar, id).credit === 1;
const breadth = bar => test(bar, "breadth");

export function scoreMeter(scores) {
  const { rows, systems, bars: [pc, console] } = scores;
  const best = systems.filter(r => r.state === "yes").at(-1);
  const current = systems.at(-1);
  const latest = current.state === "yes" ? "supports homebrew" :
    current.state === "partly" ? "only runs apps inside a game" : "has no verified support";
  const gameplay = rows.filter(r => r.pc === "ingame").length;
  const games = "/games/", method = "/method/#bars";
  const native = scores.capabilities.find(c => c.key === "native" && rows.some(r => r.slug === c.game));
  const groups = {
    pc: [
      ["Playing games", [
        line(breadth(pc).demonstrated + " games rated playable or better", method),
        line(gameplay + " more reach gameplay", games),
      ], ["play", "reliability"]],
      ["Getting started", [
        line(passed(pc, "desktop") ? "Desktop emulator available" : "Desktop build unconfirmed", "/projects/", passed(pc, "desktop")),
        line(passed(pc, "current") ? "Game files accessible on " + current.version :
          passed(pc, "copy") ? "Game files still depend on older firmware" : "Access to game files unconfirmed", method, passed(pc, "current")),
      ], ["setup", "access"]],
    ],
    console: [
      ["Firmware support", [
        line(best ? "Homebrew menu on " + best.version : "No homebrew menu confirmed", "/#check", !!best),
        line(current.version + " " + latest, "/#check", current.state === "yes"),
      ], ["firmware", "requirements"]],
      ["What works", [
        line(passed(console, "mods") ? "Game file mods work" : "File mods unconfirmed", "/projects/", passed(console, "mods")),
        line(passed(console, "restart") ? "Survives a restart" : best?.persistence === false ?
          "Homebrew ends at restart" : "Restart support unconfirmed", "/#check", passed(console, "restart")),
      ], ["tools", "reliability"]],
      ["Playing games", [
        line(breadth(console).demonstrated + " games listed as working", method, !!best),
        line(rows.filter(r => r.console === "partly").length + " with partial results", games),
      ], ["games"]],
    ],
  };
  const bars = scores.bars.map(bar => ({ ...bar, score: points(bar.points),
    parts: groups[bar.id].map(([title, lines, ids]) => ({
      title, lines, details: ids.flatMap(id => bar.parts.find(p => p.id === id).inputs.map(i => ({
        text: i.id === "breadth" ? i.demonstrated + " working across " + i.attempted + " games attempted" : i.name,
        done: i.credit > 0,
      }))),
    })),
  }));
  if (native) bars[0].parts[1].details.push(line("Native PC option for " + rows.find(r => r.slug === native.game).name, native.source));
  return { dynamic: true, scores, bars };
}

export function scoreMethod({ scores }) {
  const { rows, bars, history, held, attention } = scores;
  const interest = attention ? `<h3>Where player interest is concentrated</h3>
    <p><a href="https://lichii.zortos.me/">Lichii</a> has ${attention.reports} reports across ${attention.titles} titles.
    ${esc(attention.mostReported.name)} alone accounts for ${attention.mostReported.count}.
    ${attention.coveredReports} reports concern games with a playable result somewhere on PC, but those reports cover just
    ${attention.coveredTitles} distinct playable games. A report can describe a failure or a repeat test by the same person.
    This is why a popular game gets one place in the score.</p>` : "";
  const components = bars.map(bar => {
    const tasks = all(bar), result = breadth(bar);
    const confirmed = tasks.filter(i => i.id !== "breadth" && i.credit === 1).length;
    const missing = rows.filter(r => targeted(r, bar.id) && ["unknown","unverified"].includes(r[bar.id])).length;
    const equation = result.eligible && result.attempted ? result.demonstrated + "/" + result.attempted : "0";
    return `<h3>${esc(bar.title)} · ${points(bar.points)}/100</h3>
      <p>${confirmed} checks passed, plus ${equation} for game coverage. The score is (${confirmed} + ${equation}) ÷ ${tasks.length} × 100.</p>
      <p>${missing} attempted games still lack a clear verdict. A missing result leaves a gap in the evidence. It does not mean the game failed.</p>
      <dl class="kv mv">${bar.parts.map(part => `<div><dt>${esc(part.name)} · ${points(part.points)} / ${points(part.weight)}</dt>
        <dd>${part.inputs.map(i => esc(i.name) + " · " + (i.id === "breadth" ? equation : i.credit ? "confirmed" : "unmet or unverified")).join("<br>")}
        <br>${esc(part.rule)}</dd></div>`).join("")}</dl>`;
  }).join("");
  const latest = history[0];
  const moves = latest.moves.map(m => `<li>${esc(bars.find(b => b.id === m.bar).title)} · ${esc(m.name)}
    ${m.delta > 0 ? "+" : "−"}${Math.abs(m.delta).toFixed(2)}</li>`).join("");
  return `<p>Each bar measures how far a player can get today. A game running on a powerful PC and a homebrew menu on one firmware are real milestones. Neither guarantees an easy setup or a reliable session.</p>
    <p>Each practical check has equal value within its bar. One check measures how widely games work. The rest ask whether a specific barrier has been cleared. The choice of checks is editorial. Each platform has its own checklist, so compare each score with its own history. A score of 40 does not mean 40% of games or consoles work.</p>
    ${held?.length ? "<p>Showing the last complete scores while some sources are unavailable.</p>" : ""}
    ${components}
    <h3>Which games count?</h3>
    <p>PC coverage uses games people have submitted to Lichii and documented PC results. Console coverage uses Switch 2 tests from loader maintainers and supported game records. Each title counts once per platform, even with hundreds of reports or multiple projects. Games can enter without a page on this site. Adding a page, featuring a game, stars and votes do not earn points.</p>
    <p>These groups reflect what testers tried. They can overrepresent popular games and successes, especially on maintainer lists. They cannot tell us what fraction of owners can play a game. Coverage can change as new tests arrive, even if no software changes.</p>
    ${interest}
    <h3>Evidence</h3>
    <p><a href="/games/">Game results</a> · <a href="/projects/">Projects</a> · <a href="/#check">Firmware support</a></p>
    <ul class="src">${scores.capabilities.map(c => `<li><a href="${esc(c.source)}">${esc(c.project)} · ${esc(c.key.replace(/([A-Z])/g, " $1").toLowerCase())}</a><time>${esc(c.reviewedOn)}</time></li>`).join("")}</ul>
    <h3>${moves ? "Latest movement" : "Method established"} · ${esc(latest.at.slice(0, 10))}</h3>
    ${moves ? "<ul>" + moves + "</ul>" : ""}
    <p><a href="/api/scene-scores.json">View every result, source and score change</a></p>`;
}
