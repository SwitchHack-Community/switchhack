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

Version 2 measures practical progress. Each platform has a checklist of player outcomes based on the December scene report. Each check has one vote. A capability needs evidence, and one check in each bar measures the breadth of working results among actual tests. The Method page shows each check and the arithmetic for both bars.

There is no roster or featured-title multiplier. The collectors supply attempted Switch 2 titles, successful and unsuccessful, including results without SwitchHack pages. PC and console tests have separate denominators. Report volume is displayed separately as context. It cannot award a point or certify a result.

`data/scene-benchmark.json` stores the method version and dated capability evidence. Bump the version when changing the tests or calculation, not when a game enters the workload. A new version starts a fresh comparison and retains older history. Refresh the capability sources when their review is due.

Full refreshes run `scores` after the collectors. Use `node scripts/refresh/all.mjs --only=scores` to record a change after review. `data/scene-scores.json` stores the underlying game results and the last 30 score events. A degraded input holds the previous result. A change in the mix of attempted games is recorded separately from a change in a game's verdict.

With `display` set to `active`, the public site shows the revised scores and serves `/api/scene-scores.json`. Setting it to `preview` restores the original public bars while keeping the revised scores in local previews. Run `node tools/replay-scene-scores.mjs` to simulate changes without modifying data. Add `--json` for per-check attribution.

## Check time and project stars

The header shows the age of the loaded site build (`builtAt`). The status endpoint at `api/status.json` separately reports the last validated full refresh (`refreshedAt` from `data/refresh.json`) and the editorial verdict date (`checkedAt` from `data/answer.json`). A build, a failed check or a partial run leaves the previous refresh time in place. A successful full run advances it even if no other data changed.

Standings use `data/readiness.json` for reviewed quarter fills. The older project milestone score stays separate. Refreshes read repository stars from the project repository or a verified repository in its evidence. A community thread can remain the primary link. When linking a project manually, add a tier-0 evidence entry with kind `repo` and the repository URL. A confirmed zero displays as zero. Unresolved repositories display a dash and temporary API failures retain the previous count.

The public summary is generated from the firmware rows at build time and saved on firmware and project refreshes. A new official version starts unconfirmed. A newer verified stable kaiHEN, ns2jb or NX2-Relink release flags a compatibility recheck. The verdict, reviewed date and capabilities remain evidence-based editorial inputs. A social post cannot change them.

Trending counts a title once per project and post. Reddit scores get 3× weight through 48 hours, 2× through 72 hours, 1× through a week and 0.5× through 30 days. The winner needs two posts, a positive weighted total and an eligible project link. A community snapshot older than 72 hours falls back to Latest news.

## Game recommendations

The normal scheduled refresh runs `play` after the project, compatibility and discussion collectors. To update its supporting evidence independently, run `npm run refresh -- --only=play`. This reads existing forum, Discord and Reddit snapshots and checks the public wiki, native PC project, selected GitHub issues and eligible Lichii report pages. It does not launch a browser. The checked-in `data/play-evidence.json` holds structured samples and derived observations for cold builds. Never put raw forum messages or channel IDs there. The build omits this file from public assets.

If the hosted runner cannot read GBAtemp, the existing Mac community collector supplies game observations from public RSS. It sends the check time, thread count and structured build observations alongside its Reddit snapshot. CI rejects forum input over one hour old. Direct RSS failures remain visible in source health even when this fallback covers the recommendation check. To update an existing installation, use `ops/install-community-feed.sh`.

`scripts/lib/play.mjs` builds the project and game links in both directions. `play-signals.mjs` compares eligible options by platform. The comparison has no write access to compatibility verdicts or scores. The Method page describes its rules. Use `node --test tests/play.test.mjs` for freshness, conflict and attribution scenarios.

## Live data refresh

`scripts/refresh/all.mjs` implements the Tier A ingestion spine. It currently updates:

- repository identity, release channels and activity for direct and linked GitHub, GitLab and Forgejo repositories. Linked releases go in `upstream` to preserve the original report. GitLab activity is distinct from a commit.
- `data/downloads.json`: one download count per project per day, kept for five weeks, so the Scene page can name the most downloaded project this week;
- dated official firmware from Nintendo Support. A secondary-only number goes to review.
- Eglantine wiki compatibility (the best-build string lives on the game row);
- PC report clusters for review. Only a matching maintainer result can automatically change a rating.
- 60+ full-game physical releases (Nintendo Life) and 120+ Game Key Cards (Nintendo Everything and Nintendo Life);
- 73 game rows are collected; the site features the top 20 by popularity, with unverified Switch and PC lanes explicitly marked;
- `data/community.json` and `data/gbatemp.json`, on a local run only. They are raw research: gitignored, never pushed, never copied into `dist/`;
- `data/pulse.json` for community signals and Discord room counts. Derived pulse and discovery records remain Git-tracked and can be visible in the public repository. The build excludes both files. A fresh topic can select a known project, but the headline comes from the project record.
- `data/compat.json` and the Switch lane verdicts — merged from the N Launcher and Kanso maintainer compatibility tables (tier 0), with `data/source-audit.json` recording every endpoint's live status;
- `data/source-health.json` and the local-only `docs/source-health.md`;
- `data/changes.json` from the previous snapshot, only when facts changed.

Responses are cached in `.cache/http/` with a last-good fallback. The cache is gitignored. A fetch failure keeps the last good value instead of blanking the page.

Full refresh windows begin at minutes 13 and 43 UTC. GitHub checks every ten minutes for an unfilled window. The Mac timer installed with `sh ops/install-refresh-timer.sh` independently requests the same workflow at those boundaries, on login and on five-minute retries when the published attempt is missing. It uses the existing GitHub CLI login while the Mac is awake. The checkout rechecks the saved start time on main so duplicate triggers skip collection. A manual run can bypass the window. The timer never pushes local data. Reinstall after changing `scripts/refresh-slot.mjs`. Stop the timer with `launchctl bootout "gui/$(id -u)/com.switchhack.refresh-timer"` and remove its plist from LaunchAgents to disable it at login.

For fresh Reddit data when GitHub runners cannot reach Reddit, run `sh ops/install-community-feed.sh` on the Mac that owns the dedicated Chrome profile. This separate agent collects at minutes 05 and 35. It uses installed scripts in Application Support and the current GitHub CLI login to write only `data/community-snapshot.json` to the public `codex/community-feed` branch. This includes public post and reply text. Raw collector files stay on the Mac. The refresh workflow reads the snapshot as JSON, requires a complete collection no older than 25 minutes, then recalculates signals against current game and project data. When missing or stale, normal transports and the existing stored window take over. Reinstall after collector changes. Stop with `launchctl bootout "gui/$(id -u)/com.switchhack.community-feed"` and remove its LaunchAgents plist to disable at login.

 Build, validation, links and tests precede the bot push. A separate final step reports sanitized counts, even on unchanged or failed runs. A failed source check holds the success timestamp back. An expired community window stops topic promotion without blocking independent source updates. Deploy checks the revision on the live domain. Verify checks freshness daily when Pages is enabled.

The first full refresh seeds a comparison in `data/changes.json`. Later News runs use that state across clean checkouts to spot firmware, project stage, game, physical and ban changes. Project releases also carry a bounded event history, so multiple releases between checks can be reported. Other sections compare the last and current states. The build strips comparison data from the public News file.

Run `node --test tests/*.test.mjs` for offline regression tests. Inspect `.cache/review.json` after each local refresh. Keep that file local. Review candidates against maintainer evidence before editing projects, readiness or game results. A new public tag never grants approval. To confirm a historical community PC rating, record matching evidence and the actual editorial date in `pcLane.reviewedOn`. `featured.watch` pins existing pages and new catalog entries carry `published: true`. Only icons with matching provenance and bytes in `data/managed-icons.json` can be refreshed automatically.

Reddit and GBAtemp HTML remain browser/OAuth-gated. GBAtemp's public RSS feed is now ingested directly (`gbatempRss`) and supplies thread bodies and links to discovery from CI. Reddit does **not** require OAuth credentials: the local Chrome profile/scraper and exported `S2_COOKIES` work without an API app (OAuth env vars remain optional if ever available). The workflow can opt in with `CI_COLLECTORS=community`; a local launchd job is the zero-secret alternative. Cold runners fall back to a sanitized `data/community-snapshot.json` committed for the window. Raw `data/community.json` stays local/private and captures salted `authorHash` values, never usernames. The optional Python helper (`tools/gbatemp.py`) still supports local full thread HTML.

### Gated sources: Reddit and GBAtemp

**Reddit** reads r/switch2hacks and r/SwitchPirates2 for game mentions in titles,
bodies and replies. For r/SwitchHacks it matches titles and bodies. The installed
Mac agent uses the dedicated `.cache/chrome` profile. It requests no startup
window and uses one hidden Chrome DevTools target for the entire run. It never
opens a desktop tab, activates a window, sends input or scrolls. If hidden
collection fails, the agent keeps the last published collection time and retries
on the next scheduled run. No OAuth app is needed. Local and CI runs can also
use optional OAuth or public JSON. A capture file in `.cache/reddit/` supplies
historical data only.

- At :05 and :35 the agent reads each newest listing. It processes every row on
  the first page that overlaps saved post IDs. Pinned posts don't stop catch-up.
  It follows Reddit's own next-page links when new posts fill a page.
- For communities active in the last day it revisits two days of votes and
  comments every two hours, and seven days every six hours. Up to six changed
  game threads are checked per run. A private queue retains outstanding reads.
- On installation and once between 2 and 5 a.m. local time it reconciles up to
  30 days of available history, including late approvals. It catches up if the
  previous full scan was over 30 hours ago. Reddit may end a listing sooner.
  Stored posts roll off after 30 days, with a 4,000-post storage limit.
- The agent log at `~/Library/Logs/com.switchhack.community-feed.log` shows
  the number checked, previously unseen IDs, pages and mode per subreddit.
  Zero new posts is a successful check. A failed listing prevents publication.
  Deeper reads are paced. A rate limit stops further background requests until
  the next run.

**Discord** is read through the public invite API — no bot token: `scripts/refresh/discords.mjs` records member and online counts for Nintendo Homebrew, r/switch2hacks, SwitchPirates, ReSwitched, SwitchModders and r/NintendoSwitch2, and flags a server that grows more than 5% in a week. Stored guild IDs and icon hashes feed `scripts/refresh/room-icons.mjs`, which downloads versioned local room icons from the public Discord CDN (`https://cdn.discordapp.com/icons/<guildId>/<icon>.png?size=128`) and falls back to the CDN URL if a fetch fails. Optional opt-in announcement ingestion runs in `scripts/refresh/discord-messages.mjs`. It works with **either** a user token (`DISCORD_USER_TOKEN`, extracted locally with `npm run discord:token` from a signed-in Chrome session) **or** an official bot token (`DISCORD_BOT_TOKEN`); you do not need a bot in the servers. `data/discord-channels.json` already lists the six guilds, and the script auto-discovers their announcement/news channels (type 5). Messages stay private and short excerpts appear in `pulse.json`.

**GBAtemp** is read by `scripts/refresh/gbatemp.mjs` through the separate desktop browser helper for
the first two pages of the Switch 2 forum, and by `scripts/refresh/gbatemp-rss.mjs`
from the public RSS feed in CI. The two merges keep reply counts from the browser
and bodies/links from RSS in `data/gbatemp.json`, with review items for new
scene-relevant threads. A sign-in is optional for public threads.

`community`, `gbatemp` HTML and `art` still default to local-only on GitHub;
setting `CI_COLLECTORS=community` opts the Reddit collector into CI. `S2_COOKIES`,
OAuth secrets and the optional Discord bot token are read from repository secrets
and are never committed.

```bash
npm run refresh:community   # refresh data/community.json only
npm run refresh:compat      # refresh data/compat.json + Switch lanes only
npm run refresh:gbatemp     # refresh the GBAtemp thread index (browser + RSS)
npm run refresh:gbatemp-rss # refresh only the public GBAtemp RSS index
npm run refresh:discords    # refresh Discord pulse + room icons
npm run refresh:discord-messages # collect opt-in Discord announcements (user token or bot)
npm run discord:token       # extract local Discord user token from .cache/chrome
npm run monitor             # external freshness check (status.json age/revision)
npm run inspect:release     # download/hash/inspect one release without running it
npm run record:device-test  # append a first-party device/emulator test result
npm run refresh:pulse       # re-interpret community + forum + Discord into data/pulse.json
npm run refresh:pclane      # collect PC results needing review
npm run refresh:downloads   # append today's download counts to data/downloads.json
npm run audit:sources       # probe every source, rewrite data/source-audit.json
```

`SOURCES.md` is the provenance map: which script writes which file, which source backs which claim, what is gated, and what is still missing.

For an independent 30-minute trigger, the zero-cost default is `scripts/local-refresh.sh` via launchd (`ops/com.switchhack.local-refresh.plist`). Optionally, `ops/cloudflare-cron-worker.mjs` runs on the **free** Cloudflare Workers plan Cron Triggers (no paid plan required). Run `scripts/external-monitor.mjs` from either scheduler to alert on stale or wrong-revision `api/status.json` through a Discord webhook. `scripts/inspect-release.mjs` and `scripts/record-device-test.mjs` support release inspection and first-party test records without adding a new runner.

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
