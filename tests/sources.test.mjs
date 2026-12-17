import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { sourcesPage } from "../scripts/pages/sources.mjs";

const { registry } = JSON.parse(await readFile(new URL("../data/sources.json", import.meta.url)));
const render = (entries) => sourcesPage({ sources: { registry: entries }, icons: new Map() });

test("Sources renders public destinations with stable labels across registry reordering", () => {
  const html = render(registry);
  const links = [...html.matchAll(/<a href="([^"]+)"/g)].map(match => match[1]);
  assert.equal(html, render([...registry].reverse()));
  assert.ok(links.includes("https://www.reddit.com/r/switch2hacks/"));
  assert.ok(links.includes("https://discord.gg/switch2hacks"));
  assert.ok(links.includes("https://github.com/Eglantine-Community/Eglantine/wiki/Game-Compatibility"));
  assert.ok(links.includes("https://github.com/davidkalil10/n-launcher/blob/main/docs/COMPATIBILITY.md"));
  assert.equal(links.filter(link => link.startsWith("https://gbatemp.net/")).length, 1);
  assert.doesNotMatch(html, /new\.json|\/api\/v\d|index\.rss|raw\.githubusercontent/);
  assert.ok(html.includes(`<p>${links.length} sources`));
});

test("each source has a trace and a readable fallback even with only one entry per side", () => {
  const entries = registry.filter(source => ["nintendo-update", "eglantine-wiki", "discord-nh", "reddit-switch2hacks"].includes(source.id));
  const html = render(entries);
  assert.equal(html.match(/<path /g).length, 4);
  assert.doesNotMatch(html, /NaN|undefined/);
  assert.match(html, /src="\/assets\/rooms\/nintendo-homebrew.png"/);
  assert.match(html, /<span>Eglantine wiki<\/span>/);
});

test("additional destinations remain usable as a list if a group outgrows its board", () => {
  const extra = Array.from({ length: 12 }, (_, i) => ({
    id: "guide-" + i, tier: 1, name: "News & guides " + i, url: "https://example.org/" + i,
  }));
  const html = render([...registry, ...extra]);
  assert.doesNotMatch(html, /<svg|class="sources wired"/);
  assert.match(html, /News &amp; guides 11/);
  assert.match(html, /href="https:\/\/example.org\/11"/);
  assert.match(html, /<span>Nintendo updates<\/span>/);
});
