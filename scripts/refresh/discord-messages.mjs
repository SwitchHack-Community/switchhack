import { createHash } from "node:crypto";
import { logStep, nowIso, readJson, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

/**
 * Opt-in Discord announcement channels → data/discord-messages.json (private)
 *
 * Two no-bot-required-friendly auth modes:
 *   - DISCORD_BOT_TOKEN:    official bot (`Authorization: Bot ...`)
 *   - DISCORD_USER_TOKEN:   local user token / self-bot (`Authorization: <token>`)
 *     (unofficial; use a side account or accept the usual Discord ToS risk)
 *
 * Channel allowlist from DISCORD_CHANNELS (JSON array or comma-separated ids)
 * or data/discord-channels.json. The config can also list `guilds`; when auth
 * is available the script discovers each guild's announcement/news channels
 * (type 5) so you do not need to copy channel IDs by hand. Without a token or
 * any channel/guild this step is a no-op.
 */

const hashAuthor = (id) => {
  const value = String(id || "").trim();
  if (!value) return null;
  return createHash("sha256")
    .update(`${process.env.COMMUNITY_HASH_SALT || "switchhack-community"}:discord:${value}`)
    .digest("hex")
    .slice(0, 16);
};

const parseList = (value) => {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    /* comma-separated fallback */
  }
  return String(value)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((id) => ({ id }));
};

const compareId = (a, b) => {
  try {
    return BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0;
  } catch {
    return String(a).localeCompare(String(b));
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const authHeaders = (auth) => {
  const headers = {
    authorization: auth.header,
    "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/159.0 Safari/537.36 S2Signal/1.0",
    accept: "application/json",
  };
  if (auth.mode === "user") {
    headers["x-discord-locale"] = "en-US";
    headers["referer"] = "https://discord.com/channels/@me";
  }
  return headers;
};

async function discordGet(url, auth) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000), headers: authHeaders(auth) });
    if (response.status === 429) {
      const body = await response.json().catch(() => ({}));
      await sleep(Math.min(10000, Math.max(500, Number(body.retry_after || 1) * 1000)));
      continue;
    }
    return response;
  }
  return fetch(url, { signal: AbortSignal.timeout(15000), headers: authHeaders(auth) });
}

const loadConfig = async () => {
  if (process.env.DISCORD_CHANNELS) {
    return { channels: parseList(process.env.DISCORD_CHANNELS), guilds: parseList(process.env.DISCORD_GUILDS) };
  }
  const doc = await readJson("discord-channels").catch(() => ({ channels: [], guilds: [] }));
  if (Array.isArray(doc)) return { channels: doc, guilds: [] };
  return { channels: doc.channels || [], guilds: doc.guilds || [] };
};

export const runDiscordMessages = async () => {
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const userToken = process.env.DISCORD_USER_TOKEN || process.env.DISCORD_TOKEN;
  const auth = botToken ? { mode: "bot", header: `Bot ${botToken}` } : userToken ? { mode: "user", header: userToken } : null;
  const config = await loadConfig();
  let channels = config.channels.map((channel) => (typeof channel === "string" ? { id: channel } : channel)).filter((channel) => channel.id);
  if (!auth) {
    logStep("discordMessages: skipped (no DISCORD_BOT_TOKEN or DISCORD_USER_TOKEN)");
    return [];
  }
  if (!config.channels.length && !config.guilds.length) {
    logStep("discordMessages: skipped (no channels or guilds configured)");
    return [];
  }
  const review = [];
  const reportFailure = (title, detail) => {
    logStep(`discordMessages: ${title} (${detail})`);
    review.push({ kind: "source", refreshFailed: true, title, detail });
  };
  if (config.guilds.length) {
    const discovered = [];
    for (const guild of config.guilds) {
      const guildId = typeof guild === "string" ? guild : guild.id;
      if (!guildId) continue;
      try {
        const response = await discordGet(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/channels`, auth);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const rows = await response.json();
        if (!Array.isArray(rows)) throw new Error("Invalid channel list");
        const news = rows.filter((channel) => Number(channel.type) === 5);
        for (const channel of news) {
          discovered.push({
            id: String(channel.id),
            server: (typeof guild === "object" && guild.server) || null,
            guildId: String(guildId),
            name: channel.name || null,
            type: channel.type,
          });
        }
      } catch (error) {
        reportFailure(`Discord guild ${guildId} channel discovery failed`, error.message);
      }
    }
    const seen = new Set(channels.map((channel) => String(channel.id)));
    for (const channel of discovered) {
      if (seen.has(String(channel.id))) continue;
      seen.add(String(channel.id));
      channels.push(channel);
    }
  }
  if (!channels.length) {
    if (!review.length) reportFailure("No readable Discord channels", "Check configured channels and guilds.");
    return review;
  }
  const previous = await readJson("discord-messages").catch(() => ({ channels: [], messages: [] }));
  const byId = new Map((previous.messages || []).map((message) => [message.id, message]));
  const now = nowIso();
  let changed = false;
  const activeChannelIds = new Set();
  for (const channel of channels) {
    const id = String(channel.id);
    try {
      const response = await discordGet(`https://discord.com/api/v10/channels/${encodeURIComponent(id)}/messages?limit=50`, auth);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new Error("Invalid message list");
      activeChannelIds.add(id);
      const seen = new Set();
      for (const row of rows) {
        if (!row?.id) continue;
        seen.add(String(row.id));
        const content = String(row.content || "").replace(/\s+/g, " ").trim().slice(0, 1500);
        const editedAt = row.edited_timestamp || null;
        const prior = byId.get(String(row.id));
        const next = {
          id: String(row.id),
          channelId: id,
          server: channel.server || null,
          channelName: channel.name || prior?.channelName || null,
          guildId: channel.guildId || null,
          authorHash: hashAuthor(row.author?.id),
          authorBot: Boolean(row.author?.bot),
          content,
          createdAt: row.timestamp || prior?.createdAt || now,
          editedAt: editedAt || prior?.editedAt || null,
          firstSeen: prior?.firstSeen || now,
          lastSeen: now,
          missingAt: null,
        };
        if (prior && (prior.content !== content || String(prior.editedAt || "") !== String(next.editedAt || ""))) {
          next.changedAt = now;
          changed = true;
        }
        if (!prior || JSON.stringify(prior) !== JSON.stringify(next)) changed = true;
        byId.set(String(row.id), next);
      }
      const oldestSeen = rows.length ? String(rows[rows.length - 1].id) : null;
      for (const message of byId.values()) {
        if (message.channelId !== id || seen.has(message.id) || message.missingAt) continue;
        // Messages outside the latest page are simply old, not missing.
        if (!oldestSeen || compareId(message.id, oldestSeen) >= 0) {
          message.missingAt = now;
          changed = true;
        }
      }
    } catch (error) {
      reportFailure(`Discord channel ${id} failed`, error.message);
    }
  }
  const messages = [...byId.values()]
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .slice(0, 1000);
  const doc = {
    updatedAt: now,
    authMode: auth.mode,
    channels: channels.map((channel) => ({
      id: String(channel.id),
      name: channel.name || null,
      server: channel.server || null,
      guildId: channel.guildId || null,
      active: activeChannelIds.has(String(channel.id)),
    })),
    messages,
  };
  if (changed || !previous.messages) await writeJsonIfChanged("discord-messages", doc);
  logStep(`discordMessages: ${messages.length} announcement message(s) stored via ${auth.mode} auth`);
  return review;
};
