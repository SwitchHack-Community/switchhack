# Deploying S2 Signal

The site is a static build. `deploy.yml` validates, builds and publishes `dist/` to GitHub Pages. The intended target is **https://switchhack.com**.

## 1. Choose the repository

The clean-room repo is currently local-only (no remote). Create a repository you control, for example `your-account/switchhack`, or use an existing site repository.

Do **not** deploy this at a subpath such as `switchhack.com/s2/`: the site uses root-absolute URLs (`/assets`, `/data`, `/games/`). A subdomain or a domain root is required.

## 2. Configure GitHub Pages

1. Push `main`.
2. Open **Settings → Pages**.
3. Set **Source** to **GitHub Actions**.
4. Set the custom domain to `switchhack.com`.
5. Keep the root `CNAME` file; `deploy.yml` also writes `dist/CNAME`.
6. Add the repository variable `PAGES_ENABLED=true` (Settings → Variables → Actions) so `deploy.yml` runs. Without it, the deploy job is skipped and only refresh/verify run.
7. Run **Actions → Build & deploy → Run workflow** once.

If the old repository still claims `switchhack.com`, remove the custom domain from the old repository first, or GitHub Pages will keep serving the old site. DNS can stay unchanged if it already points at GitHub Pages.

## 3. What the workflows do

- `deploy.yml` — build, validate, internal link check, deploy on every push to `main`.
- `refresh.yml` — every 30 minutes: refresh GitHub/GitLab, Nintendo firmware, Eglantine/NX2 compatibility, physical lists, source health and the change log; commit only when data changed; open/update `[s2-review]` for verdict-level changes.
- `verify.yml` — daily build, contract validation and link check; opens `[verify]` on failure.
- `heartbeat.yml` — monthly docs-only commit so GitHub does not disable schedules after 60 days.

## 4. What is automatic vs reviewed

Automatic:

- releases, tags, publish dates, download counts, stars, last commit;
- official firmware version;
- Eglantine wiki PC status and build rows;
- Nintendo Life / Nintendo Everything physical format;
- source health and change-log entries.

Reviewed:

- the homepage verdict and safe-combo claim;
- project stage and score;
- a new firmware row starts as `unverified`;
- ban/brick interpretation;
- any claim that turns an `unverified` lane into `yes`/`playable`.

The refresh job never turns a lane into a “safe” claim without a review issue.

## 5. Optional secrets

- `GITHUB_TOKEN` — automatic; raises GitHub API limits.
- `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` — later, for Reddit OAuth.
- `DISCORD_WEBHOOK` — later, for alert fan-out.
- `EMAIL_API_KEY` — later, for the alert form.
- `INDEXNOW_KEY` — optional, for IndexNow submission.

No secret belongs in `data/`.

## 6. Tier B sources

GBAtemp forum RSS is in the Tier A path. Full GBAtemp thread HTML, Reddit and eBay sold listings still need a browser or OAuth session:

```bash
python3 tools/gbatemp.py --rss
python3 tools/gbatemp.py --thread https://gbatemp.net/threads/...
```

`requirements.txt` contains only `curl_cffi`. The Node refresh path needs no Python packages.

## 7. Cutover checklist

- [ ] New repository exists and `main` is pushed.
- [ ] `npm run validate`, `npm run build`, `npm run check:links` pass.
- [ ] GitHub Pages source is GitHub Actions.
- [ ] Custom domain moved from the old repository to the new one.
- [ ] `https://switchhack.com/` returns the new home page.
- [ ] `/games/`, `/physical/`, `/check/`, `/bans/`, `/changelog/`, `/method/` return 200.
- [ ] `/api/status.json`, `/badge.svg`, `/feed.xml`, `/sitemap.xml` return 200.
- [ ] Old routes (`/guide/`, `/directory/`, `/community/`, `/prep/`, `/about/`, `/legal/`, `/builder/`, `/privacy/`) are redirected, archived, or intentionally dropped.
- [ ] Legacy redirects in `data/redirects.json` point at the right new pages. They are static, noindex redirect pages built into `dist/`.
- [ ] Search Console and Bing sitemaps submitted.
- [ ] First `refresh.yml` run is green; `[s2-review]` issue behavior is confirmed.

## 8. Rollback

Point the custom domain back at the old repository and redeploy it. The new site can stay live on its `github.io` URL or a staging subdomain while the data is checked.
