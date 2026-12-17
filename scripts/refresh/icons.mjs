import { createHash } from "node:crypto";
import { crc32, inflateSync } from "node:zlib";
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { projectArt } from "./project-art.mjs";
import { repository } from "../lib/repository.mjs";
import { ROOT, readJson, writeJsonIfChanged } from "../lib/refresh-utils.mjs";

const MAX = 256000;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

// Reject truncated downloads, malformed chunks and oversized dimensions.
// This is a structural check, not a complete JPEG decoder.
export function avatarType(b) {
  return inspect(b, false, false);
}

function inspect(b, source = false, square = true) {
  if (b.length < 40 || b.length > (source ? 1024 * 1024 : MAX)) return null;
  const dimensions = (w, h) => w > 0 && h > 0 && Math.max(w, h) <= (source ? 1024 : 512) &&
    (!square || (w === h && w >= 32));
  if (b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") {
    const width = b.readUInt32BE(16),
      height = b.readUInt32BE(20);
    if (!dimensions(width, height) || b[28] !== 0) return null;
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[b[25]];
    if (!channels || ![1, 2, 4, 8, 16].includes(b[24])) return null;
    const chunks = [];
    for (let i = 8; i + 12 <= b.length;) {
      const end = i + 8 + b.readUInt32BE(i);
      if (end + 4 > b.length || crc32(b.subarray(i + 4, end)) !== b.readUInt32BE(end)) return null;
      const type = b.toString("ascii", i + 4, i + 8);
      if (i === 8 && (type !== "IHDR" || end !== 29)) return null;
      if (type === "IDAT") chunks.push(b.subarray(i + 8, end));
      if (type === "IEND" && end === i + 8 && end + 4 === b.length && chunks.length) {
        const size = height * (1 + Math.ceil((width * channels * b[24]) / 8));
        try {
          return inflateSync(Buffer.concat(chunks), { maxOutputLength: size }).length === size ? "png" : null;
        } catch {
          return null;
        }
      }
      i = end + 4;
    }
  }
  if (b.readUInt16BE(0) === 0xffd8 && b.readUInt16BE(b.length - 2) === 0xffd9) {
    let sized = false;
    for (let i = 2; i + 9 < b.length && b[i] === 255;) {
      const size = b.readUInt16BE(i + 2);
      if (size < 2 || i + size + 2 >= b.length - 2) return null;
      if ([192, 193, 194].includes(b[i + 1]))
        sized = size >= 8 && dimensions(b.readUInt16BE(i + 5), b.readUInt16BE(i + 7));
      if (b[i + 1] === 218) return sized && size >= 6 ? "jpg" : null;
      i += 2 + size;
    }
  }
  return null;
}

async function limitedBytes(res) {
  const chunks = [];
  let size = 0;
  for await (const part of res.body) {
    size += part.length;
    if (size > MAX) throw Error("Oversized image");
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

export async function runIcons(blocked = new Set()) {
  const { projects } = await readJson("projects");
  const dir = join(ROOT, "assets/projects");
  const files = await readdir(dir);
  const managed = await readJson("managed-icons").catch((error) => {
    if (error.code === "ENOENT") return {};
    throw error;
  });
  const owner = (p) => {
    const ref = repository(p);
    return ref?.host === "github" && ref.repo.split("/")[0].toLowerCase();
  };
  const review = [];
  for (const p of projects) {
    const user = owner(p),
      slug = p.slug;
    if (
      blocked.has(slug) ||
      !user || p.archived || p.repoStatus ||
      !/^[a-z0-9-]+$/.test(user) ||
      !/^[a-z0-9-]+$/.test(slug)
    )
      continue;
    const old = managed[slug];
    const names = files.filter((n) => n === slug + ".png" || n === slug + ".jpg");
    if (names.length > 1 || (names.length && (!old || old.owner !== user))) continue;
    const path = names.length ? join(dir, names[0]) : null;
    if (path && hash(await readFile(path)) !== old.sha256) continue; // hand-edited
    const tmp = join(dir, "." + slug + ".tmp");
    try {
      const ref = repository(p);
      if (old?.repositoryId && (old.repositoryId !== p.repositoryIdentity?.id || old.repo !== ref.repo))
        throw Error("Project identity changed");
      const art = await projectArt(ref, p.repositoryIdentity, path ? old : null, inspect);
      if (art?.unchanged) {
        managed[slug] = { ...old, ...art.meta };
        continue;
      }
      let bytes = art?.bytes, meta = art?.meta;
      if (!art) {
        if (old?.blob) throw Error("Repository icon no longer found");
        // One account can maintain many distinct projects. Never use the
        // same account avatar to represent all of them.
        if (projects.some(x => x !== p && owner(x) === user)) continue;
        const res = await fetch("https://avatars.githubusercontent.com/" + user + "?s=96", {
          signal: AbortSignal.timeout(8000), redirect: "error",
          headers: path && old.etag ? { "If-None-Match": old.etag } : {},
        });
        if (path && res.status === 304) continue;
        if (res.status !== 200) throw Error("HTTP " + res.status);
        bytes = await limitedBytes(res);
        meta = { etag: res.headers.get("etag") };
      }
      const ext = avatarType(bytes);
      if (!ext) throw Error("Invalid project icon");
      const sha256 = hash(bytes);
      const dest = join(dir, slug + "." + ext);
      if (!path || old.sha256 !== sha256) {
        await writeFile(tmp, bytes);
        await rename(tmp, dest);
        if (path && path !== dest) await rm(path);
      }
      managed[slug] = { owner: user, sha256, ...meta };
    } catch (error) {
      review.push({ kind: "image", title: "Keeping existing icon for " + p.name, detail: error.message });
    } finally {
      await rm(tmp, { force: true });
    }
  }
  if (Object.keys(managed).length) await writeJsonIfChanged("managed-icons", managed);
  return review;
}
