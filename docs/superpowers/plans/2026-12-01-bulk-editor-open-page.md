# Bulk editor: open the selected row's own page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Option+Enter, a pane link and a row-menu item open the selected row's bottle page (or label page) in a new tab.

**Architecture:** A pure `pageFor` decides the page; a menu item and a key handler and a pane link all call it.

**Tech Stack:** Next.js 16, React 19, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-01-bulk-editor-open-page-design.md` (approved 2026-12-01).

## Global Constraints

- New tab, `window.open(href, "_blank", "noopener,noreferrer")`; the pane link is an `<a target="_blank" rel="noopener noreferrer">`.
- A plain Enter (and F2) still starts an edit; only Alt/Option+Enter with no Shift/Ctrl/Meta opens the page, and never while a cell is being edited.
- A new (draft) row has no page: nothing opens, the menu item is dimmed with "Not saved yet", and the pane shows no link.
- One branch `claude/bulk-editor-open-page` from fresh `origin/main`, one PR, a commit per task. Browser tests run on a scratch database whose name contains `test`, on a free port; `node -p "require('zod/package.json').version"` must print 4.x (else `npm ci`). Playwright and the DB-backed suites do not run in CI; put the counts in the PR. Known failure on `main`: `bulk-editor.spec.ts` "lines pasted at the empty row" (about line 1740).

## Review Focus

1. Labels-only view: Option+Enter opens the label page, not a bottle page (Task 2).
2. Option+Enter while editing a cell types or does nothing, and opens no tab (Task 2).
3. Plain Enter on a cell still starts editing (Task 2).
4. A new unsaved row: no tab, dimmed menu item, no pane link (Task 2).

---

### Task 1: The rule and the menu item, as pure logic

**Files:** Create `src/lib/bulk-editor/page-link.ts`; Modify `src/lib/bulk-editor/row-menu.ts`; Test `src/lib/bulk-editor/__tests__/page-link.test.ts`, `src/lib/bulk-editor/__tests__/row-menu.test.ts`.

**Interfaces:**
- Produces: `pageFor(row: SheetRow, view: SheetView): { href: string; label: string } | null`: `null` for a draft; `{ href: "/bottles/<bottle id>", label: "Open bottle page" }` when `row.bottle !== null`; otherwise `{ href: "/expressions/<label id>", label: "Open label page" }`. `MenuItemId` gains `"open"`; `rowMenuItems` returns an `open` item first in group 0 (label from `pageFor`, or "Open page" with `disabled: "Not saved yet"` for a draft).

- [ ] **Step 1: Write the failing tests.** `page-link.test.ts`: a bottle row gives `/bottles/<id>` and "Open bottle page"; a row with `bottle: null` gives `/expressions/<label id>` and "Open label page"; a draft gives `null`. `row-menu.test.ts`: a saved bottle row's first item is `open` labelled "Open bottle page"; a label-only row's is "Open label page"; a draft's `open` item is disabled with "Not saved yet". Reuse the row fixtures in the existing tests.
- [ ] **Step 2: Run them** (`npx vitest run src/lib/bulk-editor`). Expected: FAIL.
- [ ] **Step 3: Implement** as specified.
- [ ] **Step 4: Run** the same, plus `npx tsc --noEmit` and `npx eslint src/lib/bulk-editor`. Expected: PASS.
- [ ] **Step 5: Commit** `Bulk editor: which page a row opens, and the menu item for it`.

### Task 2: Option+Enter, the menu handler and the pane link

**Files:** Modify `src/components/bulk-editor/bulk-editor.tsx`, `src/components/bulk-editor/shortcuts.tsx`; Create `e2e/bulk-editor-open-page.spec.ts` (same `beforeAll`/`beforeEach` as `e2e/bulk-editor-row-menu.spec.ts`).

**Interfaces:** Consumes `pageFor` and the `open` menu item.

- [ ] **Step 1: Write the failing tests** (each waits for the new page with `page.context().waitForEvent("page")`): (a) click a bottle row's cell, press Alt+Enter: a new page opens at `/bottles/<id>` (check the id against the database or the row) and the sheet's URL, scroll and selected cell are unchanged; (b) Labels only view: Alt+Enter opens `/expressions/<label id>`; (c) the Details pane has a link named "Open bottle page" with `target="_blank"` and the right `href`, and "Open label page" in the Labels-only view; (d) the right-click menu's first item opens the same page; (e) a new unsaved row (type a brand into the empty row): Alt+Enter opens no page (assert none within about 500 ms), the menu item is disabled, and the pane has no link; (f) plain Enter still opens the cell's editor; Alt+Enter while an editor is open opens nothing.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** In the cell key handler, before the `Enter`/`F2` branch: if `key === "Enter" && event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey`, `preventDefault`, and open `pageFor(rows[pos.row], view)` if it is not null. Add `open` to `menuHandlers`. Add an `<a>` link (text and `href` from `pageFor(railRow, view)`, hidden when null) to the Details pane's header next to the hide button. Add one sentence to the full text in `shortcuts.tsx` (Option+Enter on a Mac, Alt+Enter elsewhere, opens the row's page in a new tab).
- [ ] **Step 4: Run them** and the existing `bulk-editor-row-menu.spec.ts`, `bulk-editor.spec.ts` and `bulk-editor-category.spec.ts`. Expected: only the known failure.
- [ ] **Step 5: Commit** `Bulk editor: open a row's own page in a new tab`.

### Task 3: Verify and open the PR

- [ ] **Step 1:** `npx tsc --noEmit`, `npx eslint src e2e`, `npx vitest run`, the bulk editor Playwright specs on the scratch database; screenshot the pane header with the link.
- [ ] **Step 2:** Push and open one PR "Bulk editor: open a row's own page in a new tab (#359 item 6)" with what ran and what did not.

## Self-review

Shortcut, pane link and menu item: Task 2; the one rule: Task 1; the unsaved-row, Labels-only, editing and plain-Enter cases: Task 2 tests (e), (b), (f).
