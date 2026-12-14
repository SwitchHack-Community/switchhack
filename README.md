# S2 Signal

**Live:** https://switchhack.com  
**Repo:** https://github.com/SwitchHack-Community/switchhack

A static, mobile-first answer engine for the Switch 2 scene. White and dark surfaces, an Inter Tight / Inter type system, game box art, and a dated source on every answer.

This is a clean-room build. All copy, markup, class names, icons, and art were
written from the specifications kept locally in `docs/cleanroom/`. No reference
implementation file or image was copied.

## Workspace layout

This folder is the live site repository. Documentation is kept locally in
`docs/` and is **gitignored** — start at `docs/README.md`; the current snapshot
is `docs/PROJECT-STATE.md`.

```text
.                     the S2 Signal site (this repo)
data/                 live and editorial site data
scripts/              build, validate, refresh, link-check
assets/               source CSS, JS, self-hosted fonts, and local game box art
dist/                 generated static output
docs/                 local-only documentation (gitignored)
  cleanroom/          specs, acceptance, provenance, verification
  plans/              product plans and older roadmap docs
  DEPLOYMENT.md       deploy and cutover notes
  PROJECT-STATE.md    current state of the project
  TODO.md             living task list
archive/              old SwitchHack repo, research, reference clones (local-only)
.audit/               headless screenshots and behavior checks
```

- `archive/legacy-switchhack/` still has the old `.git` history. Use
  `git -C archive/legacy-switchhack log` to inspect it.
- `archive/research/` has the demand reports and research notes.
- `archive/reference/` has the two PortWatch reference repos.
- `archive/` and `docs/` are gitignored and local-only. The plans are organized
  under `docs/plans/` for local access; they are not pushed to the public repo.

## Commands

```bash
npm run validate   # data-contract checks; exits non-zero on failure
npm run refresh    # fetch live sources and update data/ (Node-only Tier A)
npm run build      # renders dist/ from data/
npm run check:links # verifies every internal link in dist/
npm run dev        # build, then serve dist/ on http://localhost:4173/
npm run serve      # serve an existing dist/
```

No npm dependencies. Node 22+ (this build was made on Node 25; the browser transport needs global WebSocket). `npm install` is not required.

## Live data refresh

`scripts/refresh/all.mjs` implements the Tier A ingestion spine. It currently updates:

- project releases, stars, last commit and download counts (GitHub/GitLab);
- the official Switch 2 firmware version (Nintendo support, with yls8 as fallback);
- Eglantine wiki compatibility and Eglantine builds;
- 60+ full-game physical releases (Nintendo Life) and 120+ Game Key Cards (Nintendo Everything);
- 73 game rows are collected; the site features the top 20 by popularity, with unverified Switch and PC lanes explicitly marked;
- `data/community.json` — 30 days of r/switch2hacks threads, matched to indexed games into works/issues/question counts, plus the scene tools the subreddit is actually using;
- `data/compat.json` and the Switch lane verdicts — merged from the N Launcher and Kanso maintainer compatibility tables (tier 0), with `data/source-audit.json` recording every endpoint's live status;
- `data/source-health.json` and the local-only `docs/source-health.md`;
- `data/changes.json` from the previous snapshot, only when facts changed.

Responses are cached in `.cache/http/` with a last-good fallback. The cache is gitignored. A fetch failure keeps the last good value instead of blanking the page.

`refresh.yml` runs every 30 minutes, commits only when data changed, opens or updates a `[s2-review]` issue for verdict-level changes, and triggers the deploy workflow. `verify.yml` runs the validator, build and internal link check daily. `heartbeat.yml` keeps the schedules alive.

Reddit, GBAtemp thread HTML and eBay sold listings remain browser/OAuth-gated. GBAtemp's forum RSS and the raw compatibility sources are already in the Tier A path. The optional Python helper (`tools/gbatemp.py`) uses the local `curl_cffi` venv for full thread HTML when needed.

### Gated sources: Reddit and GBAtemp

Both sites answer a plain Node `fetch` with a bot challenge (HTTP 403) and answer a
real browser normally. `scripts/lib/browser.mjs` drives a local Chrome over the
DevTools Protocol on port 9222, with a dedicated profile at `.cache/chrome`, so one
sign-in survives restarts and `npm run refresh` keeps working with no API keys.

The browser starts on demand. To sign in once:

```bash
npm run refresh:community        # launches Chrome with .cache/chrome if needed
# sign in to reddit.com and gbatemp.net in that window, then re-run
```

**r/switch2hacks** tries five transports in order: OAuth (if
`REDDIT_CLIENT_ID`/`REDDIT_CLIENT_SECRET` exist), public JSON, a signed-in browser
JSON read, a rendered-page scrape in the browser (no sign-in), then the capture
file `.cache/reddit/switch2hacks-posts.json`. Posts merge into `data/community.json`
and roll off after 30 days, so a blocked run never blanks the signal. The
rendered-page scrape is the default path today: it reads ~250 posts per run
without any credentials. For the threads that name a tracked game, the step then
opens each thread's comment JSON and stores the selftext plus the top three
replies, which is what the verdict classifier reads. Those fetches are throttled
(six per run) because Reddit rate-limits the JSON endpoints aggressively; the
stored window accumulates the detail across runs.

**GBAtemp** is read by `scripts/refresh/gbatemp.mjs` through the same browser: the
first two pages of the Switch 2 forum, parsed into `data/gbatemp.json` with a
30-day thread index and review items for new scene-relevant threads. A sign-in is
optional for public threads.

On CI there is no signed-in browser, so both steps fall back unless you give the
runner a session. To close that gap, export the cookies once and store them as a
repository secret:

```bash
npm run login            # sign in to Reddit + GBAtemp in the pipeline profile
npm run cookies:export   # writes .cache/cookies.json
```

Paste that file's contents into the `S2_COOKIES` repository secret. `refresh.yml`
passes it to the runner, which replays the cookies into a headless Chrome. Cookies
expire; re-export when CI starts logging `403` for either source.

```bash
npm run refresh:community   # refresh data/community.json only
npm run refresh:compat      # refresh data/compat.json + Switch lanes only
npm run refresh:gbatemp     # refresh the GBAtemp thread index
npm run audit:sources       # probe every source, rewrite data/source-audit.json
```

`SOURCES.md` is the provenance map: which script writes which file, which source backs which claim, what is gated, and what is still missing.

## Deploying to switchhack.com

The intended target is the existing `switchhack.com` domain. This repo is self-contained and uses root-absolute paths, so it must deploy at a domain root, not a `/subpath/`.

1. Create or choose the GitHub repository that will own the site.
2. Set **Settings → Pages → Source** to **GitHub Actions**.
3. Set the custom domain to `switchhack.com` and keep the `CNAME` file.
4. Push `main`; `deploy.yml` validates, builds, checks links and deploys `dist/`.
5. Move the domain at the old repo only after the new site is verified.

`data/site.json` already uses `https://switchhack.com` for canonicals, the sitemap, RSS, badge, status JSON and OG URLs.

## Output

```
dist/
  index.html
  games/index.html
  games/{slug}/index.html         20 game pages
  projects/index.html
  projects/{slug}/index.html      8 project pages
  method/index.html
  {legacy-route}/index.html       65 redirect pages
  data/*.json
  api/status.json
  badge.svg
  feed.xml
  sitemap.xml
  robots.txt
  favicon.svg
  assets/css/signal.<hash>.css    page-scoped, minified
  assets/js/signal.<hash>.js
  assets/fonts/*.woff2
```

32 content pages plus 65 redirect pages (12 legacy routes and 53 removed game
pages) are generated: 97 HTML files in total. The build is deterministic apart from `builtAt`: it uses
`SOURCE_DATE_EPOCH` when set, otherwise the current UTC time.

## Architecture

- `scripts/build.mjs` reads `data/*.json`, renders every page, scopes and minifies CSS per page template, writes the status JSON, SVG badge, RSS feed, sitemap, robots file, and copied data.
- `scripts/validate.mjs` enforces the data contract: required fields, enums, dates, duplicate slugs, evidence tiers and HTTPS URLs, build-result keys, change touch links, minimum counts, and status freshness.
- `scripts/serve.mjs` is a small Node static server. `/games` redirects to `/games/`; `/games/` serves `games/index.html`. HTML is `no-cache`, hashed assets are immutable.
- `scripts/lib/ui.mjs` holds the shared shell, icons, evidence drawers, meters, tags, cards, rows, and footer.
- `assets/css/signal.css` is the readable source stylesheet. The build scopes it to the classes actually used by each page template, compacts variable names, minifies, and hashes the result. Every built stylesheet is 20–39 KB uncompressed and 5–9 KB gzip.
- `assets/js/signal.js` is a vanilla ES module. It adds theme persistence, firmware switching, game search, URL-backed filters, error-code lookup, changelog filters, meter fills, copy buttons, and small form placeholders. Answers are in the HTML first; JavaScript is an enhancement.

## Data

The files in `data/` are the only factual source. The refresh scripts write live facts into them; unknown stays `unknown` or `null`. `checkedAt` and evidence travel with every answer surface.

The configured origin is `https://switchhack.com` in `data/site.json`.
Canonicals, `api/status.json`, `badge.svg`, `feed.xml`, `sitemap.xml` and
`robots.txt` all read from that value.

## Accessibility and motion

- Skip link first, one `h1` per page, visible 3px accent focus ring.
- Firmware choices use `aria-pressed`; result regions use `aria-live="polite"`.
- Filters use buttons with `aria-pressed`; disclosures are native `details`/`summary`.
- `prefers-reduced-motion: reduce` removes entrances, the scan line, and meter animation.
- Touch targets are 44px where the control is a button or primary link; inline citations keep a larger hit area on coarse pointers.
- Light and system themes are persisted; dark is the default and is applied before first paint by a tiny inline boot script.

## Fonts

Inter Tight and Inter are self-hosted Latin WOFF2 subsets under `assets/fonts/`. Sources and OFL 1.1 licenses are listed in `assets/fonts/README.md`.

## Audit

`.audit/` contains headless-Chrome screenshots at 390×844, 768×1024, and 1440×900 for the home, game, scene, and check pages, plus a light-mode capture. `.audit/behavior.mjs` exercises hash preselection, deep links, search, filters, empty states, theme persistence, and the failed-index fallback. `.audit/audit.mjs` captures layout metrics and screenshots.

The latest Lighthouse runs (desktop Chrome launched headlessly, Lighthouse connected over CDP) scored **99 performance, 100 accessibility, 100 best practices, 100 SEO** on the mobile home page (LCP 1.2 s, CLS 0) and **100 / 100 / 100 / 100** on the mobile game page (LCP 1.2 s, CLS 0). The earlier one-shot `npx lighthouse` launcher was flaky in this environment; connecting to an already-running headless Chrome was stable.

The independent acceptance pass and intentional differences are recorded in
`docs/cleanroom/CLEANROOM-VERIFICATION.md` (local-only).

## Documentation

The whole `docs/` folder is gitignored and lives only on this machine. Start at
`docs/README.md`.

- `docs/PROJECT-STATE.md` — what is live and what is next.
- `docs/TODO.md` — the living task list.
- `docs/plans/` — the Switch 2 product plan, clean-room plan, and older plans.
- `docs/cleanroom/` — specs, acceptance, provenance, verification.
