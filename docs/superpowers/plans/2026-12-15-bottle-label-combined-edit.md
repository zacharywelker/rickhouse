# One Data Sheet for Adding and Editing a Bottle and Its Label: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `/bottles/[id]/edit`, `/expressions/[id]/edit` and the Add page one data-sheet page (label first, bottle second) with a bottle tab strip, one photo slot, the fuel gauge, Delete and Change label.

**Architecture:** `CatalogBottle` (`src/components/catalog/catalog-bottle.tsx`) gains an edit mode and small building blocks under `src/components/catalog/sheet/`. `catalogBottleAction` (`src/app/(app)/bottles/add/actions.ts`) is extended so one transaction can save a label alone, a new bottle, or an edited and possibly moved bottle. Photo behaviour is planned by pure functions (`photo-slot-model.ts`) and applied after the save.

**Tech Stack:** Next.js App Router, React, Drizzle + Postgres, Vitest (unit; `*.integration.test.ts` opt-in with `describe.skipIf(!url)`), Playwright e2e against a throwaway DB.

**Spec:** `docs/superpowers/specs/2026-12-14-bottle-label-combined-edit-design.md` (mockup in `docs/superpowers/specs/2026-12-14-bottle-label-combined-edit/`). Read both.

## Global Constraints

- Zone headings ("The Label", "The Bottle"): 28px serif, 3px ink rule above, scope line under. Anything inside a zone: 13px bold heading.
- Save button text is exactly one of: `Save bottle`, `Save label`, `Save label and bottle`, `Move and save bottle`. The collapse button is `Edit label details`, `Collapse label`, or `Save and collapse label`.
- Zone header buttons: `Delete label`, `Edit label details`/`Collapse label` (label); `Delete bottle`, `Change label` (bottle). Delete buttons red outline; the confirmation bar's `Keep it` (or `Close` when blocked) is green.
- Delete bottle copy: "This removes the bottle and its photos and pour log for good. Its tasting notes stay on the label."
- Delete label blocked copy: "This label still has N bottles. Move or delete them first." Otherwise: "Delete this label? This cannot be undone."
- Tab name: pick name, else `Barrel <number>`, else `Batch <batch>`, else `Bottle #<id>`; sub-line store (text before the first comma) and `$<price>`.
- Photo tags: `LABEL`, `BOTTLE`, `HIDDEN`; menu items: `Set as hero photo`, `To bottle`, `To label`, `Hide for this bottle`, `Remove`, `Show again`. No buttons under the photos.
- Works at 864px wide, one column. No popup for label editing.
- Tests never touch a real database: e2e calls `assertThrowawayDatabase()` first (`e2e/support/tournament-field.ts`); integration tests skip without their URL env var.

## Review Focus

- A label with no bottles opened on Edit label: tab strip shows only "+ Add a bottle of this"; no Delete bottle button. (Task 9 test.)
- A bottle with no store, price, pick name, barrel or batch: tab reads `Bottle #<id>` with an empty sub-line, no `$` alone. (Task 1 test.)
- Moving a bottle that has tasting notes, a tournament entry, a vintage of the old label and layout rows pointing at old-label photos: nothing violates a key; the vintage and stale layout rows are cleared. (Tasks 3, 4 tests.)
- A label save that fails validation while the bottle is valid: nothing is saved and the label zone is marked. (Task 4 test.)
- Deleting a label that has bottles is refused with the copy above; deleting the only bottle leaves the label. (Task 10 test.)
- Click another bottle tab with unsaved edits: the three-way prompt appears and Stay changes nothing. (Task 8 test.)

---

### Task 1: Tab title helpers and the label's bottles query

**Files:**
- Create: `src/lib/bottles/tab-title.ts`, `src/lib/bottles/__tests__/tab-title.test.ts`
- Modify: `src/lib/expressions/queries.ts` (next to `labelBottleProofs`, ~line 790)
- Test: `src/lib/expressions/__tests__/label-bottles.integration.test.ts` (copy the harness header from `src/lib/bottles/__tests__/relabel.integration.test.ts`)

**Interfaces:**
- Produces: `type TabBottle = { id: number; pickName: string | null; barrelNumber: string | null; batch: string | null; storeName: string | null; pricePaid: string | null }`; `bottleTabTitle(b: Pick<TabBottle, "id"|"pickName"|"barrelNumber"|"batch">): string`; `bottleTabSub(b: Pick<TabBottle, "storeName"|"pricePaid">): string`; `labelBottles(expressionId: number, ownerId: number): Promise<TabBottle[]>`, newest id first, owner-scoped.

- [ ] **Step 1: Write failing tests** in `tab-title.test.ts`: `bottleTabTitle({id:9,pickName:"K&L Pick",barrelNumber:"6120",batch:"B1"})` is `"K&L Pick"`; with `pickName:null` is `"Barrel 6120"`; with no barrel `"Batch B1"`; with neither `"Bottle #9"`. `bottleTabSub({storeName:"Total Wine, Louisville",pricePaid:"59.99"})` is `"Total Wine · $59.99"`; both null is `""`; price only is `"$59.99"`.
- [ ] **Step 2: Run** `npx vitest run src/lib/bottles/__tests__/tab-title.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `tab-title.ts` to satisfy them.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Write the integration test** `labelBottles returns only this owner's bottles of the label, newest first, with the store's name` (seed two labels, three bottles, a second owner's bottle).
- [ ] **Step 6: Implement `labelBottles`** with a left join to `stores` (store name column per `src/db/schema.ts`); run the integration file with the URL env var its harness reads. Expected: PASS.
- [ ] **Step 7: Commit** `feat(sheet): bottle tab titles and the label's bottles query`.

### Task 2: Open and fill rules for an edited bottle

**Files:**
- Modify: `src/lib/bottles/opened-rules.ts`
- Test: `src/lib/bottles/__tests__/opened-rules.test.ts`

**Interfaces:**
- Produces: `type OpenState = { isOpen: boolean; fillPct: number; status: string; dateOpened: string | null }`; `settleEditedBottleOpen<T extends OpenState>(previous: OpenState, next: T, today: string): T`.

- [ ] **Step 1: Read** `settleNewBottleOpen` (line ~87) and `setBottleOpenAction`/`setFill` in `src/app/(app)/bottles/actions.ts`; the new function must match their rules.
- [ ] **Step 2: Write failing tests** (names are the rules): `opening an owned bottle stamps today and sets status open`; `a fill under 100 opens the bottle`; `unticking Opened reseals to 100 and keeps the date opened`; `a bottle already opened keeps its original date`; `a killed or sold status is never changed by the gauge`.
- [ ] **Step 3: Run** `npx vitest run src/lib/bottles/__tests__/opened-rules.test.ts`. Expected: FAIL on the new tests.
- [ ] **Step 4: Implement** `settleEditedBottleOpen` as a pure function in `opened-rules.ts`.
- [ ] **Step 5: Run.** Expected: PASS. **Commit** `feat(sheet): open and fill rules for an edited bottle`.

### Task 3: Clear stale photo layout when a bottle changes label

**Files:**
- Modify: `src/lib/bottles/relabel.ts`
- Test: `src/lib/bottles/__tests__/relabel.integration.test.ts`

**Interfaces:**
- Produces: `dropStaleLayout(tx: Tx, bottleId: number): Promise<void>` where `Tx` is the transaction type used in `src/lib/expressions/label-photos.ts`. Deletes `bottle_photo_layout` rows of the bottle whose `labelPhotoId` belongs to a label other than the bottle's current `expression_id`, and whose `releaseId` is not the bottle's current `release_id`.

- [ ] **Step 1: Write the failing integration test** `moving a bottle drops layout rows that point at the old label's photos and old vintage, and keeps its own images`.
- [ ] **Step 2: Run it.** Expected: FAIL, function not exported.
- [ ] **Step 3: Implement `dropStaleLayout`.** Also confirm (spec "Not verified"): query `bottle_hero_photo()` for the moved bottle before and after; note the result in the commit message.
- [ ] **Step 4: Run.** Expected: PASS. **Commit** `feat(sheet): clear stale photo layout on relabel`.

### Task 4: One action saves a label, a new bottle, or an edited and moved bottle

**Files:**
- Modify: `src/app/(app)/bottles/add/actions.ts` (`CatalogInput`, `CatalogResult`, `catalogBottleAction`)
- Test: `src/app/(app)/bottles/add/__tests__/catalog-action.integration.test.ts` (create; same harness as the other integration tests)

**Interfaces:**
- Consumes: `settleEditedBottleOpen` (Task 2), `dropStaleLayout` and `movesHistory` (`src/lib/bottles/relabel.ts`), `syncExpressionNames` (`src/lib/other-names-store`), `syncExpressionReleases` (`src/lib/releases-store`), `writeLabel` (`src/lib/expressions/save`).
- Produces: `CatalogInput` gains `bottleId?: number | null` (set = edit that bottle; moving is `expressionId` differing from its current label), `otherNames?: string`, `releases?: string` (written for an existing label when present, as `saveExpressionAction` does), and `bottle: Record<string, FieldValue> | null` (null = save the label only). `CatalogResult` ok branch: `bottleId: number | null`. Existing callers keep working.

- [ ] **Step 1: Write failing tests** (one per name): `saves only the label when bottle is null`; `writes other names and vintages of an existing label`; `updates the bottle and leaves the label's other bottles alone`; `moves tastings and tournament entries when the label changes`; `resets a vintage or label version that belongs to the old label`; `a label that fails validation saves nothing, bottle included`; `refuses a bottle id that is not the owner's`; `an opened bottle gets today's date once and keeps it`.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** In the one transaction: label write (if `label`), names and releases sync (existing label), then insert (no `bottleId`) or `db.with(...movesHistory(user.id,[bottleId],expressionId)).update(bottles)` (with `bottleId`), `settleLabelChoices` and `withBottleSpiritFacts` as the insert does, `settleEditedBottleOpen` against the stored row, and `dropStaleLayout` after a move. Keep the existing error mapping (`progress.stage`).
- [ ] **Step 4: Run** the new file and `npx vitest run src/app/\(app\)/bottles`. Expected: PASS. **Commit** `feat(sheet): catalogBottleAction edits and moves bottles, saves a label alone`.

### Task 5: Photo model for stored photos

**Files:**
- Modify: `src/lib/photos/photo-slot-model.ts`
- Test: `src/lib/photos/__tests__/photo-slot-model.test.ts`

**Interfaces:**
- Produces: `SlotSource` gains `{ kind: "bottleImage"; imageId: number }`; `SlotContext = { newLabel: boolean; editing?: boolean; bottleOpen?: boolean }`; `storedSlotPhotos(label: {id:number;filePath:string;thumbPath:string|null}[], own: {id:number;filePath:string;thumbPath:string|null}[]): SlotPhoto[]` (own first, attach `bottle`; label ones attach `label`); `setAttach(list,id,attach,ctx?)` and `removePhoto(list,id,ctx?)` accept stored photos when `ctx.editing`; and
  `type PhotoPlan = { uploadToLabel: SlotPhoto[]; uploadToBottle: SlotPhoto[]; removeLabelPhotoIds: number[]; deleteBottleImageIds: number[]; labelToBottle: number[]; bottleToLabel: number[]; labelHeroId: number | null; layout: SlotLayout | null }` and `planPhotoSave(original: SlotPhoto[], current: SlotPhoto[], ctx: SlotContext): PhotoPlan`.

- [ ] **Step 1: Write failing tests**: `an unchanged list plans nothing`; `removing a stored label photo plans removeLabelPhotoIds`; `removing a stored bottle image plans deleteBottleImageIds`; `To bottle on a label photo plans labelToBottle, not a removal`; `To label on a bottle image plans bottleToLabel`; `Set as hero with a bottle open changes the layout order, never labelHeroId`; `Set as hero with no bottle open sets labelHeroId`; `hiding a label photo plans a layout with it hidden`; `the add-page rules are unchanged (no ctx.editing: a label photo can only be hidden)`.
- [ ] **Step 2: Run** `npx vitest run src/lib/photos`. Expected: FAIL.
- [ ] **Step 3: Implement** the signatures above. Reuse `layoutFor` for the layout part; existing exports keep their behaviour when `ctx.editing` is falsy.
- [ ] **Step 4: Run.** Expected: PASS, including the existing model tests. **Commit** `feat(sheet): photo model for stored photos and a save plan`.

### Task 6: Photo server actions and applying a plan

**Files:**
- Modify: `src/app/(app)/expressions/photo-actions.ts`
- Create: `src/lib/photos/apply-plan.ts`
- Test: `src/lib/photos/__tests__/apply-plan.test.ts`, `src/app/(app)/expressions/__tests__/photo-move.integration.test.ts`

**Interfaces:**
- Produces: `moveLabelPhotoToBottleAction(bottleId: number, labelPhotoId: number): Promise<ActionResult>` (copies the file with `storeBottleImageBytes` as `copyStored` does, inserts a `bottle_images` row, then `removeLabelPhoto`); `setLabelPhotoFromBottleImageAction(imageId: number, options?: { hero?: boolean; removeFromBottle?: boolean })` (default `hero: true` keeps today's behaviour); `type PhotoDeps` (the routes and actions it calls, injectable); `applyPhotoPlan(plan: PhotoPlan, target: { expressionId: number; bottleId: number | null }, deps?: PhotoDeps): Promise<{ failed: Array<"label" | "bottle" | "order"> }>` running moves, removals, uploads, label hero, then layout, in that order.

- [ ] **Step 1: Write failing tests** `apply-plan.test.ts` with fake deps: `runs moves before removals before uploads before the layout`; `a failed upload is reported and the rest still run`; `an empty plan calls nothing`.
- [ ] **Step 2: Write the integration test** `a label photo moved to the bottle is gone from the label and a bottle image exists; the old file is kept while anything names it`.
- [ ] **Step 3: Run both.** Expected: FAIL.
- [ ] **Step 4: Implement** the two actions and `applyPhotoPlan`. The upload calls are the ones `CatalogBottle.submit` makes today (`/api/expressions/[id]/photo`, `/api/bottles/[id]/images`, `saveBottlePhotoLayoutAction`); move that code into `applyPhotoPlan` and have `submit` call it.
- [ ] **Step 5: Run both and `npx vitest run src/lib/photos`.** Expected: PASS. **Commit** `feat(sheet): move photos between label and bottle, apply a photo plan`.

### Task 7: The photo slot's menu, tags and edit behaviour

**Files:**
- Modify: `src/components/photos/photo-slot.tsx`
- Test: `e2e/combined-sheet.spec.ts` (create; header copied from `e2e/data-sheet-bottle.spec.ts`: `assertThrowawayDatabase()`, `resetDatabase()`, `signIn`)

**Interfaces:**
- Consumes: Task 5 model. Produces: `PhotoSlot` props add `editing?: boolean`, `bottleOpen?: boolean`, `labelReadOnly?: boolean` (a label this bottle is only moving to).

- [ ] **Step 1: Write failing e2e** `right-clicking a label photo offers Set as hero photo, To bottle, Hide for this bottle and Remove` (open `/bottles/1/edit`, label collapsed; `getByRole("menuitem")` names); `thumbnails carry LABEL and BOTTLE tags`; `nothing under the photos is a Make hero button`; `Shift+F10 opens the same menu`.
- [ ] **Step 2: Run** `npx playwright test e2e/combined-sheet.spec.ts -g "photo" --trace off`. Expected: FAIL.
- [ ] **Step 3: Implement** the menu per the spec and the tags on thumbnails; with `labelReadOnly` every label-affecting item is `disabled`.
- [ ] **Step 4: Run.** Expected: PASS. **Commit** `feat(sheet): photo slot menu for stored photos`.

### Task 8: Sheet building blocks

**Files:**
- Create: `src/components/catalog/sheet/zone-head.tsx`, `confirm-bar.tsx`, `bottle-tabs.tsx`, `use-label-search.ts`, `label-search-panel.tsx`
- Modify: `src/components/catalog/catalog-bottle.tsx` (use `useLabelSearch`; behaviour unchanged)
- Modify: `src/app/globals.css` only if no positive-colour token exists (grep `--success|--ok`); add `--ok: light-dark(#1C6B3A, #7FE38D)` if not.
- Test: `e2e/combined-sheet.spec.ts`, existing `e2e/catalog.spec.ts`

**Interfaces:**
- Produces: `ZoneHead({ title: string; scope: React.ReactNode; edited?: boolean; first?: boolean; children?: React.ReactNode })` (children are the action buttons); `ConfirmBar({ message: string; confirmLabel?: string; onConfirm?: () => void; onKeep: () => void; blocked?: boolean })` (blocked: no confirm button, Keep reads `Close`); `BottleTabs({ bottles: TabBottle[]; selected: number | "new" | null; movingHere?: number; addHref: string | null; onSelect: (id: number) => void })` (`role="tablist"`, arrow keys move focus); `useLabelSearch(active: boolean): { query; setQuery; categoryId; setCategoryId; search; searching }` (the state now at `catalog-bottle.tsx:137-160`); `LabelSearchPanel({ onPick: (hit: CatalogHit) => void; allowNew: boolean })`.

- [ ] **Step 1: Write failing e2e** on the add page: `the search still groups results and shows category counts` (reuse `catalog.spec.ts` selectors); a bottle-tab test lands in Task 9.
- [ ] **Step 2: Implement** the components and the hook; replace the inline search state in `CatalogBottle` with the hook.
- [ ] **Step 3: Run** `npx playwright test e2e/catalog.spec.ts e2e/combined-sheet.spec.ts --trace off` and `npx tsc --noEmit` (check the exit code). Expected: PASS, exit 0. **Commit** `feat(sheet): zone heads, confirm bar, bottle tabs, shared label search`.

### Task 9: Edit mode in `CatalogBottle` (bottle edit, label collapsed)

**Files:**
- Modify: `src/components/catalog/catalog-bottle.tsx`, `src/app/(app)/bottles/[id]/edit/page.tsx`
- Test: `e2e/combined-sheet.spec.ts`

**Interfaces:**
- Consumes: Tasks 1, 2, 4, 5, 6, 8. Produces: `CatalogBottle` props `mode?: "add" | "edit"`, `editBottle?: { id: number; values: Record<string, string|number|boolean|null>; life: OpenedLevelValue; ownPhotos: Array<{ id: number; filePath: string; thumbPath: string | null }>; layout: unknown }` (use the shape `getBottle` and the bottle page already load), `bottlesOfLabel?: TabBottle[]`; with `mode="edit"` and `initialLabel` set the label starts collapsed.

- [ ] **Step 1: Write failing e2e**: `Edit bottle opens with the label collapsed and the bottle's tab selected`; `changing the price and pressing Save bottle saves it`; `the fuel gauge and Opened box reflect the bottle and save` (open a sealed bottle, set ½, Save, reload, gauge reads ½ and status Open); `Edit label details opens the label and the button becomes Collapse label`; `editing the label's proof makes the button Save and collapse label, and it saves the label only`; `a failing label save keeps the label open with its error`.
- [ ] **Step 2: Run** `-g "Edit bottle"`. Expected: FAIL.
- [ ] **Step 3: Implement** edit mode: load `phase` as `existing`, seed `bottleValues` from `editBottle`, show `ZoneHead`s, `BottleTabs`, `OpenedLevel`, the Edited pill, Save text per the constraints, `submit` passing `bottleId`; photos via `storedSlotPhotos` + `planPhotoSave` + `applyPhotoPlan`. `/bottles/[id]/edit/page.tsx` renders it in place of `BottleForm` (the collapsed `<details>` goes away); keep `collapseLabelPicker` users working.
- [ ] **Step 4: Run** the spec and `npx playwright test e2e/data-sheet-bottle.spec.ts --trace off`; fix the old spec's selectors that referred to the removed `<details>`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sheet): edit a bottle on the data sheet`.

### Task 10: The open label zone for an existing label, Edit label page, Delete

**Files:**
- Modify: `src/components/catalog/catalog-bottle.tsx`, `src/app/(app)/expressions/[id]/edit/page.tsx`
- Create: `src/components/catalog/sheet/existing-label-sections.tsx` (Other / old names, Vintages with `releaseImpact`, Label approvals)
- Test: `e2e/combined-sheet.spec.ts`; adjust `e2e/expressions.spec.ts`, `e2e/finish-pairs.spec.ts`, `e2e/label-single-barrel.spec.ts` where they use the old label edit page

**Interfaces:**
- Consumes: Tasks 4, 8, 9; existing `expressionOtherNames`, `expressionReleaseList`, `releaseRemovalImpact`, `colasForExpression`, `ColaApprovals`, `otherNamesText`, `releaseRow`, `labelBottleProofs` (all as `expressions/[id]/edit/page.tsx` loads them today). Produces: `CatalogBottle` with `mode="edit"` and no `editBottle` is the Edit label page (label open, no bottle, tabs list the bottles, "Save label"); `ExistingLabelSections` props mirror those loaders' outputs.

- [ ] **Step 1: Write failing e2e**: `Edit label opens the label with no bottle selected and lists its bottles as tabs`; `a label with no bottles shows only "+ Add a bottle of this" and no Delete bottle`; `an older name added here saves with the label`; `Delete label on a label with bottles shows the blocked message and a Close button`; `Delete label on an empty label asks, then deletes`; `Delete bottle asks with the tasting-notes copy, then deletes and the label stays`.
- [ ] **Step 2: Run** `-g "Edit label|Delete"`. Expected: FAIL.
- [ ] **Step 3: Implement** the sections, the label-only save (`bottle: null`), and `ConfirmBar` wiring to `deleteExpressionAction` and `deleteBottleAction` (redirect to `/expressions` and `/bottles/…` as the old buttons do).
- [ ] **Step 4: Run** the spec and the three adjusted old specs. Expected: PASS. **Commit** `feat(sheet): the label page is the same sheet, with delete`.

### Task 11: Change label (moving a bottle)

**Files:**
- Modify: `src/components/catalog/catalog-bottle.tsx`
- Create: `src/components/catalog/sheet/move-banner.tsx`
- Test: `e2e/combined-sheet.spec.ts`

**Interfaces:**
- Consumes: Tasks 4, 8, 9 (`LabelSearchPanel`, `catalogLabelAction(id)`, `loadCatalogLabel`). Produces: a `moving: { label: CatalogLabel; bottles: TabBottle[] } | null` state; while set, the label zone is read-only, the tabs show the target's bottles plus this one (`movingHere`), the version select is `Current name`, Save reads `Move and save bottle`, and `MoveBanner({ from: string; to: string; onUndo: () => void })` shows the spec's text.

- [ ] **Step 1: Write failing e2e**: `Change label opens the search, picking another label shows the move banner and Move and save bottle`; `Undo move restores the original label`; `saving the move: the bottle is on the new label, its tasting note moved with it, the old label still lists its other bottles`; `label photos are read-only while moving`.
- [ ] **Step 2: Run** `-g "Change label"`. Expected: FAIL.
- [ ] **Step 3: Implement** the moving state and the save (`expressionId` = target, `bottleId` = this bottle, `label: null`).
- [ ] **Step 4: Run.** Expected: PASS. **Commit** `feat(sheet): change a bottle's label on the sheet`.

### Task 12: Add flows and the unsaved-changes guard

**Files:**
- Modify: `src/app/(app)/bottles/add/page.tsx`, `src/components/catalog/catalog-bottle.tsx`
- Test: `e2e/combined-sheet.spec.ts`, `e2e/catalog.spec.ts`, `e2e/bulk-editor-popup.spec.ts`

**Interfaces:**
- Consumes: Tasks 1, 8, 9. Produces: the add page passes `bottlesOfLabel` (via `labelBottles`) when a label is chosen, so the strip shows its bottles and a selected `New bottle` tab; a `useUnsavedGuard(dirty: boolean)` behaviour in `CatalogBottle` that intercepts a tab click and shows the three-way prompt (`Save and switch`, `Discard and switch`, `Stay`).

- [ ] **Step 1: Write failing e2e**: `"+ Add a bottle of this" opens the add page with the label collapsed and a New bottle tab`; `saving a new bottle lands on its edit page`; `typing in a bottle then clicking another tab asks; Stay keeps the typing`; `Save and switch saves then switches`; `search-first still recognises brand, spirit and distillery from the typed name` (type `pursuit double oak bourbon`; the new-label row reads `New label: Pursuit Spirits · Double Oak`); `bulk editor popup: editing a bottle and saving reports to the popup` (extend the existing popup spec).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the add-page loader change, the "New bottle" tab and the guard.
- [ ] **Step 4: Run** the three specs. Expected: PASS. **Commit** `feat(sheet): add a bottle of a label from the sheet, guard unsaved edits`.

### Task 13: Close-out

**Files:**
- Modify: `docs/superpowers/specs/2026-12-14-bottle-label-combined-edit-design.md` (add an "As built" note where the build differs), `docs/superpowers/specs/2026-12-14-bottle-label-combined-edit/README.md`
- Test: whole suites

- [ ] **Step 1: Run** `npx tsc --noEmit` (check the exit code), `npx eslint src e2e`, `npx vitest run`. Expected: all pass.
- [ ] **Step 2: Run** the integration files from Tasks 1, 3, 4, 6 against a throwaway database, one file at a time (`--no-file-parallelism`); CI skips these, so paste the pass counts into the PR.
- [ ] **Step 3: Run** the full e2e suite against a throwaway database (`assertThrowawayDatabase()` refuses anything else); the four specs failing on a clean `main` before this work are not this change's to fix, so run `main` first and compare.
- [ ] **Step 4: Check by eye** at 864px and 1100px, light and dark: both edit pages, the add page, the moving state, the photo menu. Take the screenshots the PR will cite.
- [ ] **Step 5: Commit** `docs(sheet): as-built notes`.
