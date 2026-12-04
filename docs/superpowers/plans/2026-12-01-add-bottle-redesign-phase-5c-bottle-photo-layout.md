# Add-bottle redesign, phase 5C: a bottle's photo order and hiding — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A bottle's page shows its own photos and its label's together, in an order the person chooses and remembers per bottle, with label photos hideable for that bottle; the bottle card's photo follows that order.

**Architecture:** One table, `bottle_photo_layout`, holds a bottle's customised order and its hidden label photos, referencing the photos (`bottle_images` rows and 5B's `expression_photos` rows) by foreign key with `ON DELETE CASCADE`, so label photos are shown by reference, never copied, and a deleted photo takes its layout row with it. A bottle with no layout rows uses the default order (own photos, then the label's), so nothing changes until someone reorders or hides. The pure ordering rule lives in TypeScript (`orderBottlePhotos`); the bottle card's photo (`bottle_list.thumb_path`) is chosen by a SQL function `bottle_hero_photo(bottle_id)` that applies the same rule, and an integration test holds the two together. Two PRs: **5C-1** is the table, the function, the server action and the bottle page; **5C-2** is the Add page for an existing label.

**Tech Stack:** Next.js server actions, Drizzle/Postgres (hand-written SQL migration), vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-23-add-bottle-redesign-design.md` §11.1 (right-click menu: *Hide for this bottle*, *Make hero photo*), §11.3 (a bottle shows its label's photos by reference, can hide them, drag-reorder remembered per bottle, the first is the bottle's hero), §11.4 (a photo added to a label later appears at the end of every bottle's order; a deleted label photo disappears from every bottle along with its hidden record), §11.5. Builds on `2026-12-01-add-bottle-redesign-phase-5b-label-gallery.md` (PR #457, merge it first or stack on its branch `claude/p5b-label-gallery`).

## Global Constraints

- Migration `drizzle/0061_bottle_photo_layout.sql` plus `drizzle/rollback/0061_bottle_photo_layout_down.sql` (header "Not run by the migrator; run by hand after a backup.") plus the journal entry `idx: 61`, tag `0061_bottle_photo_layout`. Hand-written; `drizzle-kit generate` fails here.
- Not in 5C: vintage photos on the bottle page and hiding them (5D), the iOS gallery (iOS keeps reading the bottle's own photos; the old `setPrimaryImageAction` and `reorderBottleImagesAction` stay for it and are not changed), dropping the old label photo columns.
- Only label photos can be hidden. A bottle's own photos are removed, not hidden.
- A hidden label photo is excluded from the card photo. If every shown photo is gone the card says no photo; it does not fall back to a hidden one. (The vintage's photo is not hideable until 5D and still follows own photos in the default order.)
- Owner scoping: every read and write goes through a bottle the user owns; a photo ref must belong to that bottle (own) or to that bottle's label (label), otherwise "That photo is gone." and nothing changes.
- CI skips DB-backed suites and Playwright: Tasks 2 and 3 integration tests run against a throwaway database (name contains `test`), one test file at a time (`--no-file-parallelism`); the PR shows counts.

## Review Focus

- A photo ref from another bottle, another owner, or another label of the same owner is refused and nothing is written.
- Default order (no layout rows) gives the same card photo as today for every case: own primary, own others, the vintage's photo, the label's hero.
- For arbitrary layouts the SQL card photo equals the first shown photo of the TypeScript order.
- A label photo added after a layout exists appears last; a deleted photo (own or label) leaves no layout row and the card photo moves on.
- Hiding every label photo of a bottle with no own photos leaves the card with no label photo, and unhiding brings it back in its place.
- Two saves racing for one bottle's layout both finish; the last wins and the rows stay consistent (no duplicate refs).

---

# Part A: 5C-1, the layout and the bottle page

### Task 1: The ordering rule as a pure model

**Files:**
- Create: `src/lib/bottles/photo-layout.ts`
- Test: `src/lib/bottles/__tests__/photo-layout.test.ts`

**Interfaces:**
- Produces:
  - `type PhotoRef = { kind: "own"; id: number } | { kind: "label"; id: number }`
  - `type OwnPhoto = { id: number; filePath: string; thumbPath: string | null; isCutout: boolean | null; isPrimary: boolean; sortOrder: number; caption: string | null; photoKind: "catalog" | "life" }`
  - `type LabelPhotoItem = { id: number; filePath: string; thumbPath: string | null; isCutout: boolean | null; isHero: boolean; sortOrder: number; caption: string | null }`
  - `type LayoutRow = { ref: PhotoRef; position: number; hidden: boolean }`
  - `type BottlePhoto = { ref: PhotoRef; filePath: string; thumbPath: string | null; isCutout: boolean | null; caption: string | null; photoKind: "catalog" | "life" | null }` (`photoKind` null for label photos)
  - `orderBottlePhotos(own: readonly OwnPhoto[], label: readonly LabelPhotoItem[], layout: readonly LayoutRow[]): { shown: BottlePhoto[]; hidden: BottlePhoto[] }`
  - `refKey(ref: PhotoRef): string` (`"own:12"`, `"label:3"`)
  - `moveFirst(shown: readonly BottlePhoto[], ref: PhotoRef): BottlePhoto[]`; `moveTo(shown, from: number, to: number): BottlePhoto[]`; `hide(shown, hidden, labelPhotoId): { shown; hidden }` and `unhide(shown, hidden, labelPhotoId): { shown; hidden }` (an unhidden photo goes last); `toLayout(shown, hidden): { order: PhotoRef[]; hidden: number[] }` (what the server action takes).

- [ ] **Step 1: Write the failing tests** (names): `with no layout rows the order is own photos (primary first, then sort order, then id) then the label's (hero first, then sort order, then id)`; `layout rows come first in position order, then photos with no row in the default order`; `a label photo added after a layout exists is last`; `hidden layout rows go to hidden and never to shown`; `a layout row for a photo that no longer exists is ignored`; `a hidden flag on an own photo is ignored (own photos cannot be hidden)`; `moveFirst moves a shown photo to the front and changes nothing for an unknown ref`; `moveTo reorders`; `hide moves a label photo from shown to hidden and refuses an own photo`; `unhide appends to shown`; `toLayout gives the shown order then the hidden label ids`; `no input list is mutated`.
- [ ] **Step 2: Run** `npx vitest run photo-layout` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the functions above, no I/O, no imports from `@/db`.
- [ ] **Step 4: Run** — Expected: PASS; `npx tsc --noEmit`, `npx eslint src/lib/bottles`.
- [ ] **Step 5: Commit** `feat(photos): the bottle photo order as a pure model`.

### Task 2: The table, the card photo function and the view

**Files:**
- Modify: `src/db/schema.ts` (add `bottlePhotoLayout` after `bottleImages`)
- Create: `drizzle/0061_bottle_photo_layout.sql`, `drizzle/rollback/0061_bottle_photo_layout_down.sql`; Modify: `drizzle/meta/_journal.json`
- Test: `src/lib/bottles/__tests__/photo-layout.integration.test.ts` (opt-in pattern of `src/lib/expressions/__tests__/label-photos.integration.test.ts`)

**Interfaces:**
- Schema: `bottle_photo_layout(id serial pk, bottle_id int not null references bottles on delete cascade, bottle_image_id int references bottle_images on delete cascade, label_photo_id int references expression_photos on delete cascade, position int not null, hidden boolean not null default false, created_at timestamptz not null default now())` with `CHECK ((bottle_image_id IS NULL) <> (label_photo_id IS NULL))`, `CHECK (NOT hidden OR label_photo_id IS NOT NULL)`, unique index `(bottle_id, bottle_image_id) WHERE bottle_image_id IS NOT NULL`, unique index `(bottle_id, label_photo_id) WHERE label_photo_id IS NOT NULL`, index on `bottle_id`.
- SQL function `bottle_hero_photo(p_bottle_id integer) RETURNS TABLE (thumb_path text, is_cutout boolean)` (`LANGUAGE sql STABLE`): candidate photos of the bottle, then the first by `ORDER BY COALESCE(layout position, 2147483647), kind_rank, within, id`, hidden ones excluded:
  - own (`bottle_images`): path `thumb_path` (rows with no thumb are skipped), flag `is_cutout`, `kind_rank 0`, within `(NOT is_primary, sort_order)`; layout row matched by `bottle_image_id`;
  - the bottle's vintage photo (`expression_releases` via `bottles.release_id`): path `COALESCE(photo_thumb_path, photo_path)`, flag `photo_is_cutout`, `kind_rank 1`, no layout row;
  - the label's gallery (`expression_photos` of `bottles.expression_id`): path `COALESCE(thumb_path, file_path)`, flag `is_cutout`, `kind_rank 2`, within `(NOT is_hero, sort_order)`; layout row matched by `label_photo_id`.
  The flag is the chosen row's own flag (never borrowed from another photo, as the view's comment requires).
- View: `bottle_list` redefined with `CREATE OR REPLACE VIEW`, same columns in the same order. Get the current text from the migrated scratch database with `SELECT pg_get_viewdef('bottle_list'::regclass, true)`, then replace only the `thumb_path` expression (the `COALESCE((SELECT bi.thumb_path ...), r.photo_thumb_path, r.photo_path, e.photo_thumb_path)`) with `(SELECT thumb_path FROM bottle_hero_photo(b.id))` and the `thumb_is_cutout` `CASE` with `(SELECT is_cutout FROM bottle_hero_photo(b.id))`. Keep the comments' meaning. `schema.ts`'s `bottleList` pgView declaration needs no change (columns are unchanged).

- [ ] **Step 1: Write the failing integration tests** (names): `a bottle with no layout rows gets today's card photo: its own primary, else its other own photos, else its vintage's, else its label's hero` (four seeded bottles); `a layout puts a label photo first and the card follows`; `hiding the first label photo moves the card to the next, hiding all of them leaves none`; `a layout row never makes an own photo hidden (the table refuses it)`; `a photo of another bottle cannot be in this bottle's layout in effect: the pair of unique indexes and the check hold` (duplicate ref and a row with both ids both fail); `deleting a bottle photo or a label photo deletes its layout row`; `the card photo equals the first shown photo of orderBottlePhotos for 20 random layouts` (seeded RNG; builds own and label photos, a random layout, calls both).
- [ ] **Step 2: Run** against the throwaway DB before the migration — Expected: FAIL.
- [ ] **Step 3: Write the migration, the schema table and the journal entry;** run `npx tsx scripts/migrate.ts` against the throwaway DB (check the name first), then the down script and the up script again to prove the pair.
- [ ] **Step 4: Run the suite and `npx vitest run grid roulette dashboard` (the readers of `bottle_list`)** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(photos): the bottle photo layout table and the card photo function (migration 0061)`.

### Task 3: Reading and saving a bottle's layout

**Files:**
- Create: `src/lib/bottles/photo-layout-store.ts`, `src/app/(app)/bottles/photo-layout-actions.ts` (`"use server"`)
- Test: `src/app/(app)/bottles/__tests__/photo-layout.integration.test.ts`

**Interfaces:**
- Consumes: Task 1 and 2.
- Produces:
  - `bottlePhotosFor(bottleId: number, ownerId: number): Promise<{ shown: BottlePhoto[]; hidden: BottlePhoto[] } | null>` (null when the bottle is not the owner's); loads own photos, the bottle's label's gallery and the layout rows, then `orderBottlePhotos`.
  - `saveBottlePhotoLayoutAction(bottleId: number, order: PhotoRef[], hiddenLabelPhotoIds: number[]): Promise<ActionResult>` — one transaction: lock the bottle row `FOR UPDATE`; refuse (nothing written, `"That photo is gone."`) any ref that is not this bottle's own photo or this bottle's label's photo, a duplicate ref, or a hidden id that is not a label photo of this bottle's label; delete the bottle's layout rows and insert `position 0..n-1` for `order`, then the hidden ones after at `n..` with `hidden = true`; then set `bottle_images.sort_order` to each own photo's index among the own photos in `order` (iOS still reads it) and make the first own photo in `order` the primary (`is_primary` true, `kind` `catalog`) and the other own photos `life`, clearing the old primary first (one primary per bottle is a unique index); revalidate `/bottles/<id>` and `/bottles`.

- [ ] **Step 1: Write the failing tests** (names): `bottlePhotosFor lists own then label photos by default and says nothing for a stranger's bottle`; `save puts a label photo first and the next read returns that order`; `save hides a label photo and it is returned in hidden`; `a ref from another bottle, another owner, or another label of the same owner is refused and writes nothing`; `a duplicate ref is refused`; `the first own photo in the order becomes the primary and own sort_order follows the order`; `a label photo added afterwards is last`; `two concurrent saves leave consistent rows with no duplicate refs`; `deleting an own photo with deleteBottleImageAction leaves the layout valid and the next own photo primary`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the store and the action.
- [ ] **Step 4: Run the suite, `npx tsc --noEmit`, `npx eslint src/lib/bottles "src/app/(app)/bottles"`** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(photos): read and save a bottle's photo layout`.

### Task 4: The bottle page shows and edits the layout

**Files:**
- Modify: `src/components/expressions/bottle-images.tsx`, `src/app/(app)/bottles/[id]/page.tsx`
- Test: `e2e/bottle-photo-layout.spec.ts`

**Interfaces:** Consumes `bottlePhotosFor`, `saveBottlePhotoLayoutAction`, `orderBottlePhotos` helpers from Task 1. `BottleImages` props become `{ bottleId, shown: BottlePhoto[], hidden: BottlePhoto[], initialError }` (the own-photo-only `images` prop goes).

- [ ] **Step 1: Write the failing e2e tests** on a throwaway DB (seed a bottle with one own photo and a label with two gallery photos as files plus rows, like `e2e/label-gallery.spec.ts`): `the bottle page shows its own photo then the label's two, the label's tagged "label"`; `dragging a label photo to the front makes it the hero: the big photo and the bottles list card change`; `Hide for this bottle moves a label photo into the Hidden tray and the card moves on; Show brings it back last`; `a photo added to the label afterwards appears last on the bottle`; `Delete photo is offered on own photos and Hide on label photos, never the other way round`; `Make hero photo on a label photo moves it first`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** The page computes the hero as the first of `shown` (no hero: "No photo yet"), replacing `ownHero ?? fallbackPath`. `BottleImages` renders `shown` with the existing stamp/sticker looks (a label photo is drawn as a sticker if its `isCutout`, else a stamp), a small tag `label` on label photos, the existing drag handlers working on the combined list, and on each card: *Make hero photo* (the star; moves it first), *Hide for this bottle* (label photos) or *Delete photo* and *Use as label photo* (own photos). A "Hidden (n)" row under the grid lists hidden photos with *Show*. Every change calls `toLayout` and `saveBottlePhotoLayoutAction`; on a refusal the list is restored and the error shown. Uploads still go to `/api/bottles/<id>/images`.
- [ ] **Step 4: Run the new e2e, `data-sheet-bottle.spec.ts`, `catalog.spec.ts` (bottle photo tests), `photo-staged.spec.ts`, `label-gallery.spec.ts`;** take a Playwright screenshot of the bottle page with a label photo and a hidden tray and look at it before committing.
- [ ] **Step 5: Commit** `feat(photos): the bottle page shows its label's photos and remembers their order`.

### Task 5: Verify and open PR 5C-1

- [ ] **Step 1:** Run on the throwaway DB: Tasks 2 and 3 integration suites, `src/lib/housekeeping` integration suites and the 5B ones (`label-photos`, `label-gallery`), each file at a time; full `npx vitest run`, `tsc`, `eslint`. Record counts.
- [ ] **Step 2:** Add a "What was built" section to this plan for Part A, open the PR against `main` (or against `claude/p5b-label-gallery` if #457 has not merged), with the counts and anything not run, and update the project memory note.

## What was built in Part A (2026-12-02)

Built as planned (Tasks 1 to 4), with these notes:

- **Migration 0061** adds `bottle_photo_layout`, the function `bottle_hero_photo(bottle_id)`, and `bottle_list` redefined to read the card photo from it through a lateral join. The view text came from `pg_get_viewdef` on the migrated database with only the two photo expressions replaced (the column list is identical). The first version of the migration omitted `CREATE OR REPLACE VIEW`, so its view statement was a no-op `SELECT`; the integration tests caught it. The down script restores the old view exactly (checked against the saved definition) before dropping the function and table; up, down, up was run.
- **The pure model** (`src/lib/bottles/photo-layout.ts`) was written by a Haiku agent and reviewed; **the SQL and TypeScript rules are held together** by a random-layout test (120 layouts). Removing the hero preference or the primary preference from the SQL function each makes it fail.
- **Own photos with no thumbnail** are skipped by the card photo (the old view would have picked the first row and then fallen through to the vintage's photo).
- **Saving** (`saveBottlePhotoLayout`) locks the bottle row, refuses any photo that is not this bottle's own or this bottle's label's (or is repeated, or hidden but not a label photo) with nothing written, and also keeps `bottle_images.sort_order` and `is_primary` in step (the first own photo in the order is the primary) because the phone app still reads them. `setPrimaryImageAction` and `reorderBottleImagesAction` are unchanged and no longer called by the web page.
- **A test seed fixed:** `bulk-editor/load.integration.test.ts` set a label's photo through the old pointer columns only; it now also inserts the gallery row, since the card photo reads the gallery.
- **Verification notes:** integration files were run one at a time; two new files have a 30 s timeout because the shared machine was heavily loaded (a 5 s default flaked). `rickhouse_housekeeping_test` was dropped twice by other sessions and recreated; the Housekeeping suites (24 files, 477 tests) pass on it.

---

# Part B: 5C-2, the Add page for an existing label

Branch from 5C-1's. Spec §11.1 and screenshot 19: on an existing label the slot also shows the label's photos, and *Hide for this bottle* replaces *Remove* on them.

### Task 6: The slot carries inherited label photos and saves the layout

**Files:**
- Modify: `src/lib/photos/photo-slot-model.ts`, `src/components/photos/photo-slot.tsx`, `src/components/catalog/catalog-bottle.tsx`, `src/app/api/bottles/[id]/images/route.ts`
- Test: `src/lib/photos/__tests__/photo-slot-model.test.ts`, `e2e/photo-slot.spec.ts`

**Interfaces:**
- `SlotSource` gains `{ kind: "label"; photoId: number; thumbUrl: string }`: a photo that already belongs to the chosen label. `SlotPhoto` gains `hidden?: boolean`. The page seeds the slot with the label's gallery (hero first) when a label is chosen, and clears them when the label is left.
- `hidePhoto(list, id)` / `showPhoto(list, id)` in the model (an inherited photo only; a new photo is removed, never hidden; a shown photo goes back last); `heroWouldChange` and `makeHero` already apply to the combined list.
- The bottle images route's answer gains `imageIds: number[]`, the new `bottle_images` ids in the order stored (the existing `imageId` stays for the Housekeeping card).
- On Save of a new bottle on an existing label: upload the new bottle photos as today (`bottleOnly`), then build `order` from the slot list order (a new photo maps to its `imageIds[i]`, an inherited photo to its `label` ref, hidden ones excluded) and call `saveBottlePhotoLayoutAction(bottleId, order, hiddenIds)` once, but only when the person changed something (a photo hidden, or the inherited photos reordered, or a new photo placed before them), so an untouched slot leaves the bottle on the default order.

- [ ] **Step 1: Write the failing tests** (model): `an inherited photo can be hidden and shown; showing puts it last`; `a new photo cannot be hidden`; `makeHero on an inherited photo moves it first`; `layoutFor(list, imageIds)` (pure helper, exported from the model) `returns null when nothing changed, else the order and hidden ids`; e2e: `on a chosen label the slot lists the label's photos tagged label with Hide for this bottle and no Remove`; `hiding one and saving leaves it hidden on the new bottle's page and visible on the label`; `making an inherited photo the hero saves it first and the new bottle's card shows it`; `a new bottle added with no change to the slot has no layout rows`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the model changes, the slot menu (*Attach to the label* hidden for inherited photos), the route's `imageIds`, and the save step.
- [ ] **Step 4: Run vitest, `tsc`, `eslint`, `photo-slot.spec.ts`, `photo-staged.spec.ts`, `data-sheet-bottle.spec.ts`, `housekeeping-photos.spec.ts`, `bottle-photo-layout.spec.ts`** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(photos): the Add page's slot shows the label's photos and saves the bottle's order`.

### Task 7: Verify and open PR 5C-2

- [ ] **Step 1:** As Task 5, plus the Part B specs; screenshot the Add page on an existing label with one hidden photo.
- [ ] **Step 2:** "What was built" section, PR against 5C-1's branch (or `main` once it has merged), memory note updated.

## What was built in Part B (2026-12-03)

Built as planned (Tasks 6 and 7), with these notes:

- **Where a new photo goes on a chosen label.** The plan said the slot lists the label's photos and the person's additions. A new photo is inserted **before** the label's own, so the slot shows the order the bottle will have (its own photos first), and a bottle left untouched keeps the default order with no layout rows. Only hiding, or placing a label photo before the bottle's own, saves a layout (`layoutFor` returns null otherwise).
- **Inherited photos** (`source.kind === "label"`) are never uploaded (`labelPhotos` and `bottlePhotos` leave them out), cannot be removed or re-tagged, can be hidden and shown (shown goes last), and *Make hero photo* on one places it first for this bottle without touching the label's hero flag.
- **Photos added for the label** while on a chosen label are not placed in the bottle's layout (they are the label's and follow the placed ones).
- The chosen label now comes with its gallery (`CatalogLabel.photos`), the Add page seeds the slot on pick and on `?expression=`, the bottle images route returns `imageIds` (in the order stored), and a layout that fails to save adds `?photoOrder=failed` with a line on the bottle page.
- **Found while checking #462:** the bottle page's hero ignored the vintage layer the card has; `pickHero` in the pure model now applies the card's rule and the random-layout test includes a vintage photo.
- e2e: the old "link finishes after the label was left" test now uses its own label with no photos (a chosen label seeds the slot), and label choosing waits for the first result to be the label before Enter (Enter takes whatever is first, which can be an earlier query's results).

