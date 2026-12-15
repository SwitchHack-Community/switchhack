import { repository } from "../lib/repository.mjs";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT, readJson, logStep } from "../lib/refresh-utils.mjs";

// Local project marks always win. Only use an owner avatar for one unambiguous repository.
export async function runIcons() {
  const { projects } = await readJson("projects");
  const dir = join(ROOT, "assets/projects");
  const existing = new Set((await readdir(dir)).map((name) => name.replace(/\.(png|jpg)$/, "")));
  const owner = (p) => {
    const ref = repository(p);
    return ref?.host === "github" && ref.repo.split("/")[0].toLowerCase();
  };
  for (const project of projects) {
    const user = owner(project);
    if (!user || !/^[a-z0-9-]+$/.test(user) || !/^[a-z0-9-]+$/.test(project.slug)) continue;
    if (existing.has(project.slug) || project.repoStatus === "moved" || projects.filter(p => owner(p) === user).length > 1) continue;
    try {
      const res = await fetch(`https://avatars.githubusercontent.com/${user}?s=96`, { signal: AbortSignal.timeout(8000), redirect: "error" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      const signature = bytes.subarray(0, 8).toString("hex");
      const ext = signature === "89504e470d0a1a0a" ? "png" : signature.startsWith("ffd8ff") ? "jpg" : null;
      if (!ext || bytes.length > 256000) throw new Error("Invalid avatar");
      await writeFile(join(dir, project.slug + "." + ext), bytes, { flag: "wx" });
      logStep(`Saved ${project.slug} avatar`);
    } catch (error) {
      logStep(`Keeping initials for ${project.slug}: ${error.message}`);
    }
  }
}
