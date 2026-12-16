#!/usr/bin/env node
/**
 * Download and inspect a public release without executing it.
 *
 *   node scripts/inspect-release.mjs --project longshot --write
 *   node scripts/inspect-release.mjs --repo owner/name --tag v1.2.3 --max-mb 25
 *
 * Writes hashes, sizes, detected file types and archive member names to
 * data/release-artifacts.json. No file is launched or executed.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT, readJson, nowIso } from "./lib/refresh-utils.mjs";
import { repository } from "./lib/repository.mjs";

const arg = (name, fallback = null) => {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};

const headers = () => ({
  accept: "application/vnd.github+json",
  "user-agent": "S2Signal/1.0 (+https://switchhack.com)",
  "x-github-api-version": "2022-11-28",
  ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
});

const zipMembers = (buffer) => {
  const names = [];
  const start = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let offset = start >= 0 && start + 22 <= buffer.length ? buffer.readUInt32LE(start + 16) : -1;
  if (offset < 0) return names;
  while (offset >= 0 && offset + 46 <= buffer.length && names.length < 200) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    if (name) names.push(name);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return names;
};

const sniff = (buffer, name) => {
  const head = buffer.subarray(0, 16);
  if (head.subarray(0, 4).toString("hex") === "504b0304") {
    const members = zipMembers(buffer);
    return { kind: "zip", members: members.slice(0, 60) };
  }
  if (head.subarray(0, 2).toString("hex") === "1f8b") return { kind: "gzip" };
  if (buffer.length > 20 && buffer.subarray(0x10, 0x14).toString("ascii") === "NRO0") return { kind: "nro" };
  if (head.subarray(0, 4).toString("ascii") === "%PDF") return { kind: "pdf" };
  if (head.subarray(0, 6).toString("ascii") === "7z\xbc\xaf'\x1c") return { kind: "7z" };
  if (head.includes(Buffer.from("MZ"))) return { kind: "pe-exe" };
  if (/\.(nro|nso|nsp|xci|kip|bin|elf|exe|msi|dmg|zip|7z|rar|tar\.gz|tgz)$/i.test(name)) {
    return { kind: `extension:${name.split(".").pop().toLowerCase()}` };
  }
  return { kind: "unknown" };
};

const download = async (url, maxBytes) => {
  const response = await fetch(url, { headers: { ...headers(), accept: "application/octet-stream" }, redirect: "follow", signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const chunks = [];
  let total = 0;
  for await (const part of response.body) {
    total += part.length;
    if (total > maxBytes) return { skipped: true, reason: `larger than ${maxBytes} bytes` };
    chunks.push(part);
  }
  return { buffer: Buffer.concat(chunks) };
};

const main = async () => {
  let repo = arg("--repo");
  const maxMb = Number(arg("--max-mb", "25"));
  if (!repo && arg("--project")) {
    const docs = await readJson("projects");
    const project = (docs.projects || []).find((item) => item.slug === arg("--project"));
    if (!project) throw new Error(`Unknown project: ${arg("--project")}`);
    const ref = repository(project);
    if (!ref || ref.host !== "github") throw new Error(`Project ${project.slug} has no GitHub repository`);
    repo = ref.repo;
  }
  if (!repo) throw new Error("Provide --repo owner/name or --project slug");
  const releasesResponse = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=10`, { headers: headers(), signal: AbortSignal.timeout(20000) });
  if (!releasesResponse.ok) throw new Error(`Release API HTTP ${releasesResponse.status}`);
  const releases = await releasesResponse.json();
  const tag = arg("--tag");
  const release = tag
    ? releases.find((item) => item.tag_name === tag)
    : releases.find((item) => !item.draft && !item.prerelease) || releases[0];
  if (!release) throw new Error("No matching release");
  const maxBytes = Math.max(1, maxMb) * 1024 * 1024;
  const assets = [];
  for (const asset of release.assets || []) {
    const row = { name: asset.name, size: asset.size, contentType: asset.content_type || null, url: asset.browser_download_url };
    try {
      if (Number(asset.size) > maxBytes) {
        assets.push({ ...row, skipped: true, reason: `larger than ${maxMb} MB` });
        continue;
      }
      const result = await download(asset.browser_download_url, maxBytes);
      if (result.skipped) {
        assets.push({ ...row, skipped: true, reason: result.reason });
        continue;
      }
      const sha256 = createHash("sha256").update(result.buffer).digest("hex");
      assets.push({ ...row, bytes: result.buffer.length, sha256, ...sniff(result.buffer, asset.name) });
    } catch (error) {
      assets.push({ ...row, error: error.message });
    }
  }
  const record = {
    checkedAt: nowIso(),
    repo,
    releaseId: release.id != null ? String(release.id) : null,
    tag: release.tag_name,
    publishedOn: (release.published_at || release.created_at || "").slice(0, 10) || null,
    prerelease: Boolean(release.prerelease),
    assets,
  };
  if (process.argv.includes("--write")) {
    const file = join(ROOT, "data", "release-artifacts.json");
    let doc = { updatedAt: null, releases: {} };
    try {
      const existing = JSON.parse(await readFile(file, "utf8"));
      if (existing?.releases) doc = existing;
    } catch {
      /* first run */
    }
    doc.updatedAt = record.checkedAt;
    doc.releases[`${repo}@${release.tag_name}`] = record;
    await mkdir(join(file, ".."), { recursive: true });
    await writeFile(file, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  }
  console.log(JSON.stringify(record, null, 2));
};

await main();
