# Bulk editor: Category can be hidden while one category is filtered Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Category can be hidden in the Fields picker only while exactly one category filter is on, and new labels take that category.

**Architecture:** A flag on the Category column and a third argument to `columnsFor` decide when it can hide; a pure `withDefaultCategory` fills a new label's category from the single filter, applied once where the sheet builds its drafts.

**Tech Stack:** Next.js 16, React 19, Tailwind v4, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-21-bulk-editor-category-hide-design.md` (approved 2026-11-21).

## Global Constraints

- Only a **new** label gets the default; an existing label keeps its category; a typed category always wins.
- Derived, never stored: filter changes are reflected immediately.
- Zero or two or more category filters: Category is shown and its picker switch is locked.
- One branch `claude/bulk-editor-category-hide` from fresh `origin/main`, one PR, a commit per task. Verify on a scratch database whose name contains `test`, on a free port; `node -p "require('zod/package.json').version"` must print 4.x (else `npm ci`). The Playwright and DB-backed suites do not run in CI: run them and put the counts in the PR. Known failure on `main`: `bulk-editor.spec.ts:1736`.

## Review Focus

1. Hide Category with one filter, add a second filter: the column returns; remove it: it hides again (Task 2).
2. A typed category on a new row is not overwritten by the default (Task 3).
3. An existing label typed into a new row keeps its own category even when it differs from the filter (Task 3).
4. Bottles-only view: no Category column either way (Task 1).
5. Pasted new labels with one filter are not left "waiting for a category" (Task 3).

---

### Task 1: The rule and the default, as pure logic

**Files:** Modify `src/lib/bulk-editor/sheet.ts` (the `category` column at about line 173, `SheetColumn`, `columnsFor`), `src/lib/bulk-editor/drafts.ts`; Test `src/lib/bulk-editor/__tests__/sheet.test.ts`, `src/lib/bulk-editor/__tests__/drafts.test.ts`.

**Interfaces:**
- Produces: `SheetColumn.hideWithOneCategory?: boolean` (Category has it instead of `always`); `columnsFor(view: SheetView, hidden: ReadonlySet<string>, oneCategory?: boolean): SheetColumn[]` (default `false`): a column with `hideWithOneCategory` follows the `always` rule (shown whatever is hidden, still only in its group's views) unless `oneCategory`, when it follows the hidden set; `withDefaultCategory(draft: DraftRow, defaultCategoryId: number | null): DraftRow`: returns the draft with `categoryId = defaultCategoryId` when `defaultCategoryId !== null && draft.label?.kind === "new" && draft.categoryId === null`, else the same object.

- [ ] **Step 1: Write the failing tests.** `sheet.test.ts`: `columnsFor(both, new Set(["category"]), false)` contains `"category"`; with `true` it does not; `columnsFor(both, new Set(), true)` contains it; `columnsFor({ labels: false, bottles: true }, new Set(), true)` and `(…, new Set(), false)` do not. `drafts.test.ts`: a new label with a null category and default 7 gets 7; an existing label is unchanged; a typed category (3) is kept; default `null` and a draft with no label return the same object.
- [ ] **Step 2: Run them** (`npx vitest run src/lib/bulk-editor`). Expected: FAIL.
- [ ] **Step 3: Implement** the flag, the third argument and `withDefaultCategory` as specified.
- [ ] **Step 4: Run** the same command and `npx tsc --noEmit`. Expected: PASS and no new type errors.
- [ ] **Step 5: Commit** `Bulk editor: the rule for hiding Category, and the new-label default`.

### Task 2: Hide Category in the Fields picker

**Files:** Modify `src/components/bulk-editor/bulk-editor.tsx` (the `columns` memo at about line 564, the `find` state at about line 580, `PICKER_GROUPS` at about line 204, the Fields picker `onChange` at about line 1834), `src/components/bulk/column-picker.tsx`; Create `e2e/bulk-editor-category.spec.ts` (same `beforeAll`/`beforeEach` as `e2e/bulk-editor-full-page.spec.ts`).

**Interfaces:**
- Consumes: Task 1's `columnsFor(…, oneCategory)`.
- Produces: `PickerColumn.lockedNote?: string` (shown in place of "Always" when `locked`); in `BulkEditor`, `oneCategoryId: number | null` = the one id when `find.categoryIds.length === 1`, else `null`.

- [ ] **Step 1: Write the failing test** "Category can be hidden only while exactly one category is filtered": the Category switch in Fields is disabled with a note saying one category filter is needed; click `Filter by category`, pick `Bourbon` (an item button with `aria-pressed`); the switch is enabled; switch it off: no `Category` header; pick a second category (`Scotch Whisky`): the `Category` header is back and the switch disabled; unpick it: the header is gone again (the choice was remembered).
- [ ] **Step 2: Run it** (`E2E_BASE_URL=… npx playwright test e2e/bulk-editor-category.spec.ts --trace off`). Expected: FAIL (the switch is disabled today).
- [ ] **Step 3: Implement.** Move `const [find, setFind]` above `columns`; derive `oneCategoryId`; `columnsFor(view, hidden, oneCategoryId !== null)`; build the picker groups in a `useMemo` from `PICKER_GROUPS`, marking Category `locked: oneCategoryId === null` with the note; in the picker's `onChange`, a locked Category keeps its previous hidden state instead of being derived from the checkboxes.
- [ ] **Step 4: Run it** and `npx tsc --noEmit`, `npx eslint`. Expected: PASS.
- [ ] **Step 5: Commit** `Bulk editor: Category can be hidden while one category is filtered`.

### Task 3: New labels take the filtered category

**Files:** Modify `src/components/bulk-editor/bulk-editor.tsx` (the `allDrafts` memo at about line 703); possibly `src/lib/bulk-editor/paste-rows.ts`; Test `e2e/bulk-editor-category.spec.ts`.

**Interfaces:** Consumes `withDefaultCategory` and `oneCategoryId`.

- [ ] **Step 1: Write the failing tests.** With `Bourbon` filtered: (a) Category hidden, add a new brand and a new label in the empty row with the same keystrokes as the existing spec "a new label under a new brand takes its category" in `e2e/bulk-editor.spec.ts`: the row saves with no "Needs a category", and the label's `category_id` in the database is Bourbon's; (b) Category shown: the new row's Category cell already reads `Bourbon`, and typing a different category in it wins; (c) an existing label from another category typed into a new row keeps its own; (d) with `Bourbon` and `Scotch Whisky` both filtered a new label still says "Needs a category"; (e) pasting `Brand<TAB>Label` for a new label at the empty row with one filter creates the label in that category and the paste notice does not call it waiting.
- [ ] **Step 2: Run them.** Expected: FAIL (a), (b), (e); (c) and (d) guard existing behaviour.
- [ ] **Step 3: Implement.** In the `allDrafts` memo, map each draft through `withDefaultCategory(draft, oneCategoryId)`. If (e) still counts the row as waiting, pass `defaultCategoryId` into `pasteRows`' data and apply `withDefaultCategory` to its `next` before it checks the category.
- [ ] **Step 4: Run** the new spec, then `npx playwright test e2e/bulk-editor.spec.ts` and `npx vitest run`. Expected: only the known `:1736` failure.
- [ ] **Step 5: Commit** `Bulk editor: a new label takes the one category being filtered`.

### Task 4: Verify and open the PR

- [ ] **Step 1:** `npx tsc --noEmit`, `npx eslint src e2e`, `npx vitest run`, both Playwright specs on the scratch database; screenshot the Fields picker locked and unlocked.
- [ ] **Step 2:** Push and open one PR "Bulk editor: Category can be hidden while one category is filtered" listing what ran and what did not.

## Self-review

Rule and picker: Tasks 1 and 2. New-label default, existing label kept, typed wins, two filters, paste: Task 3. Derived-not-stored: the helper is applied in the `allDrafts` memo, not stored (Task 3). Bottles-only view: Task 1.
