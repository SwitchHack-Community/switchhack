# Clean-Room Functional Spec

**Product:** S2 Signal — a Switch 2 answer engine
**Document version:** 1.0, 2026-12-14
**Author:** Spec Writer (reference access: yes; implementation code: no)
**Bridge to the builder:** this document describes behavior and content only. It contains no reference class names, file names, or copied prose.

---

## 0. Product contract

S2 Signal answers seven questions in under five seconds:

1. Is the Switch 2 hacked yet?
2. How far along is the hack?
3. Can I hack my console?
4. What is the scene working on?
5. Who or what is banned or bricked?
6. Can I play this game on Switch 2, on PC, or both?
7. If yes, how?

Every answer is a **state + one-line explanation + date + evidence**. The state vocabulary is fixed:

| State | Meaning |
|---|---|
| `YES` | Works today for the stated firmware/hardware, with a caveat. |
| `PARTLY` | Works only on some firmware, only until reboot, or only inside a game. |
| `NO` | No public method for this firmware/model. |
| `WAIT` | A release is expected or the answer is not confirmed. |
| `UNVERIFIED` | A claim without a public, reproducible source. |

A state is never shown without `checkedAt` and at least one evidence entry. A `YES` always exposes a path to the “How” answer.

### Global shell

- Sticky masthead: wordmark, primary navigation (`Answer`, `Games`, `Scene`, `Bans`, `Log`, `Method`), a compact freshness indicator, a theme switch, and a primary button `Check my console`.
- At 640 px and below, the nav links become a horizontal scroll rail. The primary button stays visible as an icon + short label.
- Skip link is the first focusable element.
- Footer: `No files hosted. Facts and links only.`; About, Method, Sources, Legal, DMCA, API, RSS; build timestamp.
- Theme: dark by default, with light and system choices persisted locally. No flash of the wrong theme.
- All pages render meaningful HTML without JavaScript. JavaScript adds filtering, instant answer switching, and search.

### Data and freshness states

Each answer surface supports these states:

- **Loading:** only used by client-side search/filter; show a quiet inline “Loading index…” line, never a full-page spinner.
- **Fresh:** check timestamp is within the page’s freshness window.
- **Stale:** amber tag `Stale — checked N days ago`, with the last known answer still visible.
- **Partial:** the answer exists but a lane is unverified; show `UNVERIFIED` on that lane, not a blank.
- **Empty:** explain the filter and offer `Clear filters`.
- **Error:** if a JSON enhancement fails, keep the statically rendered answer and show `Live filtering unavailable` in small text. Never replace the answer with an error screen.

---

## 1. Home — `/`

### Purpose

Answer “Is the Switch 2 hacked yet?” above the fold on a 390 × 844 phone, then route to the deeper answers.

### Above the fold

- Eyebrow: `SWITCH 2 / SCENE STATUS`.
- H1: `Is the Switch 2 hacked yet?`
- Answer word, large: one of `YES.`, `PARTLY.`, `NOT YET.`, `WAIT.`
- One-sentence catch: the current firmware story in plain language.
- Proof line: `Checked 2026-12-14 09:12 UTC · 4 evidence links`.
- Primary action: `Check my console` (anchors to the quick checker).
- Secondary action: `See what works` (goes to the scene board or the game index).
- Three compact facts: `Best firmware`, `Survives reboot?`, `Donor game needed?`.

### Sections, in order

1. **Quick check strip** — “Which firmware are you on?” Buttons: `23.0.1`, `23.5.0`, `23.6.0`, `Not sure`. Selecting one updates an adjacent result card instantly:
   - state word,
   - what works,
   - what you need (donor game, PC),
   - persistence,
   - risk,
   - `What changes if I update?`,
   - evidence count and date.
   - `Not sure` shows a two-step path to find the firmware in Settings.
2. **Scene board preview** — “What is the scene working on?” Five project tiles, ordered by stage then latest change. Each tile has: project name, kind, stage tag, score bar, one-sentence unlock, blocker, last change date, evidence link, and a link to the project page.
3. **Ban ledger strip** — “Who is banned?” Two latest events. Each shows date, error code, firmware, active/reversed status, one-line cause, and evidence link. Link to the full ledger.
4. **Game search** — “Can you play it?” A search field with six popular game chips. Typing shows up to five matches, each with Switch state, PC state, physical format, and a link to the game page. Keyboard: arrow keys move, Enter opens, Escape closes.
5. **Latest changes** — eight dated entries. Each has date, type tag, title, one-line diff, affected links, and evidence.
6. **Method note** — “Every answer is dated and sourced. We host no files.” Link to `/method/`.

### Interaction and states

- Firmware selection uses `aria-pressed`; the result region is `aria-live="polite"`.
- The selected firmware is reflected in the URL hash (e.g. `#fw=23.5.0`) so it can be shared; loading a hash pre-selects it.
- If the game index fails to load, the popular chips still link to game pages; typing shows `Search unavailable`.
- If there is no current ban, the ban strip says `No active waves recorded` with the last checked date.

### Responsive

- 390: everything stacks; result card follows the firmware buttons; project tiles become a single column; search results are full-width rows.
- 768: project tiles in two columns; hero stays single-column until 900.
- 1200+: hero uses two columns: answer on the left, quick facts and the first action on the right. The answer word is never smaller than 72 px on desktop.

---

## 2. Games index — `/games/`

### Purpose

Let a visitor find one game and see both answers before opening it.

### Content

- H1: `Can you play it on Switch 2 — or on PC?`
- Sub: `One page per game. Two lanes. A dated answer for each.`
- Search field, result count, and filters:
  - Switch state: All / Yes / Partly / No / Unknown.
  - PC state: All / Perfect / Playable / In-game / Intro / Loads / Nothing / Unknown.
  - Physical: All / Complete / Key card / Download required / Unknown.
  - Year: All + the years present in the data.
- A view toggle: `Rows` (default on desktop) and `Cards` (default on mobile). Both show the same fields.
- Each game row/card: title, release year, publisher, Switch badge, PC badge, physical badge, checked date. The whole row is a link; nested links are avoided.
- Sort: `Recently checked`, `Name`, `Release year`.
- Pagination is not needed for 12 seed games; use a `Showing N of N` line.
- Empty state: `No games match those filters.` + `Clear filters`.
- Footer note: `Seed data for the clean-room shell. Unknown stays unknown.`

### Interaction

- Filters update the URL query string and the visible count without reload.
- Search matches title and aliases, case-insensitive, with a small tolerance for punctuation.
- Mobile filters collapse behind a `Filters` button with a badge showing active count.

---

## 3. Game page — `/games/{slug}/`

### Purpose

Answer one game in both lanes, then provide the exact path.

### Above the fold

- Breadcrumb: `Games / {name}`.
- Title and meta: release year, publisher, `Switch 2`.
- Two lane panels side by side:
  - **Switch lane:** state, one-line summary, required firmware, method, ban risk, checked date.
  - **PC lane:** state, best project + build, GPU note, FPS band, confidence and report count, checked date.
- Action row: `How to play on Switch`, `How to play on PC`, `Alert me`, `Report a correction`.
- A `Sources` disclosure is visible above the fold on desktop and one tap away on mobile.

### Sections

1. **Switch lane** — physical format, required firmware, loader, file type, online/ban risk, known issues, evidence.
2. **PC lane** — best build, status ladder, FPS band by GPU tier (only when reports ≥ 5), known issues, confidence, report count, evidence.
3. **How** — two recipes (Switch and PC) with prerequisites, exact build/firmware/loader/GPU, numbered steps, risks, last verified, and a `Copy recipe` button. If no recipe is verified, show `Recipe being verified` and a link to the closest project page.
4. **Physical** — format, offline play, download size, first-launch online, resale range, evidence.
5. **Changes** — every status change for this game, dated, newest first.
6. **Sources** — grouped by tier, with checked date and outbound links.

### States

- One lane may be `UNKNOWN`; the other still renders normally.
- A missing recipe does not hide the “How” heading; it becomes a status.
- If a game slug is not found at build time, the page build fails; at runtime no 404 SPA behavior.
- Stale data uses the global stale badge, not a new color.

---

## 4. Scene board — `/projects/`

### Purpose

Show what the scene is working on and how far each project has actually got.

### Content

- H1: `What is the scene working on?`
- Sub: `Progress is the highest stage a project has demonstrated with a public source. Stars are not progress.`
- Filter rail: All / Exploit / Homebrew / Backups / CFW / Modchip / Emulation / Recomp.
- A compact “stage key” disclosure explaining the eight stages.
- Project tiles ordered by stage score, then latest change. Each tile:
  - name + kind,
  - stage tag + numeric score,
  - a meter with the stage marked,
  - `Unlocks: …` one line,
  - `Blocker: …` one line,
  - latest version/date/downloads,
  - last change,
  - evidence link.
- Count: `8 projects tracked`.

---

## 5. Project page — `/projects/{slug}/`

### Content

- Breadcrumb, title, kind, repo/host link.
- Stage badge, score, and a full meter with all stage labels.
- `Latest` block: version, date, downloads.
- `Unlocks` and `Does not unlock` lists.
- `Blockers` list.
- Timeline: dated releases, commits, and claims, newest first. Each row has a type tag, title, date, one-line detail, and evidence.
- `Claims` disclosure: unverified claims are labeled `UNVERIFIED` and never counted in the score.
- Sources panel.
- CTA: `Follow this project` (links to alerts section or mail capture; for the shell, a `Notify me` button that opens a small inline form).

---

## 6. Console check — `/check/`

### Purpose

One question, one input, one answer: “Can I hack my Switch 2?”

### Content

- H1: `Can I hack my Switch 2?`
- Single question: `Which firmware is your console on?`
- Four large buttons: `23.0.1`, `23.5.0`, `23.6.0`, `Not sure`.
- Result card with:
  - state word,
  - what works,
  - what you need,
  - persistence,
  - coldboot,
  - risk,
  - `What breaks if I update`,
  - evidence list and checked date.
- `Not sure` path: `Settings → System → System Update → System Information`. Show the current version pattern and a note that Nintendo’s menu labels may differ by region.
- A `Start over` action.
- A short “What this does not mean” note: no files hosted, no guarantee, online risk.

### Interaction

- Deep link `/check/?fw=23.6.0` preselects and renders the answer.
- Changing the selection updates the URL with `replaceState`.
- The result region is focusable and announced via `aria-live`.
- Keyboard: arrow keys move between firmware choices.

---

## 7. Ban ledger — `/bans/`

### Content

- H1: `Who is banned, and what broke?`
- Summary strip: active waves, reversed waves, bricks, last checked.
- Error-code lookup: input + `Look up` button. Exact or prefix match; show matching events.
- Filters: All / Bans / Bricks / Active / Reversed / Episodic.
- Event list (cards on mobile, rows on desktop): date, kind, error code, firmware, scope, status, one-line cause, evidence.
- Empty result: `No events match that code.` with `Show all`.
- Note: `Community reports are labeled and never presented as official.`

---

## 8. Changelog — `/changelog/`

### Content

- H1: `What changed?`
- Sub: `Builds, firmware, bans, physical releases, and prices. Newest first.`
- Filter chips: All / Firmware / Project / Game / Ban / Physical / Price.
- A vertical timeline. Each entry: date, type, title, one-line diff, affected links, evidence.
- At least 18 seed entries across the categories.
- `Subscribe` action points to the alert form or RSS.
- Empty state.

---

## 9. Method — `/method/`

### Content

- H1: `How the answers are made.`
- Verdict ladder: `YES / PARTLY / NO / WAIT / UNVERIFIED`, with one sentence each.
- Project stage rubric table: Announced 0, Proof 10, Entry 25, Homebrew 40, Backups 55, Persistence 70, Coldboot 85, Daily driver 100.
- Game ladder: Nothing 0, Loads 10, Intro 25, In-game 50, Playable 30 75, Playable 60 100.
- Confidence rule: 5–9 reports low, 10–29 medium, 30+ high.
- Recency rule: older builds decay.
- Source tiers 0–3 and conflict rule: show both, do not average.
- Update cadence table.
- Correction form: name of page, what is wrong, evidence URL, optional email.
- Definitions: hack, CFW, homebrew, backup, emulator, recomp, persistence, coldboot. Never use “jailbreak” and “CFW” interchangeably.

---

## 10. Global behavior and accessibility

- All interactive targets are at least 44 × 44 px on touch.
- Focus is always visible: 3 px accent ring, 2 px offset.
- Every section has a heading and an accessible name.
- Dynamic result regions use `aria-live="polite"` and are not announced on initial render.
- `prefers-reduced-motion: reduce` disables entrances, bar fills, and shimmer; state is still conveyed by text.
- Color is never the only signal: state words and icons are present.
- Links to external sources open in a new tab with `rel="noopener"`, and the accessible label includes `(opens in a new tab)`.
- No horizontal page scroll at 390 px.
- The HTML title is unique per page. Meta description is unique per page.
- Canonical URLs are absolute and use the configured site origin.

---

## 11. Copy rules

- Short, blunt, specific. One idea per sentence.
- Say “works until you reboot”, not “tethered userland persistence”.
- Use `Switch 2`, `firmware 23.0.1`, `PC`, `donor game`, `backup loader`.
- Do not say “jailbreak” unless explaining the term once in `/method/`.
- Every number has a date or a source; otherwise label it `unverified`.
- Avoid promises: `works`, `reported`, `verified`, `unknown` are different words.
- Never imply Nintendo endorsement. State `Fan-made. No files hosted.` in the footer.

---

## 12. Analytics events (optional)

- `answer_view` on home load.
- `firmware_select` with version.
- `game_search` with query length only, no full query by default.
- `game_open` with slug.
- `source_click` with source id and page.
- `theme_change` with theme.
- `outbound_project_click` with project slug.

No cookies required for page-level counters. Do not send email addresses or free-text queries to analytics.
