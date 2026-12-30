# Mashbill Styles 2: Inferred Mashbills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A label can say its mashbill was inferred rather than stated, and the bottle page's stripe follows that mark instead of Secret, Generic or Partial.

**Architecture:** `expression_mashbills` gets the same `is_inferred` column `expression_distilleries` has, and the mashbill picker gets the same Stated / Inferred control. The mark travels through the existing link rows (`LinkedRow.inferred`). A caller that omits it, which today is the phone, keeps the stored value. The unused `mashbills.style` column is dropped.

**Tech Stack:** Next.js, TypeScript, Drizzle on Postgres, zod 4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-mashbill-styles-design.md`, section "Inferred mashbills". This plan covers step 2 of "Order of work" only.

## Global Constraints

- Secret, Generic and Partial describe what is public about the recipe. Inferred means the owner worked out that this label uses it. They are independent.
- The mark belongs to the label's link, so it applies to every bottle of the label. No mark on a single bottle.
- An inferred mashbill counts in filters, comparisons and flights as usual.
- Existing links to Secret mashbills that have grains start as inferred. Generic, Partial and recipe-less Secret links do not.
- A row sent without `inferred` keeps the stored value for that mashbill on that label. A row sent with `false` clears it.
- Web forms always send it (`linksPayload` writes `row.inferred === true`), so every loader that fills a web form must load it.
- iOS code is not changed. The API may gain the field.
- Reuse the distillery control, `Inferred`, `TapNote` and the existing stripe. No new colour or component.
- Migrations are hand-written SQL plus a `_journal.json` entry, and each has a hand-run undo script in `drizzle/rollback/`.
- Work in `.claude/worktrees/mashbill-inferred` on `claude/mashbill-inferred`. Never run a test against the database named `rickhouse`; use `rickhouse_mashinfer_test` and print `select current_database()` before the first write.

## Review Focus

1. **Editing a label on the phone.** Its rows carry no `inferred`, so the mark must survive a phone edit that reorders, changes a share, or touches only the distillery list. (Task 1)
2. **Removing a mashbill on the web and adding it back.** The new row starts as Stated on screen and must save as Stated, not pick up the old mark. (Tasks 1 and 2)
3. **Forms that hide the mashbill picker,** such as single malts and spirits that use ingredients, still submit the stored rows. The mark must survive saving them. (Task 2)
4. **An inferred Generic, or a Secret with no recipe,** has no bar to stripe, but the mark must still be visible. (Task 3)
5. **Merging duplicate mashbills** must carry the mark to labels that move, and leave a label that already has the survivor alone. (Task 1)

## Files

| File | Responsibility |
|---|---|
| Create `drizzle/0066_inferred_mashbills.sql`, `drizzle/rollback/0066_inferred_mashbills_down.sql` | Column, starting values, drop of the old style column |
| Modify `src/db/schema.ts`, `src/lib/expressions/{save,queries,form-data,schema}.ts`, `src/app/api/v1/expressions/[id]/route.ts`, `src/lib/housekeeping/merge-reference.ts`, `src/app/(app)/housekeeping/missing-link-actions.ts` | Storing, keeping and loading the mark |
| Modify `src/components/expressions/{ordered-picker,label-link-pickers}.tsx`, `src/lib/expressions/links.ts` | The control |
| Modify `src/lib/field-guide/model.ts`, `src/components/field-guide/composition.tsx`, `src/lib/expressions/catalog.ts`, `src/components/catalog/sheet/chosen-label.tsx` | Showing it |
| Modify `src/lib/admin/registry.ts`, `src/components/admin/grain-editor.tsx`, `src/components/admin/popups/mashbill-dialog.tsx`, comments in `src/lib/{mashbills,admin/schemas}.ts` and `src/db/schema.ts` | Wording that calls a secret recipe "inferred" |

---

### Task 1: Store and keep the mark

**Files:** the migration and undo script; `schema.ts` (`expressionMashbills`); `save.ts` (`replaceLinks`, `insertLinks`); `queries.ts` (`expressionLinks` and `linksFor`); `form-data.ts` (`loadLinks`); `schema.ts:219` comment in `src/lib/expressions`; the API route's `links.mashbills`; `merge-reference.ts:250`; `missing-link-actions.ts:68,153`. Tests: create `src/lib/expressions/__tests__/inferred-mashbills.integration.test.ts` and `src/lib/expressions/__tests__/inferred-mashbills-migration.integration.test.ts`; extend `merge-reference.integration.test.ts` and `missing-link-actions.test.ts`.

**Interfaces, produced:**
- `expressionMashbills.isInferred` (`is_inferred boolean not null default false`).
- `LinkedMashbill.inferred: boolean` from `expressionLinks`; `LinkedRow.inferred` set on mashbill rows from `loadLinks` and `linksFor`.
- API: `GET /api/v1/expressions/:id` returns `inferred` on each `links.mashbills` row; `PATCH` accepts it there and treats absence as "keep".

- [ ] **Step 1: Check the number is free** on `origin/main` (`drizzle/0066*`). Use the next one if not.
- [ ] **Step 2: Write the failing migration test,** modelled on `src/lib/mashbill-styles/__tests__/migration.integration.test.ts` (create its temporary folder in `beforeAll`, not at collection). From 0065, with two accounts, a label linked to each kind, then 0066 through Drizzle's own `migrate` with the full folder:
  - Secret with grains: inferred. Secret without grains, Generic, Partial with grains, plain recipe: not inferred.
  - `mashbills.style` no longer exists; `style_family`, `style_level` and `style_picked` values are unchanged.
  - The undo script then runs, leaving no `is_inferred` and a nullable `style` column, and a new account still gets its five Generic mashbills.
- [ ] **Step 3: Write the failing save tests,** through `patchLabel` and `writeLabel`, each on a label with two mashbills, the first inferred:
  - Rows without `inferred`, reordered and with a new share: the first keeps the mark, the second stays unmarked.
  - `inferred: false` clears it; `inferred: true` sets it.
  - A mashbill removed in one save and added in a later one without `inferred` is not inferred.
  - `replaceLinks` with only the distillery list changed keeps the mark.
  - A new label saved with an omitted `inferred` stores false.
  - `loadLinks` returns the mark, and saving exactly `linksPayload(loaded)` changes nothing.
  - Another account's label with the same mashbill kind is unchanged.
- [ ] **Step 4: Write the failing merge and Housekeeping tests.** Merging mashbills: a label that moves keeps its mark, and one that already had the survivor keeps the survivor's own value. `acceptSuggestionAction` for a mashbill links it with `inferred: true`, as it does for a distillery (the function's own comment already says "as an inferred link"). `saveLinkChoiceAction` keeps a mashbill row's `inferred`.
- [ ] **Step 5: Run them.** Expected: FAIL for the missing column and field.
- [ ] **Step 6: Write the migration:** add the column; set it true where the linked mashbill `is_secret` and has at least one row in `mashbill_grains`; drop `mashbills.style`. Undo: drop the column and add back `style citext`, noting that its old values are not restored and that nothing reads them.
- [ ] **Step 7: Implement.** In `replaceLinks`, read the label's `(mashbill_id, is_inferred)` before the delete, and fill `inferred` only on mashbill rows where it is `undefined`. `insertLinks` stores `row.inferred === true`. Leave `linksPayload` as it is: it is what makes a web removal and re-add save as Stated.
- [ ] **Step 8: Run** the new and extended suites, `src/lib/expressions`, `src/lib/bulk-editor` and `src/app/api/v1/expressions`. The Housekeeping suites need a database named `rickhouse_housekeeping_test` with users `admin` and `member` and seeded categories, on a disposable server, with `--no-file-parallelism`; 6 failures in `missing-reference` are known on `main`. Expected otherwise: PASS, 0 skipped.
- [ ] **Step 9: Commit** `feat: record whether a label's mashbill was inferred`.

---

### Task 2: The control

**Files:** `ordered-picker.tsx:230-275,403-430`, `label-link-pickers.tsx:173-195`, `src/lib/expressions/links.ts` (`LINK_KINDS.mashbills.inferable`). Tests: `src/lib/expressions/__tests__/links.test.ts`, `src/lib/bulk-editor/__tests__/links.test.ts`, `e2e/data-sheet-tables.spec.ts`.

**Interfaces:**
- Consumes: `LinkedRow.inferred` on mashbill rows (Task 1).
- Produces: `OrderedPicker` renders the source control and the distillery choice together when both are given; `table` gains an optional `source?: string` heading for that extra column.

- [ ] **Step 1: Write the failing browser tests** in `data-sheet-tables.spec.ts`:
  - On a bourbon with one distillery and one mashbill, the mashbill table has the headings Recipe, Made by and Source. "Source of 78% Corn · 10% Rye · 12% Malted Barley" starts on Stated. Choosing Inferred, saving and reopening shows Inferred, in both the sheet and the older look (its checkbox reads "Inferred").
  - With two distilleries, the "Distillery of" choice and the source control are both there and both save.
  - Removing the inferred mashbill and adding it back shows Stated, and saves as Stated.
  - A single malt whose link is marked inferred in the database keeps the mark after an unrelated edit is saved through the form.
- [ ] **Step 2: Write the failing unit test:** changing only `inferred` on a mashbill row in the bulk editor produces a save body whose mashbill row carries it.
- [ ] **Step 3: Implement.** Pass `inferable` to the mashbill `OrderedPicker` and, for the sheet, `table: { name: "Recipe", third: "Made by", source: "Source", add: "+ Add mashbill" }`. Distilleries keep their three columns. The older look already renders both controls. The description gains the sentence: "Mark one Inferred when you worked out the recipe yourself."
- [ ] **Step 4: Run** the unit tests, then `data-sheet-tables`, `data-sheet-polish`, `combined-sheet`, `housekeeping-links` and `finish-pairs` against a production build. Look at the mashbill table at 1280px and 390px wide with two distilleries, which is its widest case: nothing may be cut off or overlap.
- [ ] **Step 5: Commit** `feat: mark a label's mashbill as stated or inferred`.

---

### Task 3: Showing it

**Files:** `field-guide/model.ts:86-89`, `composition.tsx` (`GrainRecipe`), `catalog.ts:22,59`, `chosen-label.tsx:63,113`, and the wording files. Tests: `guide.test.tsx:140`, `model.test.ts:131`, the test that covers `chosen-label` or a new one beside it, `e2e/field-guide.spec.ts`.

**Interfaces:**
- Consumes: `LinkedMashbill.inferred`.
- Produces: `isInferredRecipe` is deleted; `CatalogLabel.mashbills: Array<{ name: string; inferred: boolean }>`.

- [ ] **Step 1: Write the failing tests.** `GrainRecipe`:
  - `inferred: true` on a plain recipe: one striped bar and one note, "Mashbill identified from outside the label".
  - Secret, Generic or Partial with `inferred: false`: no stripe and no note.
  - `inferred: true` with no grains: no bar, and the word "Inferred" as one quiet line carrying the same note.
  - The chosen label on Add bottle wraps an inferred mashbill in `Inferred`, as it does a distillery.
- [ ] **Step 2: Write the failing browser test** in `field-guide.spec.ts`: marking the seeded blend's 78/10/12 inferred through its label form stripes only that bar, on both the label and the bottle page.
- [ ] **Step 3: Implement.** `mashbillHoverKey` stays as it is: it is about what is disclosed.
- [ ] **Step 4: Reword** so that "inferred" is only ever the label's mark:

| Where | New text |
|---|---|
| Secret help, `registry.ts` | The distillery does not publish it. Any recipe below is an estimate. |
| Mashbills description, `registry.ts` | …A distillery that keeps its recipe secret is entered under a reference name, with an estimated recipe if you have one.… |
| Popup hint, `mashbill-dialog.tsx` | A secret recipe. Give it a reference name; its ingredients can stay empty until you have an estimate. |
| Empty ingredients, `grain-editor.tsx` | No ingredients yet. A secret mashbill can stay empty until you have an estimate; a Generic mashbill has no recipe at all. |

  Update the nearby code comments the same way. `git grep -niE "infer" -- src | grep -iE "recipe|mashbill"` then shows only the label's mark.
- [ ] **Step 5: Run** `npx vitest run src/components src/lib/field-guide src/lib/expressions` and the specs `field-guide`, `field-guide-layout`, `mashbill-popup` and `admin`. Look at a bottle page with a striped and an unstriped recipe side by side.
- [ ] **Step 6: Commit** `feat: stripe a recipe only when the label marks it inferred`.

---

### Task 4: Whole-branch check and pull request

- [ ] **Step 1: Run everything:** typecheck, lint, the full vitest with and without a database, a production build, `npm run build:scripts` with `node dist/migrate.mjs`, and every spec named above plus `tournaments`, `housekeeping-duplicates` and `mashbill-popup`. Known failures on `main`: `catalog.spec` (5), `entities.spec` (1), `missing-reference` (6), `release-remove`, `absinthe-flavor`.
- [ ] **Step 2: Mutation check,** restoring after each: store false for an omitted `inferred`; drop the column from the merge's insert; drop the mark from `loadLinks`; stripe on `isSecret` again. Each must fail a test.
- [ ] **Step 3: Phone check without a phone.** Send the exact body `ios/Rickhouse/EditDrafts.swift` builds in `patch()` (three lists, no `inferred` on mashbills) to the PATCH route for a label with an inferred mashbill, and confirm the mark is still there.
- [ ] **Step 4: Open the pull request** when the owner asks. Say which existing labels lose their stripe, that the old `style` column is gone, and that going back past this release needs the undo script.
