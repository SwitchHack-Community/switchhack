# Clean-Room Provenance Log

This log is evidence that the clean-room process was real. A session that saw the reference is recorded as such. A builder session that did not open the reference is recorded separately.

| Date | Who | Saw reference? | Produced | Notes |
|---|---|---|---|---|
| 2026-12-14 | Spec Writer (`CLEANROOM-LIGHT-PLAN.md` authoring session) | Yes | Four specs, measured tokens, page inventory, behavior notes | Reference measured at 390×844, 768×1024 and 1440×900. No implementation code copied. Screenshots kept outside the new repo. |
| 2026-12-14 | Builder (`ses_d8b0b9534ffeosop0c2rr3AY7I`) | No | 29-page static site in `switch2-clean/`, 14 game pages, 8 project pages, build/validate/serve scripts, self-hosted fonts, audit scripts | Built from the four specs and seed data only. Reported not opening `portwatch-clone/`. `npm run validate` and `npm run build` passed. |
| 2026-12-14 | Verifier (verification session) | Yes | `CLEANROOM-VERIFICATION.md`, parity screenshots, independent acceptance run | Compared only after the build. Re-ran validate/build, 24/24 behavior checks, 19 layout renders, 860 internal links, Lighthouse, forbidden-name scan. No code copied back into the build. |

## Scope of the wall

- Reference repository: `portwatch-clone/`.
- New repository: `switch2-clean/`.
- The builder received: `CLEANROOM-FUNCTIONAL-SPEC.md`, `CLEANROOM-VISUAL-SPEC.md`, `CLEANROOM-DATA-CONTRACT.md`, `CLEANROOM-ACCEPTANCE.md`, the seed data contract, and the new brand direction (`S2 Signal`).
- The builder did not receive: reference HTML, CSS, JS, images, class names, SVG paths, or prose.
- The reference repository was not edited during the clean-room build.

## Intentional differences from the reference

- New brand, mark and domain placeholder (`S2 Signal`).
- Dark theme by default; light theme optional.
- One acid-lime accent instead of a multi-stop gradient.
- Generated signal-console art instead of a city photograph.
- No countdown, sponsor card, race vocabulary, mods catalogue, news desk, language switcher or live-viewer pill.
- Different information architecture: answer stack → games → scene board → check → bans → log → method.
- Different component names, class names, file names and schema field names.
- Shorter home page: one answer, one checker, five project tiles, two ban rows, six changes.
- Seed data is labeled; unknown lanes remain unknown.

## Exceptions / open items

- 40–50 game pages and 100+ physical rows are the full build-plan target; the clean-room shell ships 12 game pages and a representative physical lane per game.
- Lighthouse may need a headless Chrome pass; if unavailable, local payload sizes are recorded instead.
- The domain `s2signal.example` is a placeholder until a real brand/domain is chosen.
- Font files are self-hosted; the exact license record is in `assets/fonts/README.md`.
