import { esc } from "../lib/ui.mjs";

// Stable registry IDs control presentation only. Links always come from the
// current registry, regardless of how refresh orders it.
const groups = [
  ["left", "Primary sources", [
    ["nintendo-update", "Nintendo updates", "N", "#e60012"],
    ["kaihen-releases", "kaiHEN", "kaihen"],
    ["eglantine-releases", "Eglantine", "eglantine"],
    ["nlauncher-repo", "N Launcher", "n-launcher"],
    ["nlauncher-compat", "N Launcher games", "n-launcher"],
    ["ns2jb-gitlab", "ns2jb", "GL", "#ed692f"],
    ["nx2-relink-releases", "nx2-relink", "nx2-relink"],
    ["yls8-reports", "yls8 reports", "Y8", "#253263"],
  ]],
  ["right", "Guides & data", [
    ["eglantine-wiki", "Eglantine wiki", "eglantine"],
    ["nx2-compat", "NX2 Compat", "NX", "#1a86c8"],
    ["gbatemp-sw2", "GBAtemp", "GB", "#324c84"],
    ["doesitplay-sw2", "DoesItPlay", "▶", "#178565"],
    ["nintendolife-physical", "Nintendo Life", "NL", "#e43151"],
    ["nintendoeverything-keycard", "Nintendo Everything", "NE", "#c61727"],
    ["bettergaming-status", "Better Gaming", "BG", "#6440db"],
    ["orchid-nx2", "Orchid", "orchid"],
    ["wiki-best-selling", "Best-selling games", "W", "#374151"],
  ]],
  ["top", "Reddit", [
    ["reddit-nintendoswitch2"], ["reddit-switch2hacks"], ["reddit-switch2emu"],
    ["reddit-switchpirates"], ["reddit-switchpirates2"],
  ]],
  ["bottom", "Discord", [
    ["discord-nh", "Nintendo Homebrew", "nintendo-homebrew"],
    ["discord-reswitched", "ReSwitched", "reswitched"],
    ["discord-nintendoswitch2", "NintendoSwitch2", "nintendo-switch2"],
    ["discord-switch2hacks", "Switch2Hacks", "switch2hacks"],
    ["discord-switchmodders", "SwitchModders", "switchmodders"],
    ["discord-switchpirates", "Switch Perfect", "switch-perfect"],
  ]],
];

function destination(url) {
  const { hostname, pathname, protocol } = new URL(url);
  if (protocol !== "https:") return null;
  if (hostname === "discord.com") {
    const invite = pathname.match(/^\/api\/v\d+\/invites\/([\w-]+)$/);
    if (invite) return "https://discord.gg/" + invite[1];
  }
  if (hostname === "www.reddit.com") return url.replace(/\/new\.json.*$/, "/");
  if (hostname === "raw.githubusercontent.com") {
    const [, owner, repo, branch, ...file] = pathname.split("/");
    if (owner === "wiki") return `https://github.com/${repo}/${branch}/wiki/${file.join("/").replace(/\.md$/, "")}`;
    return `https://github.com/${owner}/${repo}/blob/${branch}/${file.join("/")}`;
  }
  // The GBAtemp RSS feed duplicates the forum. Skip machine-only endpoints.
  return /\/api\/|\.rss$/.test(pathname) ? null : url;
}

function directory({ sources, icons, pulse }) {
  const rooms = pulse?.discord?.rooms || [];
  const remaining = new Map(sources.registry.map(s => [s.id, s]));
  const result = groups.map(([side, title]) => ({ side, title, items: [] }));
  function add(group, source, label = source.name, mark, color) {
    const href = destination(source.url);
    if (!href) return;
    let image;
    if (group.side === "bottom") {
      image = rooms.find(room => room.invite === href)?.logo;
      if (!image && mark) image = `/assets/rooms/${mark}.png`;
    } else if (group.side === "top") {
      mark = "r/";
      color = "#ff510c";
    } else if (!color && icons.has(mark)) {
      image = "/assets/projects/" + icons.get(mark);
    }
    const icon = image
      ? `<img src="${esc(image)}" alt="">`
      : `<b aria-hidden="true" style="background:${color || "#374151"}">${esc(color ? mark : label[0])}</b>`;
    group.items.push({ href, label, icon, title: source.name });
  }
  groups.forEach(([, , entries], i) => {
    for (const [id, ...presentation] of entries) {
      if (remaining.has(id)) add(result[i], remaining.get(id), ...presentation);
      remaining.delete(id);
    }
  });
  // Newly registered destinations remain accessible before any design update.
  for (const source of [...remaining.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    const group = source.id.startsWith("reddit-") ? 2 : source.id.startsWith("discord-") ? 3 : source.tier === 0 ? 0 : 1;
    add(result[group], source);
  }
  return result;
}

// The links and their traces share a coordinate system. The SVG scales with
// the board, so resizing never needs to rewrite a link or disturb focus.
function trace(side, t) {
  const vertical = side === "top" || side === "bottom";
  const sign = side === "left" || side === "top" ? -1 : 1;
  const x = vertical ? 720 + (t - .5) * (side === "top" ? 922 : 1166) : 720 + sign * 367;
  const y = vertical ? 420 + sign * 329 : 174 + t * 492;
  const pinX = vertical ? 720 + (t - .5) * 274 : 720 + sign * 202;
  const pinY = vertical ? 420 + sign * 172 : 291 + t * 258;
  let path = `M${x} ${y}`;
  if (vertical) {
    const bend = 420 + sign * (311 - Math.abs(t - .5) * 55);
    const dx = Math.sign(pinX - x);
    const corner = Math.min(10, Math.abs(pinX - x) / 3);
    path += `V${bend + sign * corner}l${dx * corner} ${-sign * corner}H${pinX - dx * corner}l${dx * corner} ${-sign * corner}V${pinY}`;
  } else {
    const bend = pinX + sign * 30;
    path += `H${bend + sign * Math.abs(pinY - y)}L${bend} ${pinY}H${pinX}`;
  }
  const [w, h] = vertical ? [7, 18] : [18, 7];
  const position = ` style="--x:${(x / 14.4).toFixed(3)}%;--y:${(y / 8.4).toFixed(3)}%"`;
  const wire = `<svg aria-hidden="true" viewBox="0 0 1440 840" preserveAspectRatio="none">
    <path d="${path}"/><rect x="${pinX - w / 2}" y="${pinY - h / 2}" width="${w}" height="${h}" rx="1.5"/>
    </svg><i aria-hidden="true"></i>`;
  return { position, wire };
}

export function sourcesPage(ctx) {
  const sections = directory(ctx);
  const count = sections.reduce((n, g) => n + g.items.length, 0);
  // Fall back to the same lists used on phones if the board runs out of pins.
  const board = sections.every(({ items }, i) => items.length && items.length <= [9, 9, 5, 6][i] &&
    items.every(item => item.label.length <= 20));
  return `<div class="sources${board ? " wired" : ""}">
    <div class="chip"><div><h1>Sources</h1><p>${count} sources for news, game results<br> and project updates</p></div></div>
    ${sections.filter(g => g.items.length).map(({ side, title, items }) =>
      `<section class="ports-${side}" aria-labelledby="sources-${side}">
        <h2 id="sources-${side}">${esc(title)}</h2>
        <ul>${items.map(({ href, label, icon, title }, i) => {
          const { position, wire } = board ? trace(side, items.length === 1 ? .5 : i / (items.length - 1)) : { position: "", wire: "" };
          return `<li${position}><a href="${esc(href)}" title="${esc(title)}">${icon}<span>${esc(label)}</span></a>${wire}</li>`;
        }).join("")}</ul>
      </section>`).join("")}
  </div>`;
}
