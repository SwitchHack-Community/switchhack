import { esc } from "./ui.mjs";

export const REPO_URL = "https://github.com/SwitchHack-Community/switchhack";

const wordmark = `<a class="wm" href="/">Switch<span>Hack</span></a>`;

/** Header for the rebuilt pages. Inner pages get a rule and a marker under the current tab. */
export const siteHeader = (site, path, refreshedAt) => {
  const inner = path !== "/";
  /* Footer-only links (Method) stay out of the header: few visitors need them. */
  const tabs = site.nav
    .filter((item) => !item.footerOnly)
    .map((item) => `<a href="${esc(item.href)}"${inner && path.startsWith(item.href) ? ' aria-current="page"' : ""}>${esc(item.label)}</a>`)
    .join("");
  return `<header class="top${inner ? " line" : ""}"><div class="wrap">
    ${wordmark}
    <nav aria-label="Primary">${tabs}</nav>
    <time class="freshness" data-refresh="${esc(refreshedAt || "")}" aria-label="Update time unavailable">
      <i aria-hidden="true"></i><span class="full">Update time unavailable</span><span class="short">No time</span>
    </time>
    <button class="th" type="button" data-theme-toggle aria-label="Dark theme" aria-pressed="false"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 3a7 7 0 0 1 0 14z" fill="currentColor"/></svg></button>
  </div></header>`;
};

const column = (title, links) =>
  `<div><h2>${title}</h2><ul>${links.filter(Boolean).map(([label, href]) => `<li><a href="${esc(href)}">${esc(label)}</a></li>`).join("")}</ul></div>`;

export const siteFooter = (site) => `<footer class="foot"><div class="wrap">
    <div class="fb">${wordmark}<p>${esc(site.disclaimer)}</p></div>
    <nav aria-label="Footer">
      ${column("Explore", site.nav.map((item) => [item.label, item.href]))}
      ${column("About", [["Sources", "/method/#sources"], ["Report a mistake", "/method/#correction"], ["Legal", "/method/#legal"]])}
      ${column("Follow", [["GitHub", REPO_URL], site.discord && ["Discord", site.discord], ["RSS", "/feed.xml"]])}
    </nav>
  </div></footer>`;
