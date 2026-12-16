import { fetchJson, logStep, nowIso, readJson, writeJsonIfChanged } from "../lib/refresh-utils.mjs";
import { autoRoomLogo, cdnRoomIcon } from "./room-icons.mjs";

/**
 * Discord pulse → data/discords.json
 *
 * Discords are where the scene actually coordinates, but messages need a bot
 * token. The public invite endpoint needs nothing: it returns the guild name,
 * the member count and how many people are online. That is a useful, honest
 * signal — growth spikes track releases — and it works from CI.
 *
 * Invite codes are public links. They are also the fragile part: a server can
 * revoke one, which shows up as a failed row instead of a silent zero.
 */

const SERVERS = [
  { name: "Nintendo Homebrew", code: "C29hYvh", note: "nh-server / switch-guide, the widest Switch homebrew room", logo: "/assets/rooms/nintendo-homebrew.png" },
  { name: "r/switch2hacks", code: "switch2hacks", note: "the subreddit's Discord", logo: "/assets/rooms/switch2hacks.png" },
  { name: "SwitchPirates (Switch Perfect)", code: "NKxpPjGpx5", note: "largest piracy/CFW room; renamed Switch Perfect", logo: "/assets/rooms/switch-perfect.png" },
  { name: "ReSwitched", code: "ZdqEhed", note: "exploit research, preserved since 2019", logo: "/assets/rooms/reswitched.png" },
  { name: "SwitchModders", code: "xnSUeETRTf", note: "hardware modding and modchips", logo: "/assets/rooms/switchmodders.png" },
  { name: "r/NintendoSwitch2", code: "r-nintendoswitch2-1354108819432673322", note: "general console room", logo: "/assets/rooms/nintendo-switch2.png" },
];

const API = (code) => `https://discord.com/api/v9/invites/${encodeURIComponent(code)}?with_counts=true`;
const HISTORY_DAYS = 90;

const day = (iso) => iso.slice(0, 10);

const growthSince = (history, current) => {
  const recent = history.filter((point) => Date.parse(point.at) > Date.now() - 7 * 86400000);
  if (!recent.length) return 0;
  const first = recent[0];
  if (!first.members || !current.members) return 0;
  return (current.members - first.members) / first.members;
};

export const runDiscords = async () => {
  const now = nowIso();
  const previous = await readJson("discords").catch(() => ({ servers: [] }));
  const priorByName = new Map((previous.servers || []).map((server) => [server.name, server]));
  const review = [];
  const servers = [];

  for (const server of SERVERS) {
    const prior = priorByName.get(server.name);
    try {
      const { json, status, stale } = await fetchJson(API(server.code), {
        timeoutMs: 15000,
        retries: 1,
        headers: { "user-agent": "S2Signal/1.0 (+https://switchhack.com)" },
      });
      if (status !== 200 || stale || (prior?.guildId && prior.guildId !== json?.guild?.id)) {
        const problem = new Error(status !== 200 ? "HTTP " + status : "Invite identity changed or unverified");
        problem.hideInvite = status === 404 || status === 410 || status === 200;
        throw problem;
      }
      if (!json?.guild?.id) throw new Error(json?.message || "invite returned no guild");
      const point = {
        at: now,
        members: Number(json.approximate_member_count || 0),
        online: Number(json.approximate_presence_count || 0),
      };
      const history = [...(prior?.history || []).filter((entry) => entry && entry.members && day(entry.at) !== day(now)), point]
        .filter((entry, index, list) => list.findIndex((other) => day(other.at) === day(entry.at)) === index)
        .sort((a, b) => a.at.localeCompare(b.at))
        .slice(-HISTORY_DAYS);
      const icon = json.guild.icon || null;
      const next = {
        name: server.name,
        note: server.note,
        // A versioned local path lets the icon step replace changed room art.
        // If the CDN fetch fails, room-icons falls back to the public CDN URL.
        logo: icon ? autoRoomLogo(server.name, icon) : prior?.logo || server.logo,
        code: server.code,
        invite: `https://discord.gg/${server.code}`,
        guildId: json.guild.id,
        guildName: json.guild.name,
        icon,
        members: point.members,
        online: point.online,
        lastSeen: now,
        history,
      };
      const change = growthSince(history, point);
      if (!prior) {
        review.push({
          kind: "source",
          title: `Discord added: ${server.name}`,
          detail: `${next.members.toLocaleString()} members, ${next.online.toLocaleString()} online. ${server.note}`,
          url: next.invite,
        });
      } else if (change > 0.05) {
        review.push({
          kind: "source",
          title: `${server.name} grew ${(change * 100).toFixed(0)}% in a week`,
          detail: `${next.members.toLocaleString()} members (${change > 0 ? "+" : ""}${Math.round(point.members - (prior.history?.[0]?.members || point.members))} since the first recorded point). Something probably released.`,
          url: next.invite,
        });
      }
      servers.push(next);
      logStep(`discords: ${server.name} — ${point.members.toLocaleString()} members, ${point.online.toLocaleString()} online`);
    } catch (error) {
      logStep(`discords: ${server.name} failed (${error.message})`);
      const fallback = prior ? { ...prior } : { name: server.name, note: server.note, logo: server.logo, code: server.code, invite: `https://discord.gg/${server.code}` };
      if (fallback.guildId && fallback.icon && process.env.DISCORD_CDN_FALLBACK === "1") fallback.logo = cdnRoomIcon(fallback.guildId, fallback.icon);
      if (error.hideInvite || !prior) fallback.invite = null;
      servers.push(fallback);
      review.push({
        kind: "source", refreshFailed: true,
        title: `Discord invite failed: ${server.name}`,
        detail: `https://discord.gg/${server.code} — ${error.message}. The invite may have been revoked.`,
        url: `https://discord.gg/${server.code}`,
      });
    }
  }

  const doc = {
    updatedAt: now,
    source: "Discord public invite API",
    counts: {
      servers: servers.length,
      members: servers.reduce((sum, server) => sum + (server.members || 0), 0),
      online: servers.reduce((sum, server) => sum + (server.online || 0), 0),
    },
    servers,
  };

  await writeJsonIfChanged("discords", doc);
  logStep(`discords: ${doc.counts.servers} servers, ${doc.counts.members.toLocaleString()} members, ${doc.counts.online.toLocaleString()} online`);
  return review;
};
