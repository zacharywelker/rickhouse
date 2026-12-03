# Bulk editor: half-screen width Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** At about 864px wide the editor shows about two more columns, and the hidden pane's control no longer covers data.

**Architecture:** Three independent CSS and column-definition changes in the existing sheet; no new modules.

**Tech Stack:** Next.js 16, React 19, Tailwind v4, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-01-bulk-editor-half-width-design.md` (approved 2026-12-01).

## Global Constraints

- Above `xl` (1280px) nothing changes: Brand 156, Label 180, full headers. Below it: Brand 128, Label 152. Playwright's default 1280px window is therefore the "wide" case.
- A width the person dragged (`bulk-editor:widths`) always wins over these defaults.
- SB and PS: 46px, header text `SB` and `PS`, `title` and `aria-label` the full name; the Fields picker and every message still use the full label.
- One branch `claude/bulk-editor-half-width` from fresh `origin/main`, one PR, a commit per task. Browser tests run on a scratch database whose name contains `test`, on a free port, with the dev server kept up (it has been ended from outside before); `node -p "require('zod/package.json').version"` must print 4.x (else `npm ci`). Playwright and the DB-backed suites do not run in CI; put the counts in the PR. Known failures on `main`: `bulk-editor.spec.ts` "lines pasted at the empty row", the Fields-picker tests at about lines 348 and 1049, and `bulk-editor-full-page.spec.ts` "the page and the nav run edge to edge".

## Review Focus

1. A dragged Brand or Label width still applies at 864px (Task 2).
2. Label's frozen offset follows Brand's width at both sizes, with no gap or overlap (Task 2).
3. The Fields picker and sort control still say "Single barrel" and "Private selection" (Task 3).
4. The hidden-pane icon never overlaps a data row, with or without a horizontal scrollbar (Task 1).

---

### Task 1: The hidden pane's control is just the icon

**Files:** Modify `src/components/bulk-editor/bulk-editor.tsx` (the "Show the details panel" button, about line 2380); Test `e2e/bulk-editor-full-page.spec.ts`.

- [ ] **Step 1: Write the failing test** in the full-page spec: at 1366×768 hide the pane; the "Show the details panel" button's box is at most 32px wide and 32px tall, and its bottom is above the first data row's top (so it covers no cell).
- [ ] **Step 2: Run it** (`E2E_BASE_URL=… npx playwright test e2e/bulk-editor-full-page.spec.ts -g "icon" --trace off`). Expected: FAIL (the tab is 36 by 96).
- [ ] **Step 3: Implement.** The button becomes `h-6 w-6`, `items-center justify-center`, a full border, a `4px 4px 0` offset shadow in the same colour as the pane's, and a negative top margin so it sits in the band above the headers (the pane's wrapper is `top-3`, the band is 28px tall). Keep `aria-label`, `aria-expanded` and the open/closed/auto visibility classes.
- [ ] **Step 4: Run the test**, the other tests in that spec, and `tsc`/`eslint`. Expected: PASS.
- [ ] **Step 5: Commit** `Bulk editor: the hidden pane's control is just its icon`.

### Task 2: Narrower Brand and Label below 1280px

**Files:** Modify `src/components/bulk-editor/bulk-editor.tsx` (`FROZEN`, `widthStyle`, the Label caption's `minWidth`, the scroll box's `scroll-pl`, the sheet root's class); Test `e2e/bulk-editor-full-page.spec.ts`.

**Interfaces:** Produces CSS variables `--cwd-brand` and `--cwd-name` on the sheet root: `156px` and `180px`, and `128px` and `152px` under `max-xl:`. `FROZEN` and the two places that spell `156px`/`180px` read `var(--cw-<id>, var(--cwd-<id>))`.

- [ ] **Step 1: Write the failing tests.** At 864×900 the Brand and Label header boxes are 128 and 152px wide and Label's left edge equals Brand's right edge; with `bulk-editor:widths` set to `{ "brand": 200 }` Brand is 200 and Label's left follows; at 1280×720 they are 156 and 180.
- [ ] **Step 2: Run them.** Expected: FAIL at 864.
- [ ] **Step 3: Implement** the variables and replace the literals.
- [ ] **Step 4: Run them** plus `bulk-editor.spec.ts` "Brand and Label stay put while the sheet scrolls sideways". Expected: PASS.
- [ ] **Step 5: Commit** `Bulk editor: narrower Brand and Label below 1280px`.

### Task 3: SB and PS

**Files:** Modify `src/lib/bulk-editor/sheet.ts` (`SheetColumn.short?: string`), `src/lib/bulk-editor/fields.ts` (about line 291), `src/components/bulk-editor/bulk-editor.tsx` (the header cell, about line 2228); Test `src/lib/bulk-editor/__tests__/fields.test.ts` or `value-columns.test.ts`, `e2e/bulk-editor.spec.ts`, `e2e/bulk-editor-full-page.spec.ts`.

**Interfaces:** `SheetColumn.short?: string` (the header text when the full label does not fit); the `singleBarrel` and `privateSelection` columns get `short: "SB"` / `"PS"` and `width: 46`.

- [ ] **Step 1: Write the failing tests.** Unit: the two columns have `short` SB and PS, `width` 46 and their full `label`s unchanged. Browser (the full-page spec): their headers read `SB` and `PS`, have `title` and `aria-label` "Single barrel" and "Private selection", are at most 50px wide, and the Fields picker still lists "Single barrel" and "Private selection".
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Header text is `column.short ?? column.label` in both the sortable and plain branches; the `TableHead` gets `title` and `aria-label` when `short` is set.
- [ ] **Step 4: Update the existing specs** that find these columns by header text (`bulk-editor.spec.ts` lookups of `"Single barrel"` and `"Private selection"`) to `SB` and `PS`; do not loosen what they assert.
- [ ] **Step 5: Run** the new tests, the changed lookups and `bulk-editor.spec.ts`. Expected: only the known failures.
- [ ] **Step 6: Commit** `Bulk editor: Single barrel and Private selection are narrow columns (SB, PS)`.

### Task 4: Verify and open the PR

- [ ] **Step 1:** `npx tsc --noEmit`, `npx eslint src e2e`, `npx vitest run`, the bulk editor Playwright specs on the scratch database; screenshots at 864 and 1280 wide.
- [ ] **Step 2:** Push and open one PR "Bulk editor: made for half of a 16-inch screen" with what ran and what did not, including the known failures.

## Self-review

Tab: Task 1. Brand and Label: Task 2 (dragged width and offset in its tests). SB and PS with the full name kept for the picker and screen readers: Task 3. Above 1280px unchanged: Task 2 test at 1280.
