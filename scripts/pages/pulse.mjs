import { esc, fmtNumber } from "../lib/ui.mjs";

/* "276,494" reads as "276k" on a card; the exact number stays in the title. */
const compact = (value) =>
  value >= 10000 ? `${Math.round(value / 1000)}k` : value >= 1000 ? `${(value / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(value);

/* Two letters for the room's tile: "Nintendo Homebrew" → NH, "ReSwitched" → RS, "r/switch2hacks" → S2. */
const initials = (name) => {
  const words = name
    .replace(/^r\//, "")
    .replace(/\(.*\)/, "")
    .replace(/([a-z])([A-Z0-9])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
};

const room = (item) => {
  const trend = Math.abs(item.change7d || 0) >= 0.005 ? `${item.change7d > 0 ? "+" : ""}${(item.change7d * 100).toFixed(1)}% this week` : "";
  const body = `${
    item.logo
      ? `<img class="rmi rmi-logo" src="${esc(item.logo)}" alt="" width="52" height="52" loading="lazy">`
      : `<span class="rmi" aria-hidden="true">${esc(initials(item.name))}</span>`
  }
    <span class="rmb"><strong>${esc(item.name)}</strong>${item.note ? `<small>${esc(item.note)}</small>` : ""}</span>
    <span class="rmc"><span title="${fmtNumber(item.members)} members"><b>${compact(item.members)}</b> members</span><span class="rmo" title="${fmtNumber(item.online)} online"><i aria-hidden="true"></i><b>${compact(item.online)}</b> online</span>${trend ? `<span>${trend}</span>` : ""}</span>`;
  return item.invite
    ? `<li><a class="rm" href="${esc(item.invite)}">${body}<span class="rmj">Join</span></a></li>`
    : `<li><div class="rm">${body}</div></li>`;
};

/** Public Discord rooms, with member counts from Discord's invite API. */
export const communityRooms = ({ pulse }) => {
  const rooms = pulse?.discord?.rooms || [];
  if (!rooms.length) return "";
  const members = rooms.reduce((sum, item) => sum + item.members, 0);
  const online = rooms.reduce((sum, item) => sum + item.online, 0);
  return `<section class="rooms" aria-labelledby="rooms-title"><div class="wrap">
  <div class="rmh">
    <h2 id="rooms-title">Community rooms</h2>
    <p>Discord servers where the scene talks: ${fmtNumber(members)} members, ${fmtNumber(online)} online.</p>
  </div>
  <ul class="rmg">${rooms.map(room).join("")}</ul>
</div></section>`;
};
