import { createHash } from "node:crypto";
import { siteFooter, siteHeader } from "./frame.mjs";

export const esc = (value) =>
  String(value == null ? "" : value).replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const asDate = (value) => {
  if (!value) return null;
  const raw = String(value);
  const date = new Date(raw.length === 10 ? `${raw}T00:00:00Z` : raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const fmtDate = (value) => {
  const date = asDate(value);
  if (!date) return "Unknown";
  return `${String(date.getUTCDate()).padStart(2, "0")} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};

export const fmtDateTime = (value) => {
  const date = asDate(value);
  if (!date) return "Unknown";
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mi = String(date.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi} UTC`;
};

export const fmtNumber = (value) => {
  if (value == null || value === "") return "Unknown";
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return number.toLocaleString("en-US");
};

export const STAGE_ORDER = ["announced", "proof", "entry", "homebrew", "backups", "persistence", "coldboot", "daily"];

export const STAGE_SCORES = {
  announced: 0,
  proof: 10,
  entry: 25,
  homebrew: 40,
  backups: 55,
  persistence: 70,
  coldboot: 85,
  daily: 100,
};

export const STAGE_LABELS = {
  announced: "Announced",
  proof: "Proof",
  entry: "Entry",
  homebrew: "Homebrew",
  backups: "Backups",
  persistence: "Persistence",
  coldboot: "Coldboot",
  daily: "Daily driver",
};

export const STAGE_NOTES = {
  announced: "A name and a claim.",
  proof: "One public demonstration.",
  entry: "A repeatable way in.",
  homebrew: "Userland homebrew runs.",
  backups: "Backup loading works.",
  persistence: "Survives a reboot.",
  coldboot: "Starts from power-off.",
  daily: "A normal-use path.",
};

export const sha = (value) => createHash("sha256").update(value).digest("hex").slice(0, 8);

/* Links to other sites open in a new tab, so the visitor keeps their place here. */
const newTabs = (html, origin) =>
  html.replace(/<a ((?:(?!target=)[^>])*?\bhref="(https?:\/\/[^"]+)"[^>]*)>/g, (tag, attrs, href) =>
    href.startsWith(origin) ? tag : `<a ${attrs} target="_blank" rel="noopener">`
  );

export const layout = (ctx, options) => newTabs(page(ctx, options), ctx.site.origin);

const page = (ctx, options) => {
  const { site } = ctx;
  const path = options.path || "/";
  const canonical = `${site.origin}${path}`;
  const css = `/assets/css/${ctx.cssFile}`;
  const js = `/assets/js/${ctx.jsFile}`;
  const image = `${site.origin}${options.image || "/og.png"}`;
  const title = options.title;
  const description = options.description;
  const robots = options.robots || "index,follow";
  const jsonLd = options.jsonLd
    ? `<script type="application/ld+json">${JSON.stringify(options.jsonLd).replace(/</g, "\\u003c")}</script>`
    : "";
  const themeBoot = `(function(){var d=document.documentElement;try{var p=localStorage.getItem("s2s-theme")||"light";var m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches;var t=p==="system"?(m?"light":"dark"):p;d.dataset.theme=t;d.dataset.themePref=p;d.style.colorScheme=t;}catch(e){}d.classList.add("js");})();`;

  return `<!doctype html>
<html lang="en" data-theme="light" data-theme-pref="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(canonical)}">
  <meta name="robots" content="${esc(robots)}">
  <meta name="theme-color" content="#f7f7fb">
  <meta name="color-scheme" content="dark light">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${esc(site.name)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:image" content="${esc(image)}">
  <meta property="og:image:alt" content="${esc(options.image ? title : `${site.name}: ${site.tagline}`)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${esc(image)}">
  <link rel="icon" href="${ctx.faviconUrl}" type="image/png">
  <link rel="alternate" type="application/rss+xml" title="${esc(site.name)} news" href="/feed.xml">
  <link rel="preload" href="/assets/fonts/inter-tight-latin-var.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="${css}">
  ${options.stylesheet ? `<link rel="stylesheet" href="${esc(options.stylesheet)}">` : ""}
  <script>${themeBoot}</script>
  ${jsonLd}
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  ${siteHeader(site, path, ctx.builtAt)}
  <main id="main">
    <noscript><style>.res{display:block!important}[data-res][hidden]{visibility:visible!important;margin-top:28px}.tools{display:none!important}</style></noscript>
    ${options.body}
  </main>
  ${siteFooter(site)}
  <script type="module" src="${js}"></script>
</body>
</html>
`;
};
