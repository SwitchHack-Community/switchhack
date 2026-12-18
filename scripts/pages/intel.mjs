import { esc } from "../lib/ui.mjs";

// /intel/ appeared in the original public sitemap. Keep the research link
// available alongside the access information the site currently tracks.
export function intelPage({ sources }) {
  return `<article class="wrap page read">
    <h1>Digital access on Switch 2</h1>
    <p class="intro">Can you start a boxed game without downloading it first? Check the format on the box. Two games sold on the same shelf can work very differently.</p>
    <section class="low" id="cards">
      <h2>What’s on the card?</h2>
      <p><strong>Full game on the card.</strong> The card holds the game data. Check the requirements for the particular edition before relying on offline play. Updates and online features can still need a connection.</p>
      <p><strong>Game-key card.</strong> You need an internet connection and enough free space to download the game. Keep the card, even after the download. You’ll need to insert it to play. <a href="https://en-americas-support.nintendo.com/app/answers/detail/a_id/68415">Nintendo explains how game-key cards work</a>.</p>
      <p>Before a trip, download the game and launch it once while you have internet access. Nintendo says you can then start it offline with the key card inserted. Online features still need a connection.</p>
    </section>
    <section class="low">
      <h2>Check a specific edition</h2>
      <p>Look for the game-key card notice and storage requirement on the box. Match the region and edition when checking these lists.</p>
      <ul class="dots">${sources.map(s => `<li><a href="${esc(s.url)}">${esc(s.name)}</a></li>`).join("")}</ul>
      <p>For compatibility with homebrew or PC projects, see <a href="/games/">game results</a>.</p>
    </section>
    <section class="low">
      <h2>Research on digital access</h2>
      <p>The original SwitchHack article at this address discussed how unauthorized downloads affect sales. The European Commission asked researchers to compare purchases and unauthorized use across several countries and types of media. Its findings predate Switch 2.</p>
      <p><a href="https://op.europa.eu/en/publication-detail/-/publication/59ea4ec1-a19b-11e7-b92d-01aa75ed71a1">Read the EU study on digital media and sales</a></p>
    </section>
  </article>`;
}
