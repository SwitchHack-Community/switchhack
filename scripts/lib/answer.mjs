// Rebuild the public summary from verified rows. No forum text, tag name or
// release description can supply a capability claim or change the verdict.
const versions = new Intl.Collator("en", { numeric: true });
const core = new Map([["kaihen", "kaiHEN"], ["ns2jb", "ns2jb"], ["nx2-relink", "NX2-Relink"]]);

export function publicAnswer(answer, firmware, projects) {
  const rows = firmware.releases.filter(r => /^\d+\.\d+\.\d+$/.test(r.version))
    .sort((a, b) => versions.compare(b.version, a.version));
  const latest = rows[0];
  if (!latest) return answer;
  const best = rows.find(r => r.state === "yes");
  const limited = rows.filter(r => r.state === "partly" && r.entry === "inside a game");
  const sentences = [];
  if (best) {
    const duration = best.persistence === true ? " even after a restart"
      : best.persistence === false ? " until you restart" : "";
    sentences.push("On " + best.version + ", you can run unofficial apps" + duration + ".");
  }
  if (["unverified", "unknown", "wait"].includes(latest.state)) {
    sentences.push("Support for firmware " + latest.version + " is still unconfirmed.");
  } else if (latest.state === "no") {
    sentences.push("Firmware " + latest.version + " has no confirmed public method.");
  } else if (latest.state === "partly" && latest.entry !== "inside a game") {
    sentences.push("Firmware " + latest.version + " has limited support for unofficial apps.");
  } else if (limited.length && latest.state === "partly") {
    const names = limited.slice(0, 2).reverse().map(r => r.version).join(" and ");
    sentences.push("On " + names + ", " + (best ? "they" : "unofficial apps") + " only run inside a game.");
  }

  // Only report a new stable release from an identity-checked core repository.
  // A release warrants a recheck. It does not prove new firmware support.
  const changed = projects.projects.filter(p => {
    const release = p.upstream || p.latest;
    return core.has(p.slug) && p.repositoryIdentity && !p.archived && !p.repoStatus &&
      release && !release.prerelease && release.publishedOn > answer.checkedAt.slice(0, 10) &&
      p.evidence.some(e => e.tier === 0 && e.kind === "release");
  }).sort((a, b) => (b.upstream || b.latest).publishedOn.localeCompare((a.upstream || a.latest).publishedOn));
  const project = changed[0];
  if (project && latest.state !== "unverified" && latest.releasedOn <= (project.upstream || project.latest).publishedOn) {
    const release = project.upstream || project.latest;
    const date = new Date(release.publishedOn + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    sentences.splice(best ? 1 : 0, 1, core.get(project.slug) + " was updated on " + date + ". Compatibility needs a recheck.");
  }
  if (answer.modchip === true) sentences.push("A hardware modification is also confirmed.");
  return { ...answer, headline: sentences.join(" ") || answer.headline };
}
