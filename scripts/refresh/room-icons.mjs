import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { avatarType } from "./icons.mjs";
import { ASSETS, ROOT } from "../lib/paths.mjs";
import { logStep, readJson, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

const MAX = 256000;
const ROOM_DIR = join(ROOT, "assets", "rooms");

export const roomSlug = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/^r\//, "")
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "room";

export const autoRoomLogo = (name, icon) =>
  `/assets/rooms/auto-${roomSlug(name)}-${String(icon || "").replace(/[^a-z0-9]/gi, "").slice(0, 10)}.png`;

export const cdnRoomIcon = (guildId, icon) =>
  `https://cdn.discordapp.com/icons/${encodeURIComponent(guildId)}/${encodeURIComponent(icon)}.png?size=128`;

async function limitedBytes(res) {
  const chunks = [];
  let size = 0;
  for await (const part of res.body) {
    size += part.length;
    if (size > MAX) throw new Error("Oversized Discord icon");
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

/**
 * Download changed Discord room icons from the public CDN into versioned local
 * files. Existing fixed logos stay untouched; only `auto-*` managed files are
 * replaced. If a fetch or decode fails, the rendered logo falls back to the CDN
 * URL rather than showing a broken local path.
 */
export const runRoomIcons = async () => {
  const doc = await readJson("discords").catch(() => ({ servers: [] }));
  const servers = doc.servers || [];
  const review = [];
  let changed = false;
  await mkdir(ROOM_DIR, { recursive: true });
  for (const server of servers) {
    if (!server?.guildId || !server?.icon) continue;
    const target = autoRoomLogo(server.name, server.icon);
    const file = join(ROOT, target.replace(/^\//, ""));
    try {
      try {
        const bytes = await readFile(file);
        if (!avatarType(bytes)) throw new Error("Stored icon is invalid");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        const res = await fetch(cdnRoomIcon(server.guildId, server.icon), {
          signal: AbortSignal.timeout(8000),
          redirect: "follow",
          headers: { "user-agent": "S2Signal/1.0 (+https://switchhack.com)" },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const bytes = await limitedBytes(res);
        if (!avatarType(bytes)) throw new Error("Invalid image bytes");
        const tmp = `${file}.tmp`;
        await writeFile(tmp, bytes);
        await rename(tmp, file);
      }
      if (server.logo !== target) {
        server.logo = target;
        changed = true;
      }
    } catch (error) {
      const fallback = cdnRoomIcon(server.guildId, server.icon);
      if (server.logo !== fallback) {
        server.logo = fallback;
        changed = true;
      }
      review.push({ kind: "image", title: `Using Discord CDN icon for ${server.name}`, detail: error.message });
    }
  }
  // Remove superseded auto files for the same room.
  const files = await readdir(ROOM_DIR).catch(() => []);
  for (const server of servers) {
    const target = server.icon ? autoRoomLogo(server.name, server.icon) : null;
    if (!target) continue;
    const prefix = `auto-${roomSlug(server.name)}-`;
    for (const name of files) {
      if (!name.startsWith(prefix) || !name.endsWith(".png")) continue;
      if (`/assets/rooms/${name}` === target) continue;
      await rm(join(ROOM_DIR, name), { force: true }).catch(() => {});
    }
  }
  if (changed) {
    doc.updatedAt = doc.updatedAt || new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    await writeJsonIfChanged("discords", doc);
  }
  logStep(`roomIcons: ${servers.filter((server) => server.icon).length} Discord icons checked`);
  return review;
};
