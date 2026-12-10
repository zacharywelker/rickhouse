# Handoff: issue #393 (Configuration in the data-sheet style), to Codex, 2026-12-10

Written by Claude Code because the owner is out of Claude usage. It must stand on its own: the notes Claude kept live in a local memory folder Codex cannot see. Repo: `zacharywelker/rickhouse` (Next.js 16 App Router, Drizzle on Postgres, vitest, Playwright, TypeScript, MapLibre).

## Where things stand

| Slice | State |
|---|---|
| 1 entity pages, 2 edit mode in three popups, 3 five new popups + `EntityDialog`, 4a-1 pins and maps | **Merged to `main`** (PRs #484, #487, #497, #500). Nothing to do. |
| **4a-2** region shading + place-precision filter | **Design approved by the owner (2026-12-10). Plan written, not yet reviewed by the owner. No code yet.** Branch `claude/configuration-region-shading`, based on `main`, holds only the two docs below. |
| **4b** paste-a-maps-link import | **Not started.** No design doc. Needs one (see the last section). |

Issue #393 stays open until 4a-2 and 4b are done.

**Start here for 4a-2:** read, in this order, `docs/superpowers/specs/2026-12-09-region-shading-design.md` (what and why, including the owner's rule that a state with no country is recognised to its country: "Kentucky is always US") then `docs/superpowers/plans/2026-12-09-region-shading.md` (six tasks, each with its files, exact signatures, tests to write first, and mutation checks). Parent design: `docs/superpowers/specs/2026-12-04-configuration-data-sheet-design.md`. What 4a-1 built, and why: `docs/superpowers/specs/2026-12-08-maps-and-pins-design.md`.

## Working agreements the owner has asked for

- **Explain in short, everyday words**: the problem, one example, one decision to make; numbers after. Do not dump options.
- **Ask before outward actions.** Do not push, open a PR or merge without being asked ("push the PR" has been the owner's explicit phrase each time). PR descriptions lead with privacy, then what changed, things worth a reviewer's eye, verification with real counts, known and deferred items, and "Part of #393" (never "closes").
- **Confirm with the owner before building anything that differs from the existing add forms.** Mockups, if any, are interactive and use the shipped look (ivory page, data-sheet style).
- **Test first and watch it fail**, then make it pass, then run a mutation check (break the code the way the bug would, see the test fail, restore from a saved copy, never `git checkout`, which reverts uncommitted work). A test only counts as protection after that. Do not say a test "would catch X" before you have made X happen.
- **Never print secrets.** Do not echo `.env` values or the database password; test with `[ -n "$VAR" ]`.
- **No new npm dependency without the owner's say-so.** (Claude's permission layer refused `npx -y mapshaper`; the 4a-2 plan uses a small script of our own instead.) Public domain data (Natural Earth) needs no credit.
- Migrations are hand-written SQL plus a journal entry plus a rollback in `drizzle/rollback/` (`drizzle-kit generate` does not work here). The next free number is whatever `drizzle/meta/_journal.json` says, plus one (it was 0064 after 4a-1).
- Typed routes need `as Route` casts. Dev server: use `localhost`, not `127.0.0.1` (the latter blocks hydration in `next dev`).

## What 4a-1 built (code map, for 4a-2 and 4b)

- `src/lib/map/place-change.ts`: `placeChange` decides per save whether a row's coordinates are cleared and whether a lookup is asked for (also knows a store was online before); `pinFor`; `adoptionMovesPlace` (housekeeping merges).
- `src/lib/map/pin.ts` (`pinRow`: one conditional UPDATE, refuses an online store), `pin-missing.ts` (the "Pin N places" batch), `pin-run.ts` (the bounded client loop), `src/lib/geocode.ts` (Nominatim, generic User-Agent, 1.1 s spacing through a promise chain, 5 s timeout, never throws), `src/lib/map/settings.ts` (`MAP_TILE_URL` empty = maps off; `GEOCODING=false` = no lookups; others in `.env.example`).
- `src/lib/map/points.ts` (`getPlacePoints`, `getPlacePoint`, `placeCounts`), `geojson.ts`; components in `src/components/map/` (`place-map.tsx` client-only MapLibre, `place-map-lazy.tsx`, `place-map-section.tsx` above the four admin lists, `entity-place-map.tsx`, `pin-missing-button.tsx`).
- `src/lib/admin/registry.ts`: the four saves (stores, cooperages, distilleries, companies) call `placeChange` and clear `latitude`/`longitude`; coordinates are server-managed and never in a form. `saveResourceAction` (`src/app/(app)/admin/actions.ts`) schedules the lookup with `after()` and imports `pinRow` lazily.
- One dialog for every add/edit entry point: `src/components/admin/entity-dialog.tsx`; the popups are in `src/components/admin/popups/`.
- The distillery `country` column became optional on `main` (migration 0063, PR #499); existing rows keep their old "USA" default value, which is why the 4a-2 design treats a distillery whose only place is "USA" as no place.

## Traps found the hard way

- **MapLibre 6 under Next/Turbopack** needs `setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString())` (it is in `place-map.tsx`) or you get "Worker failed to load" and no pins. It has only named exports.
- **The e2e stub server must answer CORS preflights** (`e2e/support/stub-geo.ts`): the specs add an `x-forwarded-for` header to every request, so the browser preflights the tile fetch.
- **`.dockerignore` excludes a directory named `data`**, which is why 4a-2's file goes in `geodata/`. The Next standalone image does not carry other source files: the Dockerfile needs a `COPY` for it (plan Task 6).
- **Natural Earth's dbf text is NUL-padded**; strip `\0` before comparing.
- Housekeeping integration suites need the database named exactly `rickhouse_housekeeping_test` and `vitest run --no-file-parallelism` (they share one database).
- A save action that calls `revalidatePath` re-renders the current route in the same response; redirect on the server after revalidating, never inside try/catch.
- The popups tidy a new name (`titleCase`); an edit must keep a stored name unless it is changed (`tidyName`). E2E names should be letters-only and capitalised.
- Opening a popup inside a popup shares element ids unless each uses `React.useId()` (the new popups do).

## Baseline: failures that are NOT yours

On a clean `main`: `src/lib/housekeeping/__tests__/missing-reference.integration.test.ts` (since #499 removed the distillery country default), `absinthe-flavor.integration.test.ts` and `release-remove.integration.test.ts`. A few Playwright tests that click through the bottles list are intermittent on a dev server (`entities.spec.ts` "brand, store, finish and mashbill all have pages of their own", "the collection exports as CSV", "a Numbers finding opens the bottles behind it"; `expressions.spec.ts` "records a tasting note"): they pass alone. CI does not run the database-backed suites or Playwright, so run them locally and put the counts in the PR.

## How to verify (and which parts need a database or browser)

If your sandbox has no Postgres, localhost or browser, do the pure parts and leave the rest to the owner with the commands below.

- **Pure (no database, no browser):** `npx vitest run src scripts` (the 4a-2 matcher, precision rule, label point, build script and data-file tests are all of this kind), `npx tsc --noEmit` (needs ~2 GB: `NODE_OPTIONS=--max-old-space-size=2500`), `npx eslint <changed files>`.
- **Database-backed:** needs a throwaway Postgres database whose name contains `test` (the e2e helpers refuse anything else and `resetDatabase()` would otherwise wipe the real one): create it, then `DATABASE_URL=<that> npm run db:migrate`. Integration tests run with `TOURNAMENT_TEST_DATABASE_URL=<same url> DATABASE_URL=<same url> npx vitest run --no-file-parallelism <path>`.
- **Browser (Playwright):** with the scratch database: `DATABASE_URL=<scratch> SESSION_SECRET=<32+ random chars> APP_URL=http://localhost:1966 COOKIE_SECURE=false UPLOAD_DIR=<writable dir> COLA_LOOKUP=false GEOCODER_URL=http://127.0.0.1:1971 MAP_TILE_URL='http://127.0.0.1:1971/tiles/{z}/{x}/{y}.png' GEOCODER_USER_AGENT=e2e npx next dev -p 1966`, then in another shell the same `DATABASE_URL` with `E2E_BASE_URL=http://localhost:1966 npx playwright test e2e/<spec> --trace off`. The spec files that use the stub start it themselves (`startStubGeo(1971)` in `e2e/support/stub-geo.ts`). Sign in is `admin` / `smoke-test-password` after `npm run db:reset`. Run one spec file at a time; the first run after the server starts can fail on a cold route compile: run it again.
- Remember the **mutation check** for every guard (see the agreements above).

## 4a-2: notes beyond the plan

- Task 1 needs the Natural Earth file: `curl -L -o ne.zip https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_1_states_provinces.zip` into a new empty directory outside the repo, `unzip`, then `npm run regions:build -- <unzipped dir>`. If your sandbox has no network, ask the owner to run those two commands and commit `geodata/regions/admin1.json.gz`.
- Measured on 2026-12-09 with a standard-library script (not committed): 4,596 records, 1.3 M points; Douglas-Peucker at 0.03 degrees with two-decimal coordinates gives 175 k points, **0.85 MB gzipped** (0.55 MB at 0.06). Great Britain has 232 council rows tagged by `geonunit` (England 152, Scotland 32, Wales 22, Northern Ireland 26); there is no Scotland row itself. `iso_3166_2` is filled for all rows; `name_en` for 4,589; `name_alt` for 1,980 (pipe-separated). Licence: public domain (naturalearthdata.com/about/terms-of-use).
- The plan was reviewed by a fresh reader for gaps; the answers are at the end of the design doc.

## 4b: what exists and what is missing

The behaviour is specified in the parent design's "Link import" section, with these owner decisions: a "Paste a maps link" field is the **first** field in the store, cooperage, distillery and company popups; the pasted link is **not stored** (only name, place and coordinates); import **fills only empty fields**; a link's pin wins over the automatic lookup; Google (full and `maps.app.goo.gl`), Apple (address-bar form and share form) and Bing links are supported, with a clear message when one cannot be read ("Couldn't read this Apple link. Paste the one from your address bar instead."). Security: fetch only allowlisted hosts (the Google, Apple and Bing maps domains and their short-link hosts), follow a few redirects and check **every hop** against the allowlist, and reuse or extend the guarded fetch in `src/lib/remote-image.ts` (not read yet: verify it). With no address in the link, reverse-geocode with Nominatim using the same generic User-Agent and spacing as `src/lib/geocode.ts`.

Missing before building: (1) a **design doc** and plan in the same style as the others (a short written design the owner approves first); (2) the **five real test links** (Google short and full, Bing, Apple full and share, all for Kings County Distillery) that the owner pasted earlier in the Claude session are **not saved in the repo**: ask the owner to paste them again and store them as test fixtures; (3) a decision on how each popup shows what the import filled (so the owner can see and correct it before saving). Parser unit tests against real links first; do not guess at Apple's share-page markup, read it from a real fetch.

## A prompt to paste into Codex

> Read `docs/superpowers/handoff/2026-12-10-393-codex-handoff.md` and follow it. Your job is slice 4a-2 of issue #393 on the branch `claude/configuration-region-shading`: execute `docs/superpowers/plans/2026-12-09-region-shading.md` task by task, test first, one commit per task, and stop to tell me at the end of each task what you ran and what you could not run. Do not push or open a PR until I say so. Slice 4b has no design yet: after 4a-2, write its design for my approval before any code.
