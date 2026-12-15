# SwitchHack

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
.                     the SwitchHack site (this repo)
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
npm run dev        # preview with sample numbers, built to .preview/, on http://localhost:4173/
npm run serve      # serve an existing dist/
```

No npm dependencies. Node 22+ (this build was made on Node 25; the browser transport needs global WebSocket). `npm install` is not required.

## The home progress bars

`data/meter.json` drives the two bars at the top of the home page. It is edited by hand; the refresh never touches it.

- Each bar is split into equal parts, and each part is a list of lines. Every line is a step Switch 1 has already passed, so Switch 1 scores 100.
- A part scores the share of its lines marked `done`, and a bar is the average of its parts. No game counts feed in.
- A `done` line needs an `https` source, or `npm run validate` fails. When a line is ticked, rewrite its text to say what now works.
- `cutoff` names the firmware that closed the hack. Its release date in `firmware.json` sets where the green part of the Method timeline ends.
- `up` lists future milestones by the lines they would tick. The Method page works out the points from the same rule.

## Check time and project stars

The header and `api/status.json` use `data/refresh.json` for the last validated full refresh. The verdict date comes from `data/answer.json`. A build, a failed check or a partial run leaves the previous refresh time in place. A successful full run advances it even if no other data changed.

Standings use `data/readiness.json` for reviewed quarter fills. The older project milestone score stays separate. Refreshes read repository stars from the project repository or a verified repository in its evidence. A community thread can remain the primary link. When linking a project manually, add a tier-0 evidence entry with kind `repo` and the repository URL. A confirmed zero displays as zero. Unresolved repositories display a dash and temporary API failures retain the previous count.

## Live data refresh

`scripts/refresh/all.mjs` implements the Tier A ingestion spine. It currently updates:

- project releases, stars, last commit and download counts (GitHub/GitLab);
- `data/downloads.json`: one download count per project per day, kept for five weeks, so the Scene page can name the most downloaded project this week;
- the official Switch 2 firmware version (Nintendo support, with yls8 as fallback);
- Eglantine wiki compatibility (the best-build string lives on the game row);
- unknown PC lanes filled from a strong community PC/recomp report cluster, with the Reddit thread as tier-2 evidence (a tier-1 Eglantine result always wins);
- 60+ full-game physical releases (Nintendo Life) and 120+ Game Key Cards (Nintendo Everything and Nintendo Life);
- 73 game rows are collected; the site features the top 20 by popularity, with unverified Switch and PC lanes explicitly marked;
- `data/community.json` and `data/gbatemp.json`, on a local run only. They are raw research: gitignored, never pushed, never copied into `dist/`;
- `data/pulse.json`, the interpreted community layer: recurring topics, hot threads, untracked tools, per-game PC signals and public Discord room counts derived from the raw files. It is public and committed, so a GitHub run that cannot reach Reddit still renders the last good pulse and can still fill a PC lane;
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

**Three subreddits** (r/switch2hacks, r/SwitchPirates2, r/SwitchHacks) are read with different match depths: the scene subs use title + body + replies, the general sub uses titles only. Each tries five transports in order: OAuth (if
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

**Discord** is read through the public invite API — no bot token: `scripts/refresh/discords.mjs` records member and online counts for Nintendo Homebrew, r/switch2hacks, SwitchPirates, ReSwitched, SwitchModders and r/NintendoSwitch2, and flags a server that grows more than 5% in a week.

**GBAtemp** is read by `scripts/refresh/gbatemp.mjs` through the same browser: the
first two pages of the Switch 2 forum, parsed into `data/gbatemp.json` with a
30-day thread index and review items for new scene-relevant threads. A sign-in is
optional for public threads.

Both steps are skipped on GitHub, because their output stays on this machine. Do not
store a login cookie as a repository secret: nothing on GitHub uses one.

```bash
npm run refresh:community   # refresh data/community.json only
npm run refresh:compat      # refresh data/compat.json + Switch lanes only
npm run refresh:gbatemp     # refresh the GBAtemp thread index
npm run refresh:discords    # refresh the Discord pulse
npm run refresh:pulse       # re-interpret community + forum + Discord into data/pulse.json
npm run refresh:pclane      # fill unknown PC lanes from strong community PC reports
npm run refresh:downloads   # append today's download counts to data/downloads.json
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
  games/{slug}/index.html         one page per built game
  projects/index.html
  projects/{slug}/index.html      one page per tracked project
  method/index.html
  {legacy-route}/index.html       65 redirect pages
  data/*.json
  api/status.json
  badge.svg
  feed.xml
  sitemap.xml
  robots.txt
  favicon.svg
  404.html
  og.png
  assets/css/site.<hash>.css
  assets/js/site.<hash>.js
  assets/{fonts,games,hero,projects}/
```

32 content pages plus 65 redirect pages (12 legacy routes and 53 removed game
pages) are generated: 97 HTML files in total. The build is deterministic apart from `builtAt`: it uses
`SOURCE_DATE_EPOCH` when set, otherwise the current UTC time.

## Architecture

- `scripts/build.mjs` reads `data/*.json`, renders every page, minifies the stylesheet, writes the status JSON, SVG badge, RSS feed, sitemap, robots file, and copied data.
- `scripts/validate.mjs` enforces the data contract: required fields, enums, dates, duplicate slugs, evidence tiers and HTTPS URLs, build-result keys, change touch links, minimum counts, and status freshness.
- `scripts/serve.mjs` is a small Node static server. `/games` redirects to `/games/`; `/games/` serves `games/index.html`. HTML is `no-cache`, hashed assets are immutable.
- `scripts/pages/` has one module per page type, plus `parts.mjs` for the pieces they share.
- `scripts/lib/ui.mjs` holds the page shell and formatting helpers; `scripts/lib/frame.mjs` holds the header and footer.
- `assets/css/site.css` is the only stylesheet and `assets/js/site.js` the only script. The script handles the theme, the firmware picker, the games filter and reduced motion. Every answer is in the HTML first.

## Data

The files in `data/` are the only factual source. The refresh scripts write live facts into them; unknown stays `unknown` or `null`. `checkedAt` and evidence travel with every answer surface.

The configured origin is `https://switchhack.com` in `data/site.json`.
Canonicals, `api/status.json`, `badge.svg`, `feed.xml`, `sitemap.xml` and
`robots.txt` all read from that value.

## Accessibility and motion

- Skip link first, one `h1` per page, visible 3px accent focus ring.
- Firmware choices use `aria-pressed`; result regions use `aria-live="polite"`.
- Filters use buttons with `aria-pressed`; disclosures are native `details`/`summary`.
- `prefers-reduced-motion: reduce` pauses the hero animation and stops the hover movement.
- Touch targets are 44px where the control is a button or primary link; inline citations keep a larger hit area on coarse pointers.
- The chosen theme is remembered; light is the default and is applied before first paint by a tiny inline boot script.

## Fonts

Inter Tight and Inter are self-hosted Latin WOFF2 subsets under `assets/fonts/`. Sources and OFL 1.1 licenses are listed in `assets/fonts/README.md`.

## Documentation

The whole `docs/` folder is gitignored and lives only on this machine. Start at
`docs/README.md`.

- `docs/PROJECT-STATE.md` — what is live and what is next.
- `docs/TODO.md` — the living task list.
- `docs/plans/` — the Switch 2 product plan, clean-room plan, and older plans.
- `docs/cleanroom/` — specs, acceptance, provenance, verification.
