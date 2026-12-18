// Check the rendered HTML and sitemap together. A file can exist but send a
// visitor (or crawler) to a missing section, another redirect or a noindex page.
export function checkIndexing(origin, documents, sitemap) {
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const listed = new Set(urls);
  const errors = [];
  if (!urls.length || listed.size !== urls.length) errors.push("Empty sitemap or duplicate URL");
  const indexable = new Set();
  const redirects = new Map();
  for (const [route, html] of documents) {
    const canonical = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map(m => m[1]);
    const to = html.match(/<meta http-equiv="refresh" content="0; url=([^"]+)"/)?.[1];
    const noindex = /<meta name="robots" content="[^"]*noindex/.test(html);
    const expected = origin + (to || route).split("#")[0];
    if (canonical.length !== 1 || canonical[0] !== expected) errors.push(`${route} must have one canonical pointing to ${expected}`);
    if (to) redirects.set(route, to);
    if (to || route === "/404.html") {
      if (!noindex) errors.push(`${route} must be excluded from indexing`);
    } else {
      if (noindex || !listed.has(origin + route)) errors.push(`${route} is blocked or missing from sitemap`);
      indexable.add(route);
    }
  }
  for (const url of listed) {
    if (!url.startsWith(origin + "/") || !indexable.has(url.slice(origin.length))) errors.push(`Invalid sitemap destination: ${url}`);
  }
  for (const [from, to] of redirects) {
    const [path, id] = to.split("#");
    if (!indexable.has(path) || (id && !documents.get(path).includes(` id="${id}"`))) errors.push(`Invalid redirect: ${from} → ${to}`);
  }
  for (const route of indexable) {
    const html = documents.get(route);
    for (const [, game, key] of html.matchAll(/href="(\/games\/[a-z0-9-]+\/)#([a-z0-9-]+)"/g)) {
      const target = documents.get(game);
      if (!target?.includes(` id="${key}"`)) errors.push(`${route} links to missing section ${game}#${key}`);
      if (route.startsWith("/projects/") && !target?.includes(`href="${route}"`))
        errors.push(`${game} lacks return link to ${route}`);
    }
    for (const [, key] of html.matchAll(/data-pick="([a-z0-9-]+)"/g)) {
      if (!html.includes(`data-route="${key}"`)) errors.push(`${route} recommends a missing project ${key}`);
    }
  }
  if (!indexable.has("/")) return [...errors, "Missing indexable homepage"];
  const reachable = new Set(["/"]);
  for (const route of reachable) {
    for (const [, target] of documents.get(route).matchAll(/<a [^>]*?href="(\/[^"?#]*)/g)) {
      if (redirects.has(target)) errors.push(`${route} links to redirect ${target}`);
      if (indexable.has(target)) reachable.add(target);
    }
  }
  for (const route of indexable) {
    if (!reachable.has(route)) errors.push(`${route} cannot be reached from the homepage`);
  }
  return errors;
}
