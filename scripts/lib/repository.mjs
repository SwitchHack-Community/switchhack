// A thread or website can remain the primary project link while its repository supplies stars.
const hosts = { "github.com": "github", "gitlab.com": "gitlab", "git.magicbean.dev": "forgejo" };

export function repoFromUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  const host = hosts[url.hostname.toLowerCase().replace(/^www\./, "")];
  const [, owner, name] = url.pathname.split("/");
  if (!host || url.protocol !== "https:" || !owner || !name || !/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(name)) return null;
  return { host, repo: owner + "/" + name.replace(/\.git$/, "") };
}

export function repository(project) {
  if (project.repoStatus === "moved") return null;
  if (project.repo && ["github", "gitlab"].includes(project.host)) {
    return { host: project.host, repo: project.repo };
  }
  const refs = (project.evidence || []).filter(e => e.kind === "repo" && e.tier === 0);
  return [project.repoUrl, ...refs.map(e => e.url)].map(repoFromUrl).find(Boolean) ?? null;
}
