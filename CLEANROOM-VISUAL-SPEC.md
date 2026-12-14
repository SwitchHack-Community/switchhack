# Clean-Room Visual Spec

**Product:** S2 Signal
**Document version:** 1.0, 2026-12-14
**Purpose:** rebuild the measured *feel* of the reference with new tokens, new components, new copy and new art. No reference stylesheet, SVG path, class name or image is used.

---

## 1. Design direction

**One idea:** a live signal console for the Switch 2 scene.

- Dark, quiet, high-contrast. A near-black field, thin cool-grey rules, one acid-lime accent.
- Big, confident type. The answer word is the loudest object on the page.
- Technical labels are mono, small and spaced. Human explanations are plain sans.
- Surfaces are flat and bordered, not glossy. Depth comes from one soft shadow and a faint inner highlight.
- Art is generated: grid, orbit rings, scan line, node dots. No stock photo, no copied illustration.
- Motion is restrained: a single scan line in the hero, meters that fill once, hover lifts of 1–2 px.

The site should feel like a control room that happens to be readable on a phone.

---

## 2. Tokens

### 2.1 Color — dark (default)

| Token | Value | Use |
|---|---|---|
| `--void` | `#07090b` | page background |
| `--panel` | `#0d1215` | primary surface |
| `--panel-2` | `#11181c` | secondary surface, inputs |
| `--panel-3` | `#162127` | raised rows, active tabs |
| `--line` | `#223039` | hairlines and borders |
| `--line-strong` | `#33454f` | hover borders, focus-adjacent rules |
| `--text` | `#f4f8f4` | primary text |
| `--text-2` | `#c3d0cb` | secondary text |
| `--muted` | `#8da09a` | labels, meta |
| `--faint` | `#60736d` | timestamps, disabled |
| `--accent` | `#c8ff3d` | primary accent, CTA, meter fill |
| `--accent-soft` | `rgba(200, 255, 61, .12)` | tinted backgrounds |
| `--accent-ink` | `#0a1000` | text on accent |
| `--yes` | `#7dffb2` | yes state |
| `--partly` | `#ffd166` | partly / stale |
| `--no` | `#ff6b7a` | no / danger |
| `--wait` | `#7bd7ff` | wait / informational |
| `--unverified` | `#c9a7ff` | unverified claims |
| `--pc` | `#5ce1e6` | PC lane only |
| `--white` | `#ffffff` | rare pure white |

Semantic state tints are `color-mix(in srgb, <state> 12%, transparent)` with a 22% border. Text uses the state color at 90–100% brightness.

### 2.2 Color — light

| Token | Value |
|---|---|
| `--void` | `#f3f6ef` |
| `--panel` | `#ffffff` |
| `--panel-2` | `#eaf0e8` |
| `--panel-3` | `#dfe8dc` |
| `--line` | `#d5dfd4` |
| `--line-strong` | `#b8c7b7` |
| `--text` | `#0d1510` |
| `--text-2` | `#2d3b33` |
| `--muted` | `#5b6c63` |
| `--faint` | `#7b8a82` |
| `--accent` | `#5f8f00` |
| `--accent-soft` | `rgba(95, 143, 0, .12)` |
| `--accent-ink` | `#ffffff` |

Light mode is a secondary experience. Dark mode is the default and must be tested first.

### 2.3 Type

| Role | Family | Size | Weight | Line height | Tracking |
|---|---|---|---|---|---|
| Display / H1 | Space Grotesk | `clamp(44px, 7.2vw, 92px)` | 700 | 0.92 | −0.055em |
| Answer word | Space Grotesk | `clamp(64px, 11.5vw, 144px)` | 700 | 0.82 | −0.07em |
| H2 | Space Grotesk | `clamp(30px, 4vw, 52px)` | 700 | 1.0 | −0.045em |
| H3 | Space Grotesk | `clamp(20px, 2vw, 26px)` | 600 | 1.1 | −0.03em |
| Body | Inter | 15.5px | 400 | 1.6 | 0 |
| Body small | Inter | 13px | 400 | 1.5 | 0 |
| Label / eyebrow | IBM Plex Mono | 11px | 500 | 1.4 | 0.12em, uppercase |
| Meta / date | IBM Plex Mono | 11.5px | 400 | 1.4 | 0.02em |
| Big number | Space Grotesk | `clamp(52px, 8vw, 104px)` | 700 | 0.85 | −0.06em |

Fonts:
- Space Grotesk (display), weights 500/600/700.
- Inter (body), weights 400/500/600.
- IBM Plex Mono (labels), weights 400/500.
- Self-host WOFF2 files under `assets/fonts/`. Subset Latin only. `font-display: swap`.
- Fallback stacks: `"Space Grotesk", "Avenir Next", system-ui, sans-serif`; `Inter, system-ui, -apple-system, "Segoe UI", sans-serif`; `"IBM Plex Mono", "SFMono-Regular", Consolas, monospace`.

### 2.4 Spacing

4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 120.

- Section vertical rhythm: 72px mobile, 96px tablet, 120px desktop.
- Card padding: 20px mobile, 28px tablet, 32px desktop.
- Grid gap: 16px mobile, 24px desktop.
- Control gap: 8px.
- Copy measure: 62ch for body, 48ch for hero explanation.

### 2.5 Layout

- Content max width: `1200px`.
- Gutters: `20px` below 480, `28px` 480–899, `40px` 900+.
- 12-column grid, `24px` gap at 900+.
- Hero grid: `minmax(0, 1.25fr) minmax(320px, .75fr)`, gap 48px.
- Sticky header height: 64px desktop, 60px mobile.
- Radii: `4px` tags, `12px` inputs/rows, `18px` panels, `28px` hero, `999px` pills.
- Border: 1px solid `var(--line)`.
- Shadow: `inset 0 1px 0 rgba(255,255,255,.04), 0 18px 50px rgba(0,0,0,.32)`.
- Hover shadow: `inset 0 1px 0 rgba(255,255,255,.06), 0 24px 70px rgba(0,0,0,.45)`.

### 2.6 Focus

- `outline: 3px solid var(--accent); outline-offset: 2px; border-radius: 4px;`
- Never remove focus without a replacement.

---

## 3. Art system

The hero art is a new composition, drawn with CSS + one inline SVG:

- full-bleed `--void` field inside a 28px-radius hero shell;
- a faint 48px grid at 4% white;
- three concentric orbit rings at 8–14% white, off-centre right;
- a lime node dot with a 6px halo on the second ring;
- a horizontal scan line at 35% height, 1px, accent at 28%, with a soft gradient mask;
- a large radial glow behind the answer, accent at 6%, 500px wide;
- small mono coordinates (`39.9°N / 125.7°E`) at the hero corner, decorative and `aria-hidden`;
- no photograph, no palm trees, no city, no copied vector path.

A small 24px mark in the header: a rounded square with a cut corner and two offset bars, drawn as new SVG primitives. It appears once and is reused at 20px in the footer.

Icons:
- 24 × 24, 1.75px stroke, round caps.
- Draw from primitives: arrow, check, warning triangle, link, search, clock, console, chip, shield, list.
- No icon font, no copied path data. Lucide/Phosphor may be used if every icon is re-exported with new names and the license is recorded.

---

## 4. Component inventory

Each component has a new name. These names are the only class names the builder should use for the listed job.

### `site-header`
- 64px, sticky, `backdrop-filter: blur(16px) saturate(1.2)`, background `color-mix(in srgb, var(--void) 82%, transparent)`.
- Bottom border appears only after 8px scroll.
- Left: `wordmark`. Center/left: `nav-rail`. Right: `freshness`, `theme-switch`, `button button-primary`.
- Mobile: nav rail scrolls horizontally; hide the words on the primary button, keep the icon.

### `wordmark`
- 34px square, accent background, 8px radius, `S2` in `--accent-ink`, mono 13px 600.
- Followed by `SIGNAL` in display 16px, 700, letter-spacing .08em; optional small `SWITCH 2` mono label under it.
- No gradient text.

### `button`
- Base: 44px min height, 999px radius, 16px horizontal padding, 13px mono 500 uppercase tracking .06em.
- Primary: accent background, accent-ink text; hover `translateY(-1px)` and brightness 1.03.
- Secondary: transparent, 1px line border, text; hover border line-strong and background panel-2.
- Ghost: text only, underline on hover.
- Disabled: 45% opacity, no transform.

### `state-tag`
- Mono 10.5px, 600, uppercase, letter-spacing .1em.
- 24px height, 999px radius, 2px 9px padding.
- Background state tint, 1px state border at 22%, text state.
- Always includes the word, not just a dot.

### `hero-verdict`
- Hero shell with 28px radius, min-height 640px desktop / 560px mobile.
- Grid: copy left, `signal-panel` right.
- Copy: eyebrow, H1, `answer-word` in state color, `catch-line` in `--text-2` 18px max 52ch, `proof-line` mono 11.5px muted.
- `action-row`: primary + secondary.
- Right: three `fact-cell` rows stacked in a panel: `Best firmware`, `Persistence`, `Donor game`.
- At 390 the right panel moves below the copy; hero min-height auto.

### `answer-word`
- Display, huge, no gradient. Color by state: yes `--yes`, partly `--partly`, no `--no`, wait `--wait`.
- A 12px accent square sits before the word at baseline, only on desktop.
- `text-wrap: balance`.

### `proof-line`
- Mono 11.5px, muted; contains a live dot (8px, accent, pulse 2.4s), `Checked …`, a middle dot, and `N evidence links` as a link.

### `quick-check`
- Panel with a mono label `I'M ON`.
- A segmented control of four buttons, each 48px high, 1px line, 12px radius, panel-2 background.
- Selected: accent border, accent-soft background, text.
- Result below: `result-strip` with state tag, 20px summary, then a 2×2 detail grid (`Works`, `Needs`, `Survives reboot`, `Risk`).
- On mobile the grid becomes one column.

### `fact-cell`
- 1px top border; row label mono 10.5px muted, value 18px display 600.
- No boxes inside boxes.

### `meter`
- Track 8px, radius 999, background `--panel-3`.
- Fill accent, width set by inline `--value`, transition 900ms `cubic-bezier(.16,1,.3,1)`.
- Stage ticks 1px full-height at every rubric boundary, `--line`.
- Label row under: mono 10px muted; reached stages get accent text and a 6px dot.

### `stage-tag`
- Same geometry as state-tag, but accent tinted. Used for project stages.

### `project-tile`
- Panel, 18px radius, 24px padding, 1px line.
- Top row: project name (H3), `stage-tag`.
- `score-line`: large number + `/100` + stage word.
- `meter`.
- `unlock-line` and `blocker-line`: mono label + 13px text.
- Footer: latest date + evidence link.
- Hover: border line-strong, translateY(-2px), shadow.
- Grid: 1 col <640, 2 col 640–1099, 3 col 1100+.

### `game-row`
- Desktop grid: `minmax(0, 1.4fr) repeat(3, minmax(90px, .6fr)) 120px`.
- Height min 72px, border-bottom 1px line; first row border-top.
- Title 17px display 600; meta 12px muted.
- No card box on desktop; rows live inside one panel.
- Mobile: each row becomes a `game-card` with title, meta, a 2×2 badge grid and checked date.
- Hover: background panel-2; focus ring inset.

### `lane-panel`
- Two side by side at 900+, stacked below.
- Top: kicker `ON SWITCH` / `ON PC`, state-tag.
- Headline: 24px display 600.
- Summary: 14px text-2.
- Detail list: mono labels + values.
- Footer: checkedAt + `evidence-drawer`.

### `evidence-drawer`
- Native `<details>`; summary is mono 11px with a `+` that rotates to `−`.
- Inside: a numbered list of links, each with tier badge (T0–T3), source name, date.
- No animation beyond 140ms color.

### `change-item`
- Grid: 92px date, 1px vertical rule, content.
- Date mono 11px muted.
- Type tag above title.
- Title 16px 600; diff 13px text-2.
- Affected links as small pills.
- Hover: content background panel-2, no movement.

### `ledger-row`
- Grid: date 92px, code 110px, firmware 90px, scope 80px, status 90px, summary 1fr, source 24px.
- Mobile: card with a 2-column key/value grid.

### `filter-rail`
- Flex wrap, 8px gap.
- Each filter is a `button.chip` (new class, distinct from reference) with 36px height, 12px radius, mono 11px.
- Active: accent-soft background, accent border, accent text.
- Search input: 44px, panel-2, 1px line, 12px radius, search icon inside.
- At <640, rail collapses behind `Filters` button; active count in a small accent circle.

### `empty-slab`
- Panel, centered, 48px vertical padding, 1px dashed line.
- Icon 28px muted, headline 18px, one line 13px muted, secondary button.

### `source-note`
- 1px top border, 12px padding-top, mono 10.5px muted.
- `Every claim links to a source. Last build: …`
- Used at the bottom of every answer panel.

### `site-footer`
- 1px top border, panel background.
- 2-column at 900+, stacked below.
- Left: wordmark, 12.5px disclaimer, `No files hosted.`
- Right: mono links, build time, theme note.

---

## 5. Page-specific composition

### Home
1. Header.
2. Hero (full-bleed inset 16px desktop, 8px mobile).
3. Quick check panel overlapping hero by 56px desktop / 24px mobile, max-width 960.
4. Scene preview: H2 + 5 project tiles.
5. Ban strip: one panel, 2 rows, accent left border on active.
6. Game search: large input (56px), popular chips, results list.
7. Changelog preview: 8 entries in a single panel, two columns on desktop? No — one column, date rail.
8. Method note: 2-column panel, big statement left, source tiers right.
9. Footer.

### Games index
- Header, breadcrumb, H1, sub, search + filter rail, one large panel of rows, footer.
- No hero art. A 1px accent line under the H1.

### Game page
- Compact top: breadcrumb, title block, lane panels.
- A sticky in-page rail on desktop (`Switch`, `PC`, `How`, `Physical`, `Changes`, `Sources`) with active section.
- Sections separated by 72px, 1px line between.

### Project page
- Top: title, kind, stage, meter.
- A 2-column body: main timeline left (1.4fr), sticky facts right (.6fr) with unlocks/blockers/latest.
- Mobile: facts first, timeline second.

### Check page
- Centered column max 760.
- H1, one question, four big choices, result card.
- No sidebar. Big whitespace.

### Bans
- Header, summary strip (4 cells), lookup, filters, ledger panel.

### Changelog
- Header, filter rail, timeline with a continuous 1px vertical line at 108px.
- Each entry sits on the line with a 10px node.

### Method
- Header, a long-form 2-column layout: content 1.3fr, sticky contents .7fr.
- Tables become definition lists on mobile.

---

## 6. Responsive rules

| Width | Behavior |
|---|---|
| 390 | single column; hero answer 64–78px; header nav rail scrolls; quick check full width; game rows become cards; project grid 1; filter rail in drawer; sticky section rail hidden. |
| 768 | hero single column; project grid 2; game rows still cards; lane panels stack; quick check 2-column detail grid. |
| 1024 | hero two columns if height allows; project grid 2; game rows become table rows; lane panels side by side; page-specific sticky rail appears. |
| 1440 | 1200px content; project grid 3; hero copy max 760; answer word up to 144px; extra breathing room, not extra density. |

Never hide the answer word, state tags, proof line or primary action at any width.
Never introduce horizontal page scroll. Wide tables become cards.

---

## 7. Motion

| Element | Duration | Easing | Notes |
|---|---|---|---|
| Hover/focus | 140ms | ease-out | border, background, 1px lift |
| Page section entrance | 320ms | `cubic-bezier(.2,.7,.2,1)` | 8px rise, once |
| Meter fill | 900ms | `cubic-bezier(.16,1,.3,1)` | on first intersection only |
| Hero scan line | 8s | linear | infinite; decorative |
| Live dot | 2.4s | ease-in-out | pulse opacity/scale, no layout |
| Details open | 140ms | ease-out | color only |

`prefers-reduced-motion: reduce`:
- no entrance transform,
- meter starts full,
- scan line hidden,
- live dot static,
- all durations 0.01ms.

---

## 8. Measured reference values (for parity, not for copying)

These numbers came from computed styles and screenshots at 390/768/1440. They describe the feel to match.

- Reference content width: 1180px; outer gutter 130px at 1440.
- Reference header: 64px tall; light translucent surface; 8px-pill links.
- Reference hero: 30px radius, 1416px wide inside 12px margins at 1440; 1424px tall on mobile.
- Reference H1: 84px / 80.64px line height at 1440; 42px / 40.32px at 390; weight 900; tracking −3.78px at 84px.
- Reference answer: same size and weight as H1, colored gradient; 48.7px tall at 390.
- Reference body: 15px / 23.25px.
- Reference section H2: clamp 30–44px, weight 800.
- Reference card padding: 30px 34px 26px; mobile 22px 18px.
- Reference overall card overlaps the hero by −132px; mobile hero is 1425px tall, so the overlap is below the first screen.
- Reference section spacing: 88px top margin; changes section 26px.
- Reference project/game cards: 16px grid gap; 1px border; 22px radius; shadow on hover.
- Reference bars: 30px tall main meter; 6px sub-meters; gradient fills; ticks.
- Reference nav collapses to 3 controls on mobile (Lab, language, theme); links scroll horizontally.
- Reference mobile scroll height: 15,296px for the full page; the answer stack must be much shorter.

The new site deliberately differs: 1200px max, 64px header, dark default, acid-lime accent, 18px panel radius, no photo, no gradient text, no countdown, no sponsor card above the fold, and a shorter home page.

---

## 9. Do-not-copy list

The builder must not use:

- Names: `PortWatch`, `PortWatch VI`, `VI`, `Miami`, `GTA`, `Rockstar`, `Take-Two`, `Fluxer`, `Instant Gaming`.
- Clone class names: `nav`, `nav-inner`, `nav-links`, `wrap`, `card`, `hero`, `hero-inner`, `hero-copy`, `hero-side`, `hero-art`, `hero-photo`, `hero-scrim`, `eyebrow`, `answer`, `lede`, `kicker`, `big-score`, `overall`, `overall-head`, `mega`, `mega-track`, `mega-fill`, `mega-labels`, `race`, `effort`, `e-rank`, `e-title`, `e-score`, `e-summary`, `e-details`, `e-foot`, `ladder`, `ladder-explain`, `changes-card`, `changes`, `news`, `method`, `gw-explain`, `section`, `section-head`, `sub`, `more-link`, `mini-title`, `chip`, `chips`, `controls`, `sort`, `tooltip`, `reader`, `pinned`, `countdown`.
- File names: `style.css`, `app.js`, `scoring.js`, `build-stats.js`, `index.html` at the repo root is allowed only as a generated build artifact, not as a copied template.
- SVG path data, especially the circular gradient marks, palm tree, sun, city, countdown and Lab flask.
- Photography: `hero-miami.jpg`, `social-miami.jpg`, `4lwayz-2.jpg`, any game art from the reference.
- Copy: any full sentence from the reference. Rewrite meaning, not words.

---

## 10. Acceptance for the visual layer

- At 390 × 844 the answer word, catch line, proof line and primary action fit above the fold.
- At 390 there is no horizontal scroll anywhere.
- The page reads as dark, high-contrast, one-accent, big-type, thin-rule — not as a generic Tailwind dashboard.
- State is legible without color.
- The hero art is generated from CSS/SVG, not a copied image.
- No class name or SVG path from the reference appears in the new repo.
- Lighthouse mobile performance ≥ 90 on a game page; LCP < 2.5s; CLS < 0.1.
- `prefers-reduced-motion` leaves the page fully usable.
