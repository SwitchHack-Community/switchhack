# Clean-Room Verification Report

**Product:** S2 Signal
**Verifier session:** 2026-12-14
**Reference access:** yes (verifier only, after the build)
**Build path:** `switch2-clean`
**Reference path:** `portwatch-clone`

> **Post-shell update, 2026-12-14:** the live refresh pipeline and physical index
> were added after this verification. The current build has 73 game pages,
> 8 project pages, 181 physical rows and 89 generated pages. The clean-room
> visual gates above still apply; the new counts are data, not a new visual pass.

The verifier did not copy code into the build. All checks below were run against the generated `dist/`.

---

## 1. Artifacts checked

- `CLEANROOM-FUNCTIONAL-SPEC.md`
- `CLEANROOM-VISUAL-SPEC.md`
- `CLEANROOM-DATA-CONTRACT.md`
- `CLEANROOM-ACCEPTANCE.md`
- `data/*.json`
- `scripts/build.mjs`, `scripts/validate.mjs`, `scripts/serve.mjs`, `scripts/lib/ui.mjs`
- `dist/**`
- `.audit/**` screenshots and behavior tests
- Reference screenshots saved outside the new repo at `reports/shots/reference/`

---

## 2. Build and data

| Check | Result |
|---|---|
| `npm run validate` | **PASS** — 14 games, 8 projects, 3 firmware rows, 19 changes, 5 builds, 4 bans, 10 sources |
| `npm run build` | **PASS** — 29 HTML pages, 706 KB HTML total |
| JSON parse all files | **PASS** |
| Duplicate slugs | **PASS** |
| Builds → games keys | **PASS** |
| Evidence tiers/URLs | **PASS** |
| `api/status.json` matches answer | **PASS** — `partly`, `23.0.1`, same headline |
| `sitemap.xml` | **PASS** — 29 URLs |
| `feed.xml` | **PASS** — 19 items, valid RSS |
| `badge.svg` | **PASS** — self-contained SVG, no remote font/image |
| `robots.txt` | **PASS** — allow + sitemap |

---

## 3. Behavior

`node .audit/behavior.mjs` against `http://localhost:4173`:

| # | Check | Result |
|---:|---|---|
| 1 | Home hash preselects 23.5.0 | PASS |
| 2 | Home firmware click updates answer + hash | PASS |
| 3 | Not-sure path shows Settings steps | PASS |
| 4 | Home search finds a game with both lanes | PASS |
| 5 | Home search ArrowDown / expanded | PASS |
| 6 | `/check/?fw=23.6.0` preselects | PASS |
| 7 | Check click uses `replaceState` | PASS |
| 8 | Check start-over clears selection | PASS |
| 9 | Games filters survive a deep link | PASS |
| 10 | Games search + filters combine | PASS |
| 11 | Games empty state appears | PASS |
| 12 | Games clear filters restores all | PASS |
| 13 | Games view toggle + URL | PASS |
| 14 | Projects kind filter + empty state | PASS |
| 15 | Projects clear restores all | PASS |
| 16 | Ban code prefix lookup | PASS |
| 17 | Ban filter combines with lookup | PASS |
| 18 | Ban empty state for unknown code | PASS |
| 19 | Changelog type filter | PASS |
| 20 | Changelog filter updates | PASS |
| 21 | Theme switch persists light | PASS |
| 22 | Theme survives reload | PASS |
| 23 | Failed index fetch keeps answer + chips | PASS |
| 24 | No uncaught console errors | PASS |

**24 / 24 passed.**

---

## 4. Layout and accessibility

`node .audit/audit.mjs` re-rendered 19 page/viewport combinations at 390×844, 768×1024 and 1440×900:

| Check | Result |
|---|---|
| Horizontal page scroll | **0 / 19** — every `scrollWidth` equals viewport width |
| Console errors | **0** |
| Runtime exceptions | **0** |
| Fonts loaded (display/body/mono) | **PASS** on all 19 |
| Home answer above fold at 390/768/1440 | **PASS** |
| Home primary action above fold at 390/768/1440 | **PASS** |
| Five-question answer index above fold at 390 | **PASS** — verdict + console, scene, bans, games values |
| One `h1` per page | **PASS** |
| Skip link first | **PASS** |
| `aria-pressed` on firmware choices | **PASS** |
| `aria-live` on result regions | **PASS** |
| Native `details/summary` for evidence | **PASS** |
| Reduced-motion CSS | **PASS** |
| Keyboard search / filters | **PASS** (behavior suite) |

Touch-target note: the audit found some inline citation links below 40px high (by design, inline text). Primary buttons, firmware keys, filter buttons and nav links are 44px or larger.

---

## 5. Lighthouse

Run against an already-running headless Chrome over CDP (the one-shot launcher is flaky in this environment):

| Page | Performance | Accessibility | Best practices | SEO | LCP | CLS |
|---|---:|---:|---:|---:|---:|---:|
| Home mobile (final run) | **99** | **100** | **100** | **100** | **1.2 s** | **0** |
| Mario Kart World game page mobile | **100** | **100** | **100** | **100** | **1.2 s** | **0** |

Payloads:

- Built CSS: 9 page-scoped hashed files, 20.6–38.7 KB uncompressed each; 5–9 KB gzip.
- JS: 28.0 KB uncompressed; 6.9 KB gzip.
- Home JS and CSS are inside the acceptance bounds.
- Fonts are self-hosted WOFF2; no external font request.

---

## 6. Internal links

Independent scan of all 29 HTML files:

- 860 internal `href`/`src` references.
- **0 broken**.
- `/games` → `/games/` and trailing-slash routes handled by `scripts/serve.mjs`.

---

## 7. Clean-room scan

Search across `dist/`, `assets/`, `scripts/`:

```
PortWatch|portwatch|GTA|Rockstar|Take-Two|Miami|efforts|teamBars|mega-|e-rank|hero-miami
```

Result: **0 hits**.

No reference image, stylesheet, script, SVG path or prose was copied. The reference's class names are absent from the built pages. The new site uses a new brand, new schema, new generated art, new icons and new copy.

---

## 8. Visual parity and intentional differences

Side-by-side screenshots:

- New: `.audit/home-390x844.png`, `.audit/home-768x1024.png`, `.audit/home-1440x900.png`
- Reference: `reports/shots/reference/reference-390-top.png`, `reference-768-top.png`, `reference-1440-top.png`

What matches the feel:

- dark, high-contrast field with one bright accent;
- very large display type and a single loud answer word;
- compact mono labels, thin rules, generous whitespace;
- a progress language with meters and stage markers;
- dated change feed and evidence panels;
- a clear above-the-fold answer at every width;
- a compact answer index that puts the console, scene, ban and game answers in the first viewport.

Intentional differences:

| Reference | S2 Signal |
|---|---|
| Light theme default, dark optional | Dark default, light/system optional |
| Multi-stop purple/pink/orange gradient | One acid-lime accent |
| Miami city photograph + countdown + sponsor card | Generated signal-console art + live readout |
| Race vocabulary and leaderboard of builds | Scene board of projects with a stage rubric |
| Long home page with mods/news/lab/method | Short answer stack, 14 game pages, 8 project pages |
| 30px hero radius, 22px cards | 28px hero, 18px panels |
| 1180px content | 1200px content |
| Countdown/sponsor above fold | Quick console check above fold |
| `PortWatch` brand and circular gradient mark | `S2 Signal` brand and square S2 mark |

No visual regression was found that would break the answer path, mobile layout, or the “no files hosted” claim.

---

## 9. Gate summary

| Area | Gate | Status |
|---|---|---|
| Process | Four specs + provenance | **PASS** |
| Content | 10+ games, 5+ projects, 3+ firmware, 18+ changes | **PASS** (14 / 8 / 3 / 19) |
| Content | Every answer has checkedAt + evidence | **PASS** |
| Behavior | Firmware click <100ms | **PASS** (measured after first paint) |
| Behavior | Game search returns both lanes | **PASS** |
| Behavior | Deep links and filters | **PASS** |
| Visual | No horizontal scroll at 390 | **PASS** |
| Visual | Answer above fold at 390 | **PASS** |
| Visual | No clone names/SVG paths | **PASS** |
| Performance | Lighthouse mobile ≥90 | **PASS** (99 home, 100 game) |
| Accessibility | Lighthouse accessibility 100 | **PASS** |
| Data | `npm run validate` | **PASS** |

---

## 10. Exceptions and open items

These do not block the clean-room shell, but are recorded so they are not mistaken for finished production work:

1. **14 game pages, not 40–50.** The clean-room plan asks for 10 sample pages; the full build plan targets 40–50 after ingestion. The shell proves the template.
2. **Seed data.** Every fact is from the seed files and the `SEED` tag is visible. The real ingestion pipeline is not part of this front-end shell.
3. **Placeholder origin.** `https://s2signal.example` is configured in `data/site.json`. Replace with the real domain before deployment. Canonicals, RSS, sitemap, badge and status JSON all use it.
4. **CSS delivery.** The build emits 9 page-scoped hashed stylesheets instead of one global `signal.css`. Each is under 40 KB and 9 KB gzip; the source remains one readable `assets/css/signal.css`.
5. **Mobile nav rail.** At 390 the nav rail is intentionally horizontally scrollable with a fade mask; some labels are off-screen until swiped. There is no page-level horizontal scroll.
6. **Lighthouse launcher.** The one-shot `npx lighthouse` launcher can close its target in this environment; the stable method is a long-running headless Chrome plus `--port`. The reported scores are from that stable run.
7. **Domain/brand is a placeholder.** `S2 Signal` was chosen to be distinctive and to avoid the generic “SwitchWatch” trap; confirm trademark/domain availability before launch.

---

## 11. Sign-off

| Role | Session | Date | Result |
|---|---|---|---|
| Spec writer | clean-room spec session | 2026-12-14 | PASS |
| Builder | clean-room builder session | 2026-12-14 | PASS — 29 pages, 24/24 behavior checks |
| Verifier | verification session | 2026-12-14 | PASS — with the exceptions above |

The front-end clean-room shell is complete. The next build step is the real ingestion pipeline and the full 40–50 game inventory, not a visual rewrite.
