# Clean-Room Acceptance

**Product:** S2 Signal
**Version:** 1.0, 2026-12-14
**Rule:** acceptance is behavioral and visual. It is not a diff against the reference.

---

## 1. Process gate

- [ ] Four specs exist: functional, visual, data contract, acceptance.
- [ ] `CLEANROOM-PROVENANCE.md` is complete for every session that saw the reference.
- [ ] The builder did not open `portwatch-clone/`; if it did, that is recorded.
- [ ] No reference implementation file was copied into the new repo.
- [ ] The reference repo was not edited during the build.

---

## 2. Content gate

- [ ] Home answers “Is the Switch 2 hacked yet?” above the fold at 390 × 844.
- [ ] The answer word, catch line, checked timestamp, evidence count and primary action are all visible before scrolling at 390.
- [ ] The quick check produces a different, correct result for each firmware button.
- [ ] Game search returns a Switch state and a PC state for a known game.
- [ ] At least 10 game pages exist and load.
- [ ] Every game page answers Switch and PC above the fold.
- [ ] At least 5 project pages exist and load.
- [ ] At least 3 firmware rows exist.
- [ ] At least 18 changelog entries exist.
- [ ] Every answer-bearing object has `checkedAt` and at least one `evidence` entry.
- [ ] No `YES` or `Playable` answer lacks a “How” link or a “Recipe being verified” status.
- [ ] The ban ledger includes at least one ban, one brick, one reversed event and one active event (or an explicit empty state if no active event is known).
- [ ] Every page links to Method and Sources in the footer.
- [ ] No prose was copied from the reference; a spot check of the hero, a project tile and a change entry confirms the meaning is preserved but the words are new.

---

## 3. Behavior gate

- [ ] Firmware click changes the verdict in under 100 ms after first paint.
- [ ] `/check/?fw=23.6.0` opens with the correct answer preselected.
- [ ] Game search is keyboard-operable: type, ArrowDown/ArrowUp, Enter, Escape.
- [ ] Filter state is reflected in the URL and survives a reload.
- [ ] Empty filter results show an empty state, not a blank panel.
- [ ] A failed search index fetch leaves the static page usable and shows a quiet error note.
- [ ] Theme choice persists across reloads.
- [ ] The page has no uncaught console errors on home, games, a game page, projects, a project page, check, bans, changelog, method.
- [ ] All internal links resolve in the built `dist/` output.
- [ ] `sitemap.xml` contains every generated page.
- [ ] `feed.xml` is valid XML and contains the newest changes.
- [ ] `api/status.json` is valid JSON and matches the home answer.
- [ ] `badge.svg` renders in a README-style `<img>` without external assets.

---

## 4. Visual gate

- [ ] Side-by-side screenshots at 390 × 844, 768 × 1024, and 1440 × 900 are captured for home, a game page, projects, and check.
- [ ] Intentional differences are listed in this file or in the provenance log.
- [ ] At 390 there is no horizontal scroll (`document.documentElement.scrollWidth === window.innerWidth` or within 1 px).
- [ ] The answer word is the largest text on the home page.
- [ ] At least one accent color carries the primary action and the meter.
- [ ] State is conveyed by word + color, not color alone.
- [ ] Focus ring is visible on every interactive element.
- [ ] Tap targets are at least 44 × 44 px on mobile.
- [ ] The hero art is new: no reference photograph, no copied SVG path.
- [ ] No reference brand names or clone class names appear in the built HTML, CSS or JS.
- [ ] Search the new repo for `PortWatch`, `portwatch`, `GTA`, `Rockstar`, `Take-Two`, `Miami`, `efforts`, `teamBars`, `mega-`, `e-rank`, `hero-miami`.

---

## 5. Diagnostic / performance gate

- [ ] Lighthouse mobile performance ≥ 90 on home.
- [ ] Lighthouse mobile performance ≥ 90 on one game page.
- [ ] LCP < 2.5 s on a simulated 4G connection.
- [ ] CLS < 0.1.
- [ ] Home JS payload < 60 KB uncompressed / < 25 KB gzip.
- [ ] CSS payload < 60 KB uncompressed / < 15 KB gzip.
- [ ] Fonts are self-hosted and preloaded only for the display face used above the fold.
- [ ] All images have width/height or an aspect ratio; below-fold images are lazy.
- [ ] `prefers-reduced-motion: reduce` disables entrance transforms, meter animation and the scan line.
- [ ] No layout shift from the theme switch after first paint.

If Lighthouse cannot run headlessly, record the blocker and provide the local audit numbers (HTML/CSS/JS sizes, request count, font bytes).

---

## 6. Accessibility gate

- [ ] One `h1` per page.
- [ ] Heading order is logical.
- [ ] Every image has `alt`; decorative art is `aria-hidden`.
- [ ] Every input has a label.
- [ ] Every button has an accessible name.
- [ ] The skip link is the first tab stop and works.
- [ ] The dynamic result region is `aria-live="polite"`.
- [ ] The selected firmware uses `aria-pressed="true"`.
- [ ] `details/summary` is used for disclosures; it works without JavaScript.
- [ ] Color contrast for body text is at least 4.5:1; large display text at least 3:1.
- [ ] The page is usable at 200% zoom.
- [ ] Keyboard focus is never trapped except in a deliberate dialog; the shell has no such dialog.

---

## 7. Data gate

- [ ] `npm run validate` passes.
- [ ] `npm run build` passes with no warnings other than seed notices.
- [ ] All JSON files parse.
- [ ] No duplicate slugs.
- [ ] Every `builds.results` key exists in `games.json`.
- [ ] Every evidence URL starts with `https://`.
- [ ] The seed flag is visible in the UI.
- [ ] At least 10 games, 5 projects, 3 firmware rows, 18 changes, 5 builds, 4 ban events.
- [ ] Unknown stays unknown; no lane is invented to fill a layout.
- [ ] `api/status.json` matches `answer.json` after build.

---

## 8. Sign-off

| Role | Name / session | Date | Result | Notes |
|---|---|---|---|---|
| Spec writer | clean-room spec session | 2026-12-14 | pass | Four specs, measured at 390/768/1440 |
| Builder | clean-room builder session | 2026-12-14 | pass | 29 pages; 24/24 behavior checks; validate/build pass |
| Verifier | verification session | 2026-12-14 | pass | Independent re-run; see `CLEANROOM-VERIFICATION.md` |

A pass requires every gate above, or an explicit, dated exception in the notes. Exceptions are allowed for the 10-day shell only when they do not affect the answer path, mobile layout, or “no files hosted” claim.

Verification exceptions are recorded in `CLEANROOM-VERIFICATION.md` §10. They do not block the front-end shell: 14 seed game pages (not the full 40–50), seed data, placeholder origin, page-scoped CSS delivery, horizontally scrollable mobile nav rail, and the flaky one-shot Lighthouse launcher.
