# Journal page (web) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the "Coming soon" page at `/journal` with Tonight's pour (a writing area that also edits) above a paged, searchable List + detail history with compare.

**Architecture:** Pure logic (rating color, fill words, variant labels, URL state, headline) lives in `src/lib/journal/` and is unit tested. `src/lib/tastings.ts` stays the single write and read path (extended, not duplicated); the page is a server component that reads URL state and hands rows to client components in `src/components/journal/`. The writing area is one component for new and edited tastings.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind v4, Drizzle + Postgres, Radix popover/dialog, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-journal-page-design.md` (approved 2026-12-05; §9's later rounds win over §3 to §8). **Visual and behavioral source of truth:** `docs/superpowers/specs/assets/journal-interactive-final.html`, a single-file interactive mockup. Open it in a browser; where this plan and the mockup differ on look or interaction, the mockup wins, and on data rules the spec wins.

## Global Constraints

- Rating palette D "Ember to leaf", stops `0 #6E1218, 2 #B5302A, 4 #E0662A, 6 #EDB233, 8 #B4D44A, 10 #7FE38D`, interpolated linearly in RGB. Rating color appears **only** on the meter segments and the small bar, **never on text**; the number is always printed. No separate color-blind setting.
- Rating meter: **100px** wide, 20 half-step segments, flat-bar style (ink outline, paper track, solid fill in the rating's color), `role="slider"`, arrow keys, Home, End, Delete clears; the number is clickable and becomes a text box (rounds to the nearest .5, clamps to 0..10, empty clears). No visible rating messages; they go to a visually hidden live region.
- Fill is shown in **words and the small dial only, never percentages**: Sealed; 0 Empty; under 18 Almost gone; under 38 ¼ full; under 63 ½ full; under 88 ¾ full; else Full. Reuse `FillGauge` (`src/components/bottles/fill-gauge.tsx`).
- Edit tasting loads the tasting into Tonight's pour. **Delete tasting, Cancel and Save changes sit together at the right of the panel heading.** The fill dial and "Opened" tape stay visible while editing. The label chip is locked; the bottle menu works.
- One write path: tasting writes go through `createTasting` / `updateTasting` / `deleteTasting` in `src/lib/tastings.ts`; bottle fill and opened-date writes go through `updateBottle` in `src/lib/bottles/state.ts`. No SQL in components or actions.
- Compare is read-only side-by-side notes, up to 4 tastings, across labels, no baseline, no "Highest" badge. It must never rank or score (Flights does that).
- No suggested or open-bottles list in the writing area. No Rows view. No first-pour tag or "Next pour" rows.
- The flavor wheel dialog ports `FlavorWheelScreen` / `FlavorChip` in `ios/Rickhouse/FlavorPicker.swift` exactly (spec §5): fixed size about 980x520, never scrolls.
- Tests that touch a database run only against a throwaway database (`TOURNAMENT_TEST_DATABASE_URL`); assert the database name before any reset. CI does not run DB-backed suites, so every PR shows the counts from a scratch-DB run.
- Every new file is TypeScript, no `any`. Run `npm run typecheck && npm run lint` before each commit.

## Review Focus

Spec is silent on these; each has a test in the named task.
1. A search term of `%`, `_`, `\`, a quote, or 150 characters must match literally and never error (Task 1).
2. `?page=99` (or the last row of the last page just deleted) must clamp to the last page, not show an empty history (Task 4).
3. A tasting whose bottle was deleted (`bottle_id` null, `source` still "owned") must read as "Elsewhere": no fill dial, no provenance, no crash (Tasks 3 and 9).
4. An unrated tasting: empty meter, no color, left out of the trend, sorted last under "Highest rated", "Not rated" in Compare (Tasks 3, 9, 11).
5. Save writes a tasting and then a bottle; if the bottle write fails (bottle sold in another tab) the tasting is kept, the error names the bottle part, and the form keeps the draft (Task 7).

## File Structure

- `src/lib/tastings.ts` (modify): richer rows, search/sort/filters, `queryLabelTastings`, `queryTastingsByIds`, `queryWeekSummary`, bottle change on update.
- `src/lib/expressions/schema.ts` (modify): `tastingPatchSchema`.
- `src/lib/journal/{rating,fill,variant,url,headline}.ts` (create): pure rules, each with a test beside it in `__tests__/`.
- `src/lib/nav-search/journal-pick.ts` (create): label and bottle matches carrying ids, for the combobox.
- `src/app/(app)/journal/{page.tsx,actions.ts}` (modify/create): server page and server actions.
- `src/components/journal/*` (create): `composer.tsx`, `rating-meter.tsx`, `rating-bar.tsx`, `label-search.tsx`, `bottle-menu.tsx`, `elsewhere.tsx`, `notes-row.tsx`, `flavor-chip.tsx`, `flavor-wheel-dialog.tsx`, `history.tsx`, `detail-pane.tsx`, `trend.tsx`, `compare.tsx`, `pager.tsx`.
- `DESIGN.md`, `CREDITS.md` (modify): the rating-color exception and the cleared wheel permission.
- `e2e/journal*.spec.ts` (create).

Suggested PR stack, each green on its own: **A** Tasks 0-3 (server and rules), **B** Tasks 4-5 (page, list, pager, meter), **C** Tasks 6-8 (writing area, flavors), **D** Tasks 9-12 (pane, search and filters, compare, edit), **E** Task 13.

---

### Task 0: Land the approved spec and mockup

**Files:**
- Add: `docs/superpowers/specs/2026-12-04-journal-page-design.md`, `docs/superpowers/specs/assets/journal-interactive-final.html`, `docs/superpowers/plans/2026-12-05-journal-page.md`
- Delete: `docs/superpowers/specs/assets/journal-mock*.png`, `journal-mock.html` (stale early stills; the spec's §3 pointers to them are replaced by the interactive file)

- [ ] **Step 1:** Edit the spec's §3 and §3.0 text that points at `journal-mock-*.png` so it points at `assets/journal-interactive-final.html` instead.
- [ ] **Step 2:** Commit: `git add docs/superpowers && git commit -m "docs: Journal page spec, final interactive mockup and plan"`.

---

### Task 1: Search, sort, filters and richer rows in `queryTastings`

**Files:**
- Modify: `src/lib/tastings.ts` (`queryTastings`, lines 15-57), `src/app/api/v1/tastings/route.ts` (GET)
- Create: `src/lib/journal/like.ts`, `src/lib/journal/__tests__/like.test.ts`, `src/lib/__tests__/tastings-query.integration.test.ts`

**Interfaces:**
- Produces (`src/lib/journal/like.ts`): `likePattern(term: string): string` returns `%term%` with `\`, `%`, `_` escaped and the term cut to 100 characters.
- Produces (`src/lib/tastings.ts`):
  - `type TastingSort = "new" | "high" | "low"`
  - `type TastingQuery = { page: number; size: number; q?: string; sort?: TastingSort; category?: string; minRating?: number; flavor?: string }`
  - `type TastingRow` = today's row plus `labelId: number` (the old `expressionId`, kept too), `categoryName: string` (`category` stays), `provenance: Provenance | null`, `bottleIsOpen: boolean | null`, `fillPct: number | null`, `dateOpened: string | null` (the last three null when `bottleId` is null).
  - `queryTastings(ownerId: number, query: TastingQuery): Promise<{ total: number; pageCount: number; page: number; rows: TastingRow[] }>`. `page` is clamped to `1..pageCount` and returned.

- [ ] **Step 1: Write the failing unit test** `like.test.ts`: `likePattern("50%_a\\b")` equals `"%50\\%\\_a\\\\b%"`; a 150-character term yields 100 characters between the `%`s; `likePattern("  ")` equals `"%%"`.
- [ ] **Step 2: Run** `npx vitest run src/lib/journal/__tests__/like.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `likePattern`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Write the failing integration test** (opt-in, copy the harness of `src/lib/__tests__/release-remove.integration.test.ts`): seed an owner with three tastings across two labels and categories, one with a private-selection bottle, one with `bottle_id` null. Assert: `q: "50%"` returns 0 rows and does not throw; `q` matches brand, label name, each of the four texts, `tasted_at`, and a flavor word (`caramel` against key `bourbon/sweet/confectionary/caramel`); `sort: "high"` puts the unrated row last; `category`, `minRating` (inclusive) and `flavor` (matches the word, not the whole key) filter both `total` and `rows`; `page: 99` returns the last page and `page` equals `pageCount`; a row with a bottle carries `provenance` and `fillPct`; the bottle-less row has `provenance: null` and `fillPct: null`.
- [ ] **Step 6: Run** it with `TOURNAMENT_TEST_DATABASE_URL` set to the scratch DB → FAIL.
- [ ] **Step 7: Implement** the new signature: one shared `where` for count and page (`mine` and `and(...)` of `ilike` over brand, name, the four texts, `tasted_at`, and `exists (select 1 from unnest(tags) t where regexp_replace(t, '^.*/', '') ilike $pattern)`); `flavor` uses `exists (... regexp_replace(t, '^.*/', '') = $flavor)`; sort `new` = `tastedOn desc, id desc`, `high`/`low` = rating (nulls last both ways) then `tastedOn desc, id desc`. Join the bottle's provenance columns and the release name for `provenanceOf` (`src/lib/provenance.ts`). Update the GET route to read `q`, `sort`, `category`, `minRating`, `flavor` (invalid `sort` falls back to `new`); the response only gains fields, so the phone keeps working.
- [ ] **Step 8: Run** unit and integration tests → PASS; `npm run typecheck`.
- [ ] **Step 9: Commit:** `feat(tastings): search, sort and filters on the history query`.

---

### Task 2: Label history, compare rows and the week headline

**Files:**
- Modify: `src/lib/tastings.ts`
- Create: `src/lib/journal/headline.ts`, `src/lib/journal/__tests__/headline.test.ts`
- Test: extend `src/lib/__tests__/tastings-query.integration.test.ts`

**Interfaces:**
- Consumes: `TastingRow` (Task 1).
- Produces: `queryLabelTastings(ownerId: number, labelId: number): Promise<TastingRow[]>` (every tasting of the label, newest first, cap 500); `queryTastingsByIds(ownerId: number, ids: number[]): Promise<TastingRow[]>` (ids de-duplicated, first 4 kept, others' ids silently dropped); `queryWeekSummary(ownerId: number, sinceIso: string): Promise<{ count: number; leader: { category: string; average: number } | null }>`; `headlineText(total: number, week: { count: number; leader: { category: string; average: number } | null }): string`.

- [ ] **Step 1: Write the failing unit test** for `headlineText`: week count 2 with leader Bourbon 8.5 → `"Two pours this week. Bourbon leads, 8.5 on average."`; count 1 no leader → `"One pour this week."`; count 0 → `"Nothing poured this week yet."`; `total` 1 → `"One pour so far. Pour the same bottle again to start a trend."`; `total` 3 → `"3 pours so far. Pour the same bottle again to start a trend."`; `total` 0 → `""`; the leader average prints one decimal; counts above 6 print as digits.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `headlineText`. **Step 4: Run** → PASS.
- [ ] **Step 5: Write the failing integration tests:** `queryLabelTastings` returns only that label's rows for that owner (another owner's same-id label returns `[]`); `queryTastingsByIds` drops ids that belong to another owner and keeps at most four; `queryWeekSummary` picks the category with the highest average among rated pours since the date (ties: more pours), `leader: null` when nothing is rated.
- [ ] **Step 6: Implement** the three queries on a shared private `tastingSelect()` extracted from `queryTastings`. **Step 7: Run** → PASS. **Step 8: Commit:** `feat(tastings): label history, compare and week summary queries`.

---

### Task 3: Pure rules: rating color, fill words, variants

**Files:**
- Create: `src/lib/journal/rating.ts`, `fill.ts`, `variant.ts` and `__tests__/rating.test.ts`, `fill.test.ts`, `variant.test.ts`

**Interfaces:**
- Produces: `ratingColor(value: number): string` (an `rgb(r,g,b)` string from the palette; clamps to 0..10); `snapRating(raw: number): number | null` (rounds to .5, clamps 0..10, `NaN` gives null); `fillWords(pct: number, sealed: boolean): string` (Global Constraints table); `variantLabel(row: Pick<TastingRow, "bottleId" | "provenance">): string` (see below).

- [ ] **Step 1: Write failing tests:**
  - rating: `ratingColor(0)` is `rgb(110,18,24)`, `ratingColor(10)` is `rgb(127,227,141)`, `ratingColor(5)` is the midpoint of the 4 and 6 stops, `ratingColor(-3)` equals `ratingColor(0)`; `snapRating(4.74)` is 4.5, `snapRating(4.75)` is 5, `snapRating(11)` is 10, `snapRating(Number.NaN)` is null.
  - fill: `fillWords(100, true)` is "Sealed"; 0 "Empty"; 17 "Almost gone"; 18 "¼ full"; 37 "¼ full"; 38 "½ full"; 62 "½ full"; 63 "¾ full"; 87 "¾ full"; 88 "Full".
  - variant: no bottle → "Elsewhere" (Review Focus 3: also when the source says owned); `provenance: null` with a bottle → "Standard"; "Picked by Binny's", barrel "12" and single barrel → "Binny's pick · Barrel 12"; private selection alone → "Private selection"; single barrel alone → "Single barrel"; barrel number alone → "Barrel 12"; vintage name "2024-01" alone → "2024-01"; at most two parts.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the three modules. `variantLabel` keeps `Picked by X` as `X pick`, keeps a barrel number and a vintage/year, keeps "Single barrel" only without a barrel number, "Private selection" only without a picker, first two parts joined with " · ", falling back to the first provenance tag (`provenanceTags`).
- [ ] **Step 4: Run** → PASS. **Step 5: Commit:** `feat(journal): rating color, fill words and variant label rules`.

---

### Task 4: Journal page, URL state, list and pager

**Files:**
- Modify: `src/app/(app)/journal/page.tsx`
- Create: `src/lib/journal/url.ts`, `__tests__/url.test.ts`, `src/components/journal/history.tsx`, `src/components/journal/pager.tsx`
- Test: `e2e/journal-history.spec.ts`

**Interfaces:**
- Consumes: `queryTastings`, `queryWeekSummary`, `headlineText`, `variantLabel`.
- Produces (`url.ts`): `type JournalUrl = { page: number; size: 10 | 30 | 50; q: string; sort: TastingSort; category: string; minRating: number; flavor: string; sel: number | null; cmp: number[] }`; `parseJournalUrl(params: URLSearchParams): JournalUrl` (invalid values fall back to defaults: page 1, size 30, sort `new`, `cmp` at most four distinct positive ints); `journalHref(url: Partial<JournalUrl>): string` (omits defaults, so the bare page is `/journal`; changing `q`, `sort`, `category`, `minRating` or `flavor` resets `page` to 1 in the caller).

- [ ] **Step 1: Write the failing unit test** for `url.ts`: round trip; `?size=77` gives 30; `?page=0` gives 1; `?cmp=3,3,x,5,6,7,8` gives `[3,5,6,7]`; defaults are omitted from `journalHref`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `url.ts`. **Step 4: Run** → PASS.
- [ ] **Step 5: Write the failing e2e** (seed with `resetDatabase`; sign in via `e2e/support/auth.ts`): `/journal` shows the headline, an h1 "Journal", a "History" heading and the tastings newest first grouped under month headings, each row with framed thumbnail, label, variant, date, rating bar; per-page select (10, 30, 50) and numbered pages change the URL and survive reload; `/journal?page=99` shows the last page (Review Focus 2); with zero tastings one line points at the writing area.
- [ ] **Step 6: Implement** the server page (read `searchParams`, call the queries, clamp page, render `<History />` with the list; the pane arrives in Task 9, so select the first row and show a placeholder pane). `pager.tsx` is a small numbered pager over `journalHref`; `GridPagination` is tied to bottle filters and `PerPageSelect` uses its own param names, so build `pager.tsx` and reuse only the per-page `<select>` styling. Row layout and month headings follow the mockup's "List + detail" list.
- [ ] **Step 7: Run** `npx playwright test e2e/journal-history.spec.ts` against the scratch DB → PASS. **Step 8: Commit:** `feat(journal): history list, paging and URL state`.

---

### Task 5: Rating meter and rating bar

**Files:**
- Create: `src/components/journal/rating-meter.tsx`, `rating-bar.tsx`
- Modify: `src/app/globals.css` (rating tokens `--rating-0` to `--rating-10`; the paper tint `--panel-raised` as in the mockup's `.panel.raised`)

**Interfaces:**
- Produces: `<RatingMeter value={number | null} onChange={(v: number | null) => void} idPrefix={string} />` (the 100px interactive one) and `<RatingBar value={number | null} size="row" | "pane" />` (read-only number plus flat bar; `null` renders nothing in a row and "Not rated" in the pane).

- [ ] **Step 1: Write the failing unit tests** (add to `src/lib/journal/__tests__/rating.test.ts`; the interactive checks run in the Task 6 e2e, once the composer exists): `meterKey(value: number | null, key: string): number | null | undefined` returns the new value for a key press (ArrowRight and ArrowUp +0.5 from null starting at 0, ArrowLeft and ArrowDown -0.5, Home 0, End 10, Delete null, clamped to 0..10) and `undefined` for any other key; `meterPoint(fraction: number): number` maps a pointer position 0..1 to a snapped rating (0.75 gives 7.5); `renderToStaticMarkup(<RatingMeter value={7.5} .../>)` contains `role="slider"`, `aria-valuenow="7.5"`, `aria-valuetext="7.5 out of 10"` and 15 filled segments; `<RatingBar value={null} size="row" />` renders nothing and `size="pane"` renders "Not rated".
- [ ] **Step 2: Implement** both components with `snapRating` and `ratingColor`; segments fill in the rating color, handle visible, motion per the mockup (quick staggered wave, slight spring) and off under `prefers-reduced-motion`.
- [ ] **Step 3:** Export `meterKey` and `meterPoint` from `rating.ts` (Task 3's file); run the unit tests → PASS. **Step 4: Commit:** `feat(journal): rating meter and bar`.

---

### Task 6: Writing area: label search, bottle menu, Elsewhere, date, notes

**Files:**
- Create: `src/lib/nav-search/journal-pick.ts`, `__tests__/journal-pick.test.ts`, `src/components/journal/{composer,label-search,bottle-menu,elsewhere,notes-row}.tsx`, `src/app/(app)/journal/actions.ts` (the pick action only for now)
- Test: `e2e/journal-composer.spec.ts`

**Interfaces:**
- Produces (`journal-pick.ts`): `type PickBottle = { id: number; variant: string; fillPct: number; isOpen: boolean; dateOpened: string | null }`; `type PickLabel = { id: number; brand: string; name: string; categoryName: string; categoryGroup: string; bottles: PickBottle[] }`; `journalPick(data: NavSearchData, query: string, variants: Map<number, string>): PickLabel[]` (same matching as `navSearch`, labels only, up to 8, each with all its owned bottles; empty query gives `[]`).
- Produces (`actions.ts`): `journalPickAction(query: string): Promise<PickLabel[]>` (cuts the query to 100 characters, builds `variants` with `variantLabel` from each bottle's provenance).
- Produces: `<Composer label={...} initial={...} onSaved={...} />` holding the sheet state of the mockup's `C` object: `{ labelId; bottleId | null (elsewhere); source; place; date; rating; tags; nose; palate; finish; overall; fillPct; sealed; openedOn }`.

- [ ] **Step 1: Write the failing unit test** for `journalPick`: a label with two owned bottles returns both; a label with none returns `bottles: []`; matching is case-insensitive over brand and name; no result carries a bottle of another label.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `journalPick` and the action. **Step 4: Run** → PASS.
- [ ] **Step 5: Write the failing e2e:** searching `weller` in the panel's combobox lists labels, with "Not here? Add '…' as a new label" as the last row (links to `newLabelHref`); there is **no** list of suggestions before typing; choosing a label with one bottle preselects it; with several, the bottle menu chip lists them by variant and "Elsewhere" ("Bar, sample, bottle share or store pour" beneath); choosing Elsewhere shows `[Elsewhere ▾][Bar ▾][Where?]`; the source menu offers Bar, Bottle share, Sample, Store pour, Other; the label chip (category swatch, category, name, ▾) changes the label; Save is disabled until a bottle or Elsewhere is chosen; the rating meter takes a click at the 75% point (7.5), ArrowRight (+.5), Home, End and Delete, and its number becomes a text box (`4.74` + Enter gives 4.5, `15` gives 10 with the hidden live region saying "10 is the top", empty clears, Escape cancels); the date chip is the sheet's `DateChip` (type `12-03-2026` or open the calendar); Nose, Palate, Finish and Overall are dashed "+" chips that open as rows and fold back when emptied, in that order; the panel heading is "Tonight's pour" and Save pour sits at its right.
- [ ] **Step 6: Implement** the components from the mockup, reusing `DateChip`, `Calendar` and `chip-styles.ts` from `src/components/sheet/`. Typing is debounced 150ms; the action's result ignores stale responses.
- [ ] **Step 7: Run** → PASS. **Step 8: Commit:** `feat(journal): writing area with label search, bottle menu and notes`.

---

### Task 7: Saving a pour, fill dial and opened tape

**Files:**
- Modify: `src/app/(app)/journal/actions.ts`, `src/components/journal/composer.tsx`
- Create: `src/components/journal/fill-dial.tsx`, `opened-tape.tsx`
- Modify: `src/lib/expressions/schema.ts` (add `tastingPatchSchema`, used in Task 12)
- Test: `e2e/journal-save.spec.ts`

**Interfaces:**
- Produces: `savePourAction(input: JournalSave): Promise<{ ok: true; id: number; note: string } | { ok: false; error: string; part: "tasting" | "bottle"; tastingSaved: boolean }>` where `JournalSave = { editId: number | null; labelId: number; bottleId: number | null; source: TastingSource; tastedAt: string; tastedOn: string; rating: number | null; tags: string[]; nose: string; palate: string; finish: string; overall: string; bottle: { fillPct: number; dateOpened: string | null; markSealed: boolean } | null }`. `bottle` is null when the fill dial and tape were not touched.
- Consumes: `createTasting`, `updateTasting` (Task 12 extends it), `updateBottle` (`BottlePatch`: `fillPct`, `dateOpened`, `ifOpenedCleared: "seal"`).

- [ ] **Step 1: Write the failing e2e:** saving a pour for an owned bottle adds a tasting at the top of the history with the headline updated, resets the panel to an empty "Tonight's pour", and the new row is selected; dragging the dial (or its arrow keys, step 5, Shift 25) to ½ full writes the bottle's fill on Save and shows "Full → ½ full" with a Reset link beforehand; moving the dial on a sealed bottle opens it and stamps the opened date; the "Opened" tape opens the calendar with "Date unknown" and "Mark sealed" (one click, Reset until Save); fill at Empty offers "Mark it finished". Review Focus 5: with the bottle deleted in another request before Save, the result says the pour was saved but the bottle was not, the draft stays, and the history shows the new tasting.
- [ ] **Step 2: Implement** `savePourAction` (tasting first, then the bottle patch only when `bottle` is set and the bottle id is given; revalidate `/journal`, `/bottles`, `/expressions/<id>`), the fill dial wrapper over `FillGauge` with words from `fillWords`, and the tape. Fill and tape render only for an owned bottle.
- [ ] **Step 3: Run** → PASS. **Step 4: Commit:** `feat(journal): save a pour, fill dial and opened tape`.

---

### Task 8: Flavors: find chip and wheel dialog

**Files:**
- Create: `src/components/journal/{flavor-chip,flavor-wheel-dialog}.tsx`, `src/lib/journal/flavors.ts`, `__tests__/flavors.test.ts`
- Modify: `src/components/journal/composer.tsx`
- Test: `e2e/journal-flavors.spec.ts`

**Interfaces:**
- Produces (`flavors.ts`): `flattenWheel(wheel: Wheel): { key: string; word: string; category: string }[]`; `findFlavors(all: ReturnType<typeof flattenWheel>, query: string, chosen: string[]): ...` (case-insensitive substring on the word, excludes chosen, first 8).
- Consumes: `WHEELS`, `wheelForApi` from `src/lib/tasting-wheels`; the wheel id from the label's category (`categoryWheels()`), passed from the server page.

- [ ] **Step 1: Write the failing unit test:** `flattenWheel(WHEELS.bourbon)` has a row with key `bourbon/sweet/confectionary/caramel`, word `caramel`, category `Sweet`; `findFlavors(all, "car", ["bourbon/sweet/confectionary/caramel"])` excludes the chosen one.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Write the failing e2e:** a label with no wheel (vodka) shows no Flavors row; otherwise the dashed "+ Flavors" chip becomes a type-ahead chip with a menu (matches with category small at right, last row "Browse the flavor wheel", the ring icon button beside the chip), Enter adds the first match and keeps the chip open, clicking a chosen capsule removes it; the wheel dialog opens with the ring (16 slices for bourbon), picks a category on click, toggles flavors, shows "N picked" in the hole and "Picked" list; Escape in the find chip closes only the chip, not the form; **for every category of every wheel the dialog's chip column has `scrollHeight <= clientHeight` and the dialog's size is identical across categories** (seed one label per wheel family; fail naming the wheel and category on overflow).
- [ ] **Step 6: Implement** the ring (16-slice geometry, 8-hue cycle, inner ratio 0.42, 0.6° gap, 97% scale, chosen slice 3px outline on top, text along the slice) exactly as spec §5 and the mockup's `wheelSvg`, with the footer copy "From the {credit}" without the doubled "The".
- [ ] **Step 7: Run** → PASS. **Step 8: Commit:** `feat(journal): flavor chip and wheel dialog`.

---

### Task 9: Detail pane, trend and "Pour another"

**Files:**
- Create: `src/components/journal/{detail-pane,trend}.tsx`
- Modify: `src/app/(app)/journal/page.tsx` (load `queryLabelTastings` for the selected row's label), `history.tsx`
- Test: `e2e/journal-pane.spec.ts`

**Interfaces:**
- Consumes: `queryLabelTastings`, `variantLabel`, `provenanceTags`, `<RatingBar>`.
- Produces: `<DetailPane selected={TastingRow} labelRows={TastingRow[]} />`.

- [ ] **Step 1: Write the failing e2e** (the mockup's pane, in order): raised box with serif heading (label name, category swatch, "N pours", "Label page ›"); the selected tasting (variant heading, provenance line, source and place when elsewhere, date, rating bar, filled notes with small-caps labels, flavor chips); "Ratings by version · average · best" with the trend line (clickable dots that select that tasting, travelling ring) and variant chips with counts and averages (clicking one filters the "Other pours" and trend); "Other pours" rows with date, variant, one-line note, bar; clicking one selects it, jumping to its page and highlighting it if it is off the current page. The three buttons: "Open bottle page" (or "Open label page" when no bottle), "Pour another" (loads the label and bottle into an empty composer and scrolls up), "Edit tasting". **Placement:** stacked under the photo when the right column is at least 110px taller than the photo, otherwise one row below the card above the ratings divider; assert with a long-notes tasting and a one-line one. A label with one tasting shows the "Your first pour" card instead of trend and other pours. A tasting with a deleted bottle (Review Focus 3) shows "Elsewhere" and "Open label page". An unrated tasting shows "Not rated" and is left out of the trend and averages (Review Focus 4).
- [ ] **Step 2: Implement** the pane; measure the column heights in an effect and set the button placement (no layout flash: render the row placement on the server and move to the stack after measuring). Trend dots use `ratingColor` as fill with an ink stroke and are labelled for screen readers. Selection lives in the URL (`sel`).
- [ ] **Step 3: Run** → PASS. **Step 4: Commit:** `feat(journal): detail pane with trend and variants`.

---

### Task 10: Search, sort, filters and flavor chips

**Files:**
- Modify: `src/components/journal/history.tsx`, `src/lib/journal/url.ts` usage
- Test: `e2e/journal-search.spec.ts`

- [ ] **Step 1: Write the failing e2e:** the search field under "History" filters as you type (debounced 250ms, URL `q`, resets to page 1); `%` and `_` and a quote do not error and match literally (Review Focus 1); "No tastings match" line when empty with a "Clear filters" link; Sort (Newest, Highest rated, Lowest rated), Category, Rating (Any, 7 and up, 8 and up, 9 and up) selects; clicking a flavor chip in the list or pane filters to that flavor and shows a removable chip; "Clear filters" resets all; all of it survives Back and reload.
- [ ] **Step 2: Implement** with `router.replace` for typing and `router.push` for explicit changes. **Step 3: Run** → PASS. **Step 4: Commit:** `feat(journal): history search, sort and filters`.

---

### Task 11: Compare

**Files:**
- Create: `src/components/journal/compare.tsx`
- Modify: `history.tsx`, `detail-pane.tsx`, `page.tsx` (load `queryTastingsByIds(ownerId, url.cmp)`)
- Test: `e2e/journal-compare.spec.ts`

- [ ] **Step 1: Write the failing e2e:** a round tick badge on each list photo corner and at the left of each "Other pours" row (shows on hover or focus, stays on every row once one is chosen, `role="checkbox"`), at most four, the fifth disabled; a tray shows "N selected" with Compare and Clear; Compare opens a full-width view (up to 4 columns at 864px without overflow) of photo, label, variant, date, rating bar and the four notes side by side across labels, flavors marked shared or unique, "Not rated" for an unrated one (Review Focus 4); no baseline, no "Highest" badge, no sorting by rating; choices live in the URL (`cmp`); selecting never changes the selected tasting.
- [ ] **Step 2: Implement.** **Step 3: Run** → PASS. **Step 4: Commit:** `feat(journal): compare tastings side by side`.

---

### Task 12: Edit in the writing area, delete and draft prompt

**Files:**
- Modify: `src/lib/tastings.ts` (`updateTasting`), `src/lib/expressions/schema.ts` (`tastingPatchSchema`), `src/app/api/v1/tastings/[id]/route.ts`, `src/app/(app)/journal/actions.ts`, `composer.tsx`, `detail-pane.tsx`
- Test: extend `src/lib/__tests__/tastings-query.integration.test.ts`, `src/lib/expressions/__tests__/schema.test.ts`, `e2e/journal-edit.spec.ts`

**Interfaces:**
- Produces: `tastingPatchSchema = tastingEditSchema.extend({ bottleId: z.number().int().positive().nullable().optional() })` (**key absent = leave the bottle alone**, so the phone's existing PATCH, which sends no `bottleId`, never unlinks a bottle); `updateTasting(ownerId, id, input: z.infer<typeof tastingPatchSchema>)`: a number must be the owner's bottle of the same label (422 `bottleId` otherwise) and makes the source `owned`; `null` makes it a pour of the label alone with the posted `source`; absent keeps the current bottle. `deleteTastingAction(id: number): Promise<{ ok: boolean; error?: string }>`.
- *(My call, flag in the PR: the spec says the bottle menu works while editing, but today's PATCH cannot change the bottle.)*

- [ ] **Step 1: Write failing tests:** schema: `bottleId` absent parses as `undefined`, `null` and `5` parse as given, `0` fails; integration: absent keeps the bottle, `null` clears it and uses the posted source, another label's bottle is a 422, another owner's tasting is a 404; e2e: Edit tasting scrolls to the panel and loads it (heading "Editing {label}" with the date; Delete tasting, Cancel, Save changes together at the right of the heading; label chip locked; dial and tape present; bottle menu works); Save updates the row in place and resets to "Tonight's pour"; Cancel resets without saving; Delete asks "Delete this tasting? This can't be undone." and Keep it / Delete; deleting the last row of the last page lands on the new last page (Review Focus 2); with a draft in the panel, Edit asks "Tonight's pour has an unsaved draft." with "Keep my draft" (edit dropped) and "Discard it and edit"; Escape in the flavor chip does not cancel the edit.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (route and action use `tastingPatchSchema`; one `Composer` for both modes, `editId` set). **Step 4: Run** → PASS. **Step 5: Commit:** `feat(journal): edit and delete from the writing area`.

---

### Task 13: Docs, credits and end-to-end pass

**Files:**
- Modify: `DESIGN.md` (§1 and §3.3: the rating-color exception, in one paragraph: second use of color, only on the meter segments and the bar, never text, number always printed, palette D stops, why lightness-ordered), `CREDITS.md` (the wheels' permission is cleared, per the owner on 2026-12-04; remove the "not obtained" wording), `docs/superpowers/specs/2026-12-04-journal-page-design.md` (status: implemented, with PR numbers)
- Test: run the whole new e2e set plus the unit suite

- [ ] **Step 1:** Make the three doc edits. **Step 2:** `npm run typecheck && npm run lint && npx vitest run`. **Step 3:** Against the scratch DB run `npx playwright test e2e/journal --trace off` and record the counts (passed, failed, skipped) in the PR; run `e2e/fill.spec.ts` and `e2e/data-sheet*.spec.ts` to show the shared `FillGauge` and sheet components did not change. **Step 4:** Open `/journal` at 864px and 1280px, screenshot against the mockup, and list any difference in the PR. **Step 5: Commit:** `docs: rating-color exception, cleared wheel permission, Journal spec status`.

---

## Self-review

- **Spec coverage:** §3.1 writing area (Tasks 6, 7), §3.2 history and paging (4), §3.3 provenance (1, 3, 9), §3.4 controls (5, 6, 8), §4 edit/delete (12), §5 wheel (8), §6 server (1, 2, 6, 12), §9 rounds (pane 9, compare 11, filters 10, headline 2, fill 7), housekeeping (0, 13). Gap closed: the PATCH cannot change a bottle but §4 says the bottle menu works while editing, handled in Task 12 and flagged.
- **Types:** `TastingRow`, `TastingQuery`, `JournalUrl`, `PickLabel`, `JournalSave` are defined once (Tasks 1, 4, 6, 7) and used by name afterwards.
- **Proportion:** the spec is about 330 lines and this plan is shorter than the spec plus mockup; code blocks are signatures and assertions only.

## Open items for the owner

1. **Page background, logo and header font** are issue #483, not this plan. The Journal is built to look right on today's `--background` and on the ivory one; the new tokens (rating palette, raised panel) are added to `globals.css` here.
2. **Bottle change while editing** needs the PATCH extension in Task 12 (my call). If you would rather lock the bottle too, drop `bottleId` from the schema and disable the menu.
3. **Save is two writes** (tasting, then bottle). They are not one transaction (Task 7 reports a partial failure); a single transaction would mean reworking `updateBottle`, which the phone also uses.
