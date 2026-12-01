# Add-bottle redesign, phase 5B: the label gallery and hero photo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A label holds several photos, one of them the hero, instead of the single `expressions.photo_*` photo.

**Architecture:** A new `expression_photos` table owns the files. `expressions.photo_path/photo_thumb_path/photo_is_cutout` stay as a **pointer to the hero's file** (same path, not a copy), rewritten by one function (`syncHero`) on every gallery write, so the ~20 readers (iOS API, lists, picker, housekeeping, bulk editor, tastings) keep working. Dropping those columns is a later migration, once iOS reads the gallery (owner's choice, option 3). Every writer of a label photo goes through `src/lib/expressions/label-photos.ts`.

**Tech Stack:** Next.js route handlers and server actions, Drizzle/Postgres (hand-written SQL migration), vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-23-add-bottle-redesign-design.md` §11.3 (label gallery, hero), §11.4 (first photo of a new label is the hero), §11.5 (table). Builds on `2026-11-30-add-bottle-redesign-phase-5a-photo-slot.md`.

## Global Constraints

- Migration is hand-written SQL plus a journal entry (`drizzle-kit generate` fails here): `drizzle/0060_label_gallery.sql`, `drizzle/rollback/0060_label_gallery_down.sql` (header "Not run by the migrator; run by hand after a backup."), journal `idx: 60`, tag `0060_label_gallery`.
- Not in 5B: hiding a photo for one bottle and per-bottle order (5C), vintage photos on the bottle page (5D), the iOS gallery, dropping the old columns, the New Label page's photo box and the bottle page's photo controls.
- Owner scoping: every read or write of a gallery photo joins `expressions.owner_id = user.id`; "not yours" answers like "not there".
- No file is copied for the hero pointer. A file is deleted only when no gallery row and no pointer still names it.
- CI skips DB-backed suites: Tasks 1 and 3 integration tests run against a scratch database (`TOURNAMENT_TEST_DATABASE_URL`, name contains `test`, `proto` or `scratch`, migrations applied); the PR shows the counts.

## Review Focus

- Removing the hero while others remain promotes the next photo (lowest `sort_order`) and the pointer follows; removing the last photo nulls the pointer.
- Two adds racing on a label with no photo: exactly one hero, neither request fails (row lock on the label, plus the unique partial index as the backstop).
- A photo id from another label or another owner: 404, nothing changes, no file touched.
- Deleting a label or merging two labels: no gallery file is orphaned, and none still in use is deleted.
- `/api/images/<non-hero gallery photo>` serves to its owner only.
- The migration backfills every label that has `photo_path`, once, and re-running the down script then the up script loses nothing.

---

### Task 1: Table, migration, and the one writer module

**Files:**
- Modify: `src/db/schema.ts` (add `expressionPhotos` after `expressions`)
- Create: `drizzle/0060_label_gallery.sql`, `drizzle/rollback/0060_label_gallery_down.sql`; Modify: `drizzle/meta/_journal.json`
- Create: `src/lib/expressions/label-photos.ts`
- Test: `src/lib/expressions/__tests__/label-photos.integration.test.ts` (opt-in pattern of `ingredient-shares.integration.test.ts`)

**Interfaces:**
- Produces:
  - `type LabelPhoto = { id: number; filePath: string; thumbPath: string | null; isCutout: boolean | null; caption: string | null; isHero: boolean; sortOrder: number }`
  - `listLabelPhotos(expressionId: number, ownerId: number): Promise<LabelPhoto[]>` — hero first, then `sort_order`, then id; `[]` when the label is not the owner's.
  - `addLabelPhoto(ownerId: number, expressionId: number, stored: { filePath: string; thumbPath: string | null; isCutout: boolean | null }, opts?: { hero?: boolean }): Promise<LabelPhoto | null>` — null when the label is not the owner's. Becomes hero when the label has none or `opts.hero`; takes `sort_order = max + 1`; calls `syncHero`; one transaction that first locks the `expressions` row `FOR UPDATE`.
  - `setLabelHero(ownerId, expressionId, photoId): Promise<boolean>` — false when the photo is not that owner's label's.
  - `removeLabelPhoto(ownerId, expressionId, photoId): Promise<{ removed: true; orphan: { filePath: string; thumbPath: string | null } | null } | null>` — returns `{ removed: true, orphan }`, or null when the photo is not found; promotes the next photo if the hero went. `orphan` is null when any other `expression_photos` row, any `expressions.photo_path/photo_thumb_path`, any `expression_releases` photo or any `bottle_images` row still names the same path, so a caller can delete `orphan` and never a file in use.
  - `labelPhotoFiles(expressionId: number): Promise<{ filePath: string; thumbPath: string | null }[]>` — every file of the label (for delete paths; no owner check, callers have checked).
  - `syncHero(tx, expressionId): Promise<void>` — sets the three `expressions.photo_*` columns from the hero row, or null each when none.
- Schema: `expression_photos(id serial pk, expression_id int not null references expressions on delete cascade, file_path text not null, thumb_path text, is_cutout boolean, caption text, is_hero boolean not null default false, sort_order int not null default 0, created_at timestamptz not null default now())`; index on `expression_id`; `uniqueIndex ... on (expression_id) where is_hero`.

- [ ] **Step 1: Write the failing integration tests** (names): `adds the first photo as hero and points the label at it`; `a second photo is not hero; hero:true moves the hero and the pointer`; `removing the hero promotes the next and moves the pointer`; `removing the last photo nulls the pointer`; `removing a photo whose file another gallery row still names returns orphan null`; `removing the hero returns the hero's file as orphan even though the pointer named it (the pointer is rewritten first)`; `a photo of another owner's label is not found by any function`; `two concurrent adds to an empty label leave exactly one hero`; `the migration SQL backfills a label's photo as hero` (run the SQL body against a seeded label, assert one hero row with the same paths; run twice, still one).
- [ ] **Step 2: Run:** `TOURNAMENT_TEST_DATABASE_URL=… npx vitest run label-photos.integration` — Expected: FAIL (module missing).
- [ ] **Step 3: Write the migration.** `CREATE TABLE`, the two indexes, then `INSERT INTO expression_photos (expression_id, file_path, thumb_path, is_cutout, is_hero, sort_order) SELECT id, photo_path, photo_thumb_path, photo_is_cutout, true, 0 FROM expressions WHERE photo_path IS NOT NULL ON CONFLICT DO NOTHING` (the unique hero index makes it idempotent). Down script: copies each label's hero back into `expressions.photo_*` (already the pointer, so a no-op check) then `DROP TABLE expression_photos`; comment that non-hero photos are lost and their files stay on disk.
- [ ] **Step 4: Implement `label-photos.ts`** per the Interfaces. Use `db.transaction`; lock with `tx.select().from(expressions).where(owner+id).for("update")`. `syncHero` is the only code in the repo that writes `expressions.photo_*` after this task (Tasks 2-3 remove the others).
- [ ] **Step 5: Run the suite** — Expected: PASS. Then `npx tsc --noEmit` and `npx eslint src/lib/expressions src/db`.
- [ ] **Step 6: Commit** `feat(photos): label gallery table, migration 0060 and the one writer`.

### Task 2: Every writer of a label photo goes through the module

**Files:**
- Modify: `src/app/api/expressions/[id]/photo/route.ts`, `src/app/api/bottles/[id]/images/route.ts`, `src/app/(app)/expressions/photo-actions.ts`, `src/app/(app)/housekeeping/photo-actions.ts`, `src/app/api/images/[...path]/route.ts`
- Test: `src/app/api/images/__tests__/` (extend the existing owns-upload test if present, else add `label-gallery-access.integration.test.ts`); `src/app/(app)/expressions/__tests__/photo-actions.integration.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `removeLabelPhotoAction(expressionId: number, photoId: number): Promise<ActionResult>` (was one-arg); `setLabelHeroAction(expressionId: number, photoId: number): Promise<ActionResult>`; the label photo route now **adds** and answers `{ ok, message, photoThumb, photoId }`; it reads an optional form field `hero` (`"1"`).

- [ ] **Step 1: Write failing tests:** `the label photo route adds a second photo and keeps the first`; `hero=1 makes the new photo the hero`; `removeLabelPhotoAction deletes the row and the files, never the hero's file while it is still the pointer`; `setLabelPhotoFromBottleImageAction adds a copy as the hero and keeps the old hero in the gallery`; `undoPhotoAction removes the photo whose thumb matches, wherever it sits in the gallery, and leaves a different photo alone`; `ownsUpload is true for a non-hero gallery photo of the owner and false for another owner`.
- [ ] **Step 2: Run them** — Expected: FAIL.
- [ ] **Step 3: Implement.** Label route: replace the `update(expressions)`+delete-previous with `addLabelPhoto(...)`, keep `claim.done()`/`release()` and staged handling unchanged; on a null result delete the just-stored files and answer 404. Bottle images route: the label-copy branch calls `addLabelPhoto` (hero, since `owned.labelPhoto` is null) instead of updating `expressions`. `setLabelPhotoFromBottleImageAction` → `addLabelPhoto(..., { hero: true })`. `removeLabelPhotoAction` → `removeLabelPhoto` then `deleteStoredImage` of `orphan` only when it is not null. `undoPhotoAction`/`undoBarrelPhotoAction` find the gallery row by `thumb_path` (joined to the owner) instead of comparing to `expressions.photoThumbPath`, then call `removeLabelPhotoAction(expressionId, photoId)`. `ownsUpload` gains an `expression_photos` join check (file or thumb path) beside the existing `expressions` one.
- [ ] **Step 4: Pin that nothing else writes the pointer.** Add `src/lib/expressions/__tests__/label-photo-writers.test.ts` (plain vitest, no DB): it reads every `.ts`/`.tsx` under `src/` except `label-photos.ts`, `schema.ts` and `__tests__`, and fails if one contains `.update(expressions)` followed within the same statement by `photoPath`, `photoThumbPath` or `photoIsCutout` (the vintage table `expressionReleases` is exempt). Test name: `only label-photos.ts writes expressions.photo_*`. Run it first to see it fail on any remaining writer, then fix those (this also replaces a one-off grep).
- [ ] **Step 5: Run tests, tsc, eslint** — Expected: PASS.
- [ ] **Step 6: Commit** `feat(photos): label photo routes and actions write the gallery`.

### Task 3: Delete and merge keep every file accounted for

**Files:**
- Modify: `src/app/(app)/expressions/actions.ts` (`deleteExpressionAction`), `src/lib/bulk-editor/rows.ts` (label delete, ~line 601), `src/lib/expressions/merge.ts`
- Test: `src/lib/expressions/__tests__/merge-photos.integration.test.ts`, `src/app/(app)/expressions/__tests__/delete-label-photos.integration.test.ts`

**Interfaces:** Consumes `labelPhotoFiles`, `syncHero`.

- [ ] **Step 1: Write failing tests:** `deleting a label with three photos removes all three files from disk`; `bulk-deleting a label does the same`; `merging a label with two photos into one with one photo leaves the survivor with three, its hero unchanged, and no file deleted`; `merging into a label with no photo makes the source's hero the survivor's hero and the pointer follows`; `the merged-away label's rows are gone and no file it owned was deleted`.
- [ ] **Step 2: Run them** — Expected: FAIL.
- [ ] **Step 3: Implement.** Delete paths: call `labelPhotoFiles(id)` before the delete (rows cascade) and delete those files after, replacing the single-photo `deleteStoredImage` calls. Merge: replace the hero-only block with `UPDATE expression_photos SET expression_id = into, is_hero = false, sort_order = sort_order + <target max + 1> WHERE expression_id = source`, then if the target has no hero promote the source's former hero (do this before clearing the flag, or re-promote the lowest `sort_order`), then `syncHero(tx, intoId)`; remove `orphans.labelPhoto`.
- [ ] **Step 4: Run tests, tsc, eslint** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(photos): deleting or merging a label accounts for every gallery file`.

### Task 4: The label page shows the gallery

**Files:**
- Create: `src/components/expressions/label-gallery.tsx` (client: thumbnail strip; per photo a menu with *Make hero photo* and *Remove*; the hero is marked)
- Modify: `src/app/(app)/expressions/[id]/page.tsx` (load `listLabelPhotos`, pass to the gallery; the Polaroid keeps showing the hero, falling back to the first owned bottle photo as today), `src/components/expressions/label-photo-controls.tsx` (button text "Add photo"; unchanged elsewhere)
- Test: `e2e/label-gallery.spec.ts`; `src/components/expressions/__tests__/label-gallery.test.tsx` only if the repo's vitest env renders components (it does not: node env, no jsdom), so put the logic in a pure helper `galleryAfter(list, action)` in `src/lib/expressions/label-gallery-model.ts` with `label-gallery-model.test.ts`.

**Interfaces:** Consumes `LabelPhoto`, `setLabelHeroAction`, `removeLabelPhotoAction`. Produces `LabelGallery({ expressionId: number, photos: LabelPhoto[] })`.

- [ ] **Step 1: Write failing tests:** model — `galleryAfter` moves the hero first when made hero, promotes the next when the hero is removed, returns `[]` when the last goes. e2e on a throwaway DB (stage files on disk as in `photo-staged.spec.ts`): `a label with two photos shows both; making the second the hero changes the large photo and the label's card; removing the hero promotes the other; the last removal shows "No photo yet"`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the helper, the component (optimistic via the helper, server action, `router.refresh()`), and wire the page. One strip under the Polaroid; no new page layout.
- [ ] **Step 4: Run vitest + the e2e spec**, and take a Playwright screenshot of the label page (2 photos) at `deviceScaleFactor: 1` to look at it before committing.
- [ ] **Step 5: Commit** `feat(photos): the label page shows the gallery`.

### Task 5: The add page attaches photos to the label by default, with a hero for each side

Decided with the owner (2026-12-01): on a **new label every photo is attached to the label** unless the person picks *Attach to this bottle only* in the right-click menu. *Make hero photo* makes the photo the hero **of whatever it is attached to**: the label's hero for a label photo, the bottle's hero (its first, catalog photo) for a bottle photo. On a new bottle of an existing label every photo is attached to the bottle by default (confirmed by the owner), and the right-click menu changes it. So the default is just `newLabel ? "label" : "bottle"` for every photo.

**Files:**
- Modify: `src/lib/photos/photo-slot-model.ts`, `src/components/photos/photo-slot.tsx` (menu disabled-state and the frame comment), `src/components/catalog/catalog-bottle.tsx` (the save posting block, ~line 375)
- Test: `src/lib/photos/__tests__/photo-slot-model.test.ts`; `e2e/photo-slot.spec.ts` (extend)

**Interfaces:**
- `SlotPhoto` gains `hero?: boolean`: the person asked for this photo to be the hero of its side. Never set by default.
- `addPhoto(list, photo, ctx)`: attach is `"label"` when `ctx.newLabel`, else `"bottle"` (no longer "only when no label photo yet").
- `setAttach(list, id, attach)`: changes one photo's tag only (no demotion of others) and clears its `hero` (a hero belongs to a side).
- `makeHero(list, id)` (the `ctx` argument goes): sets `hero: true` on that photo and clears `hero` on every other photo with the same tag; moves it to the front of the list; does **not** change its tag.
- `labelPhotos(list): SlotPhoto[]` (all label-tagged, list order) replaces `labelPhoto`; `bottlePhotos` unchanged.

- [ ] **Step 1: Write failing tests (model):** `on a new label every added photo is attached to the label`; `on an existing label an added photo is attached to the bottle`; `setAttach to bottle on one new-label photo leaves the others on the label`; `makeHero on a label photo marks it and clears hero on the other label photos but not on bottle photos`; `makeHero on a bottle photo does not change its tag`; `makeHero moves the photo first`; `setAttach clears the photo's hero flag`; `labelPhotos returns every label photo in order`. Rewrite the existing 5A tests that pin one-label-photo and the old `makeHero` (it set the tag for a new label). e2e: `a new label with two photos saves both on the label, the one made hero is the label's hero, and both show in the label page's gallery`; `right-click Attach to this bottle only keeps that photo off the label`; `on a chosen label, Make hero on a label-tagged photo changes the label's hero, and Make hero on a bottle-tagged photo changes the bottle's first photo`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement the model and the menu.** In `photo-slot.tsx`: `makeHero(previous, menuPhoto.id)`; "Make hero photo" is disabled only when that photo is already first of its side and (for a new label) already hero-by-default, i.e. when `makeHero` would change nothing (use a pure `heroWouldChange(list, id)` exported from the model, tested). In `catalog-bottle.tsx`: post each label photo to `/api/expressions/<id>/photo` in list order, sequentially, with `hero=1` only on a photo whose `hero` is true; on a new label the route makes the first posted photo the hero when none is flagged. Bottle photos post as today in list order (the first becomes the catalog/primary photo, so a hero-flagged bottle photo, moved to the front, is that). A failed label photo sets `labelPhoto=failed` as today and the loop continues. Update the 5A "one label photo" comments in the model, slot and page.
- [ ] **Step 4: Run vitest, tsc, eslint, `photo-slot.spec.ts`, `photo-staged.spec.ts`, `data-sheet-bottle.spec.ts`, `housekeeping-photos.spec.ts`** — Expected: PASS (these touch the paths changed in Tasks 2 and 5).
- [ ] **Step 5: Commit** `feat(photos): on a new label photos go to the label by default, with a hero for each side`.

### Task 6: Verify on a real database and write it down

- [ ] **Step 1:** On a throwaway database (not the real `rickhouse`: assert the name first), apply 0060, then run the Task 1-3 integration suites and the e2e specs above; record counts.
- [ ] **Step 2:** Run this consistency query on the scratch DB after the e2e run; expected zero rows: `SELECT e.id FROM expressions e LEFT JOIN expression_photos h ON h.expression_id = e.id AND h.is_hero WHERE e.photo_path IS DISTINCT FROM h.file_path`.
- [ ] **Step 3:** Update this plan's header with what was built, add the memory note, open the PR with the counts, and file an issue "Drop `expressions.photo_*` once iOS reads the gallery" (the later migration of option 3).

## What was built (2026-12-01)

Built as planned, with these differences found while building:

- **The label photo route's default is "the newest photo becomes the hero"** (`hero=0` opts out), not "hero only when the label has none". The phone app's "Replace the label photo" posts to this route with no `hero` field, and would otherwise add a photo that changes nothing it shows. The old photo stays in the gallery rather than being deleted. The add page sends `hero=1` for a photo the person made hero and `hero=0` for the rest.
- **`removeLabelPhotoAction(expressionId, photoId?)`**: the photo id is optional. Without it the hero is removed, which is what the label page's Remove button and the phone API (`DELETE /api/v1/expressions/:id/photo`) have always meant; the next photo becomes the hero.
- **Housekeeping undo** finds the saved photo by its thumbnail anywhere in the gallery, and the label page's "Replace photo" button is now "Add photo".
- **Merge** moves every photo of the merged-away label into the survivor and deletes no file (so no `orphans.labelPhoto`); `merge-fks.test.ts` lists `expression_photos` under MOVED.
- **Pointer writers guard** (`label-photo-writers.test.ts`) and **no deleting a file still in use** (`removeLabelPhoto` returns `orphan: null` when anything else names the path) were added after the plan review.
- Verification: integration suites ran against a throwaway database one file at a time (parallel files collide on one database); the pointer/hero consistency query returns no rows once the Housekeeping seed stopped bypassing the gallery.
