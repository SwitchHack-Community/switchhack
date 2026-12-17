import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MAX_SOURCE = 1024 * 1024;
const clean = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// Prefer the project's own name over generic app icons. Never pick the
// first screenshot, social card, dependency, UI glyph or companion logo.
export function iconCandidates(tree, name) {
  const candidates = [];
  for (const item of tree) {
    if (item.type !== "blob" || !/^100(644|755)$/.test(item.mode) || !(item.size > 0 && item.size <= MAX_SOURCE) ||
        !/^[a-f0-9]{40}$/.test(item.sha)) continue;
    const parts = item.path.toLowerCase().split("/");
    const file = parts.pop().match(/^([\w.-]+)\.(png|jpe?g)$/);
    if (!file || parts.length > 3 || parts.some(dir => !/^[\w-]+$/.test(dir) ||
      /^(?:deps|vendor|external|node_modules|tests?|examples?|tools|third[_-]?party|icons|themes|screenshots)$/.test(dir))) continue;
    const stem = clean(file[1]);
    const named = [clean(name), clean(name) + "icon", clean(name) + "logo"].includes(stem);
    if (!named && !["icon", "appicon", "logo"].includes(stem)) continue;
    const standard = parts.every(p => /^(assets?|res|resources|images|docs|public|src|app|builder|menu|branding)$/.test(p));
    if (!named && !standard) continue;
    candidates.push({ ...item, rank: (named ? 0 : 10) + parts.length + (stem === "logo" ? 1 : 0) });
  }
  return candidates.sort((a,b) => a.rank - b.rank || a.path.localeCompare(b.path));
}

async function github(path, limit, accept = "application/vnd.github+json") {
  const headers = { accept };
  if (process.env.GITHUB_TOKEN) headers.authorization = "Bearer " + process.env.GITHUB_TOKEN;
  const res = await fetch("https://api.github.com" + path, {
    headers, redirect: "error", signal: AbortSignal.timeout(12000),
  });
  if (res.status !== 200) throw Error("GitHub artwork HTTP " + res.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > limit) throw Error("Oversized GitHub artwork response");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Only bounded, structurally checked raster data reaches a local resizer.
async function thumbnail(bytes, type) {
  const dir = await mkdtemp(join(tmpdir(), "switchhack-icon-"));
  const input = join(dir, "source." + type), output = join(dir, "icon." + type);
  try {
    await writeFile(input, bytes);
    const options = { timeout: 8000, stdio: "ignore" };
    if (process.platform === "darwin")
      execFileSync("/usr/bin/sips", ["-Z", "256", input, "--out", output], options);
    else
      execFileSync("convert", [input, "-thumbnail", "256x256", "-strip", output], options);
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function projectArt(ref, identity, old, inspect, read = github) {
  if (identity?.provider !== "api.github.com" || !/^\d+$/.test(identity.id)) return null;
  const root = "/repositories/" + identity.id;
  const tree = JSON.parse(await read(root + "/git/trees/HEAD?recursive=1", 8 * 1024 * 1024));
  if (!/^[a-f0-9]{40}$/.test(tree.sha) ||
      tree.url?.toLowerCase() !== ("https://api.github.com/repos/" + ref.repo + "/git/trees/" + tree.sha).toLowerCase())
    throw Error("Repository identity or name changed");
  if (tree.truncated) throw Error("Incomplete repository tree");
  const choices = iconCandidates(tree.tree, ref.repo.split("/")[1]);
  for (const item of choices.slice(0, 4)) {
    const meta = { repo: ref.repo, repositoryId: identity.id, path: item.path, blob: item.sha };
    if (old?.blob === item.sha && old.repositoryId === identity.id) return { meta, unchanged: true };
    const bytes = await read(root + "/git/blobs/" + item.sha, MAX_SOURCE, "application/vnd.github.raw+json");
    const digest = createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
    if (item.size !== bytes.length || digest !== item.sha) throw Error("GitHub image blob mismatch");
    const type = inspect(bytes, true);
    if (!type) continue;
    const icon = inspect(bytes) ? bytes : await thumbnail(bytes, type);
    if (inspect(icon)) return { meta, bytes: icon };
  }
  if (choices.length) throw Error("No valid square project icon");
  return null;
}
