# Add-bottle redesign, phase 5D: vintage photos on the bottle and label pages — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A vintage's photo becomes the third layer of a bottle's photos: it shows on the bottle's page when the bottle is from that vintage, can be hidden or placed for that bottle like the label's photos, and shows on the label's page with a note naming the vintage.

**Architecture:** 5C's layout table gets a third kind of reference, `release_id`, meaning "the photo of the vintage this bottle is from". Unlike an own photo or a label photo, a vintage's photo is a column on `expression_releases`, not a row, so the reference is to the vintage itself and is honoured only while it is the bottle's *current* release and that release has a photo. That makes the vintage a normal member of the ordered list, so the special "vintage hero" case (`pickHero`, `BottleHero`) added in 5C goes away: the hero is the first shown photo. The SQL card photo (`bottle_hero_photo`) and the pure TypeScript model keep applying one rule, held together by the random-layout test, which gains a vintage with random placement and hiding.

**Tech Stack:** Next.js server actions, Drizzle/Postgres (hand-written SQL migration 0062), vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-23-add-bottle-redesign-design.md` §11.3 (a vintage's photos are a third layer; they show on the label's page with a note naming the vintage, and on a bottle's page only if the bottle is from that vintage; a bottle can hide label or vintage photos; order is own, vintage, label), §11.4 (vintage photos are not shown on the Add page). Builds on `2026-12-01-add-bottle-redesign-phase-5c-bottle-photo-layout.md` (PRs #462 and #464: merge them first, or branch from `claude/p5c2-add-page`).

## Global Constraints

- Migration `drizzle/0062_bottle_photo_layout_vintage.sql`, `drizzle/rollback/0062_bottle_photo_layout_vintage_down.sql` (header "Not run by the migrator; run by hand after a backup."), journal entry `idx: 62`, tag `0062_bottle_photo_layout_vintage`. Hand-written. A statement that replaces a function must say `CREATE OR REPLACE FUNCTION` (a view migration in 5C silently did nothing without its `CREATE` line, so every migration here is checked by a test that fails before it is applied).
- Not in 5D: a gallery of vintage photos (a vintage keeps its one photo), vintage photos on the Add page (§11.4), the iOS gallery, dropping the old label photo columns.
- A vintage's photo is shown for a bottle only when `bottles.release_id` equals the layout row's `release_id` and that release has a photo. Only a label photo or a vintage photo can be hidden; an own photo is removed.
- Owner scoping and refusal as in 5C: a ref that is not this bottle's own photo, this bottle's label's photo, or this bottle's current vintage's photo is refused with nothing written.
- The old `saveBottlePhotoLayoutAction(bottleId, order, hiddenLabelPhotoIds)` shape changes to `(bottleId, order, hidden: PhotoRef[])`; the Add page (5C-2) is updated to match and behaves as before.
- CI skips DB-backed suites and Playwright: Tasks 2 and 3 run against a throwaway database (name contains `test`), one file at a time; the PR shows counts. Run `tsc`, vitest and the e2e server one at a time (the box runs out of memory otherwise; a killed `tsc` prints no errors, so check its exit code).

## Review Focus

- A layout row whose release is no longer the bottle's release is ignored everywhere (SQL function, TypeScript model, store), and comes back if the bottle is moved back to that vintage.
- Removing a vintage's photo deletes the layout rows for that release, so a photo added later is not born hidden; replacing the photo keeps them (the person's placement was about the vintage's photo, not the file).
- A hidden vintage photo, all label photos hidden and no own photos: the card shows no photo.
- Merging two labels (a release deleted, bottles moved to the survivor's release): no layout row is left pointing at a release it is not from, and nothing errors.
- For random layouts with a vintage the SQL card photo equals `shown[0]` of the TypeScript order.
- The Add page still saves a layout with hidden label photos after the `hidden` shape change.

---

### Task 1: The ordering model gains the vintage layer (Haiku)

**Files:**
- Modify: `src/lib/bottles/photo-layout.ts`
- Test: `src/lib/bottles/__tests__/photo-layout.test.ts`

**Interfaces:**
- `PhotoRef` gains `{ kind: "vintage"; id: number }` (`id` is the release id).
- New input type `VintageItem = { id: number; name: string; filePath: string | null; thumbPath: string | null; isCutout: boolean | null }` (`name` is the label shown in the tag, e.g. "Vintage 2023").
- `orderBottlePhotos(own, label, layout, vintage: VintageItem | null)` — the default order is own photos, then the vintage's photo (when `filePath ?? thumbPath` is not null), then label photos; layout rows apply to all three kinds (a vintage row whose `ref.id` is not `vintage.id`, or when there is no usable vintage photo, is ignored); `hidden` may now hold a label or a vintage photo; an own photo's `hidden` flag is still ignored.
- `BottlePhoto` gains `note: string | null` (the vintage's `name`; null otherwise); a vintage `BottlePhoto` has `photoKind: null`.
- `hide(shown, hidden, ref: PhotoRef)` and `unhide(shown, hidden, ref: PhotoRef)` take a ref (an own photo is still never hidden); `toLayout(shown, hidden)` returns `{ order: PhotoRef[]; hidden: PhotoRef[] }`.
- Removed: `VintagePhoto`, `BottleHero`, `pickHero` (the hero is `shown[0]`).

- [ ] **Step 1: Write the failing tests** (names): `with no layout the order is own, then the vintage's photo, then the label's`; `a layout can place the vintage's photo first or last`; `a hidden vintage photo goes to hidden`; `a vintage row for another release is ignored`; `a vintage with no photo is not listed`; `the vintage and a label photo with the same id are different photos`; `hide and unhide take a ref and never hide an own photo`; `toLayout returns refs for the hidden photos`; and rewrite the 5C `pickHero` tests as `the first shown photo is the hero` cases (own beats vintage beats label by default; a placed photo beats all).
- [ ] **Step 2: Run** `npx vitest run src/lib/bottles/__tests__/photo-layout.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** in `photo-layout.ts`; no imports from `@/db`.
- [ ] **Step 4: Run** the file, `npx eslint src/lib/bottles`. `tsc` will fail in the store, the page and the Add page until later tasks: that is expected.
- [ ] **Step 5: Commit** `feat(photos): the bottle photo model gains the vintage layer`.

### Task 2: Migration 0062 and the SQL card photo

**Files:**
- Modify: `src/db/schema.ts` (`bottlePhotoLayout` gains `releaseId`)
- Create: `drizzle/0062_bottle_photo_layout_vintage.sql`, `drizzle/rollback/0062_bottle_photo_layout_vintage_down.sql`; Modify: `drizzle/meta/_journal.json`
- Test: `src/lib/bottles/__tests__/photo-layout.integration.test.ts` (extend)

**Interfaces:**
- Table: add `release_id integer REFERENCES expression_releases(id) ON DELETE CASCADE`; replace `bottle_photo_layout_one_photo` with `CHECK (num_nonnulls(bottle_image_id, label_photo_id, release_id) = 1)`; replace `bottle_photo_layout_hide_label_only` with `CHECK (NOT hidden OR bottle_image_id IS NULL)`; add `UNIQUE INDEX bottle_photo_layout_release_unique ON (bottle_id, release_id) WHERE release_id IS NOT NULL`.
- Function: `CREATE OR REPLACE FUNCTION bottle_hero_photo(p_bottle_id integer)` as in 0061 except the vintage branch joins `LEFT JOIN bottle_photo_layout l ON l.bottle_id = b.id AND l.release_id = r.id`, selects `l.position` as its position instead of `NULL`, and adds `AND NOT COALESCE(l.hidden, false)`. (`r` is already joined on `b.release_id`, so a row for another release never matches.) Copy the rest from `drizzle/0061_bottle_photo_layout.sql`; the view is untouched.
- Down script: delete the rows with `release_id`, drop the new index and column, put the two old checks back, and restore the 0061 function text.

- [ ] **Step 1: Write the failing integration tests** (names): `a layout can place the vintage's photo first and the card follows`; `hiding the vintage's photo moves the card on, and with every other photo gone leaves none`; `a layout row for a vintage the bottle is no longer from is ignored, and counts again when the bottle goes back`; `a vintage row with no photo on the vintage is ignored`; `the table refuses a row with two of the three references, none, a hidden own photo, or a repeated vintage`; `deleting the release deletes its layout rows`; and extend the random test: a random vintage (present or not), its row sometimes placed and sometimes hidden, comparing the card with `shown[0]?.thumbPath ?? null` from `orderBottlePhotos` (remove the `pickHero` use).
- [ ] **Step 2: Run** them against the throwaway DB before the migration — Expected: FAIL.
- [ ] **Step 3: Write the migration, the schema change and the journal entry;** apply with `npx tsx scripts/migrate.ts` (check the database name first), confirm `pg_get_viewdef('bottle_list')` still calls `bottle_hero_photo` and the 44 columns are unchanged, then run the down script and the up script again to prove the pair.
- [ ] **Step 4: Run the suite, then mutate the function** (take the layout position off the vintage branch; move its `kind_rank` after the label's) and see the random test and the default-order test fail; restore.
- [ ] **Step 5: Commit** `feat(photos): migration 0062, the vintage's photo joins the bottle photo layout`.

### Task 3: Reading and saving the vintage layer

**Files:**
- Modify: `src/lib/bottles/photo-layout-store.ts`, `src/app/(app)/bottles/photo-layout-actions.ts`, `src/app/(app)/expressions/release-actions.ts`, `src/app/api/expressions/[id]/vintages/[vintageId]/photo/route.ts`, `src/components/catalog/catalog-bottle.tsx` (the Add page's call)
- Test: `src/app/(app)/bottles/__tests__/photo-layout.integration.test.ts` (extend)

**Interfaces:**
- `bottlePhotosFor(bottleId, ownerId)` returns `{ shown, hidden }` only (the `hero` field goes); it loads the bottle's release (its name for the note via `releaseLabel`, and its photo) and passes it as the `VintageItem`.
- `saveBottlePhotoLayout(ownerId, bottleId, order: PhotoRef[], hidden: PhotoRef[])`: a `vintage` ref is valid only when its id is the bottle's current `release_id` and the release has a photo; a hidden ref may be a label or a vintage photo; `hidden` of an own photo is refused. Everything else as in 5C (lock the bottle row, refuse and write nothing on any bad ref or repeat, own-photo order and primary only touched when the layout names own photos).
- `saveBottlePhotoLayoutAction(bottleId, order: PhotoRef[], hidden: PhotoRef[])`.
- Removing a vintage's photo (the release action and the route that replaces it with nothing) deletes that release's `bottle_photo_layout` rows; replacing it keeps them.
- The Add page maps the label ids from `layoutFor` to `{ kind: "label", id }` refs.

- [ ] **Step 1: Write the failing tests** (names): `bottlePhotosFor lists the vintage's photo between the bottle's own and the label's, with the vintage's name as its note`; `a bottle with no vintage, or a vintage with no photo, has no vintage photo`; `save places and hides the vintage's photo`; `a vintage ref for another release, or a release the bottle is not from, is refused and writes nothing`; `a layout kept for a vintage the bottle has left is ignored on read, and counts again when it goes back`; `removing the vintage's photo deletes the layout rows for it, replacing it keeps them`; `merging a label into another leaves no layout row for a release the bottle is not from` (use `mergeLabels`).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the changes above.
- [ ] **Step 4: Run the suite, `tsc` (exit code), `eslint`** — Expected: PASS; `tsc` is clean again here except the page, which Task 4 fixes (the page may be fixed in this task if it is a one-line change).
- [ ] **Step 5: Commit** `feat(photos): read and save a bottle's vintage photo layout`.

### Task 4: The bottle page shows and edits the vintage photo

**Files:**
- Modify: `src/components/expressions/bottle-images.tsx`, `src/app/(app)/bottles/[id]/page.tsx`
- Test: `e2e/bottle-photo-layout.spec.ts` (extend)

**Interfaces:** `BottleImages` loses its `heroKey` prop (the hero is the first shown photo: the badge and the disabled star go back to `index === 0`); the page's hero is `shown[0]`, with no other fallback.

- [ ] **Step 1: Write the failing e2e tests** (names): `a bottle from a vintage with a photo lists it between its own photo and the label's, tagged with the vintage's name`; `Hide for this bottle on the vintage's photo moves it to the Hidden tray and the card moves on, and Show brings it back last`; `dragging the vintage's photo first makes it the hero`; `moving the bottle to another vintage drops the first vintage's photo from its page`; and update the 5C test "an untouched bottle with a vintage photo shows the vintage's photo as its hero" (the vintage is now in the list and badged Hero).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** A tag shows `photo.note` (e.g. `Vintage 2023`) for a vintage photo and `label` for a label photo; the vintage photo gets *Hide for this bottle* and *Make hero photo* like a label photo, never *Delete photo* or *Use as label photo*; the Hidden tray takes both kinds.
- [ ] **Step 4: Run the new e2e, `data-sheet-bottle.spec.ts`, `catalog.spec.ts` (known failures: "DSP Number" and the Configuration switch), `label-gallery.spec.ts`, `photo-slot.spec.ts`, `housekeeping-photos.spec.ts`;** screenshot the bottle page with a vintage photo and a hidden one and look at it.
- [ ] **Step 5: Commit** `feat(photos): the bottle page shows its vintage's photo`.

### Task 5: The label page lists its vintages' photos

**Files:**
- Create: `src/components/expressions/label-vintage-photos.tsx`
- Modify: `src/app/(app)/expressions/[id]/page.tsx`
- Test: `e2e/label-gallery.spec.ts` (extend)

**Interfaces:** `LabelVintagePhotos({ expressionId, vintages }: { expressionId: number; vintages: Array<{ id: number; name: string; thumbPath: string | null; filePath: string }> })` — read-only; each shows its photo with the vintage's name (`releaseLabel`) and links to `/expressions/<expressionId>/vintages/<id>`; renders nothing when no vintage has a photo. The page passes the `releases` it already loads, filtered to those with a photo.

- [ ] **Step 1: Write the failing e2e tests** (names): `the label page lists each vintage's photo with its name, linking to the vintage`; `a label whose vintages have no photos shows no vintage row`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the component and wire it under the gallery strip.
- [ ] **Step 4: Run the spec; screenshot the label page and look at it.**
- [ ] **Step 5: Commit** `feat(photos): the label page lists its vintages' photos`.

### Task 6: Verify and open the PR

- [ ] **Step 1:** One at a time: `tsc` (check the exit code), `eslint`, the full `npx vitest run`, the integration suites (the 5B and 5C ones, merge-fks, bulk-editor, grid, roulette, catalog) against the throwaway DB one file at a time, the Housekeeping suites on `rickhouse_housekeeping_test` (recreate it, migrate, reset, seed if another session dropped it), and the e2e specs above. Record counts.
- [ ] **Step 2:** Add a "What was built" section here, open the PR (against `main` once #462 and #464 have merged, else against `claude/p5c2-add-page`) with the counts and anything not run, ask Codex to review the diff, and update the project memory note.

## What was built (2026-12-03)

Built as planned (Tasks 1 to 6), with these notes:

- **Task 1 (model) was written by a Haiku agent and reviewed:** `orderBottlePhotos` takes the vintage as a fourth argument; `pickHero`, `BottleHero` and `VintagePhoto` are gone (the hero is `shown[0]`); `hide`, `unhide` and `toLayout` work with refs.
- **Migration 0062** adds `bottle_photo_layout.release_id`, replaces the two checks (`num_nonnulls(...) = 1`; a hidden row cannot be an own photo), adds the unique index, and replaces `bottle_hero_photo()` so the vintage's photo takes its layout position and can be hidden; the view is untouched (44 columns). Up, down (the 0061 function restored exactly, checked against its text) and up again were run. Each of three mutations of the new SQL (vintage loses its position, loses its hiding, moves after the label's photos) fails a test.
- **The store** accepts a `vintage` ref only for the bottle's current vintage while it has a photo; `removeReleasePhotoAction` deletes the layout rows for the release in the same transaction (replacing the photo keeps them). Mutations of both fail a test.
- **The bottle page**: the tag for a vintage photo reads "vintage" plus the vintage's name and wraps over lines rather than truncating; the "Hero" badge and the disabled star are `index === 0` again (the `heroKey` prop from 5C is gone).
- **The label page** has a read-only "Vintages" row (a server component) listing each vintage that has a photo, with its name wrapped, linking to the vintage's page.
- **The Add page** needed only the `hidden` shape change (label ids become refs); nothing is shown on it for vintages (spec 11.4).
- Not run clean here: `catalog.spec.ts` "DSP Number" (known failure), `release-remove.integration.test.ts` (fails on main). A run of the e2e batch had four Housekeeping photo tests fail with `ERR_CONNECTION_REFUSED` (the dev server died under memory pressure); they pass when re-run alone.

