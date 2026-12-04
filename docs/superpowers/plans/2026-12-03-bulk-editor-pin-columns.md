# Bulk editor: pin columns (first piece of #359 item 11) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any column can be pinned from a right-click menu on its header and then stays on screen, right after Label, while the sheet scrolls sideways; pins are remembered per view.

**Architecture:** A pure layout module decides the order, the pins and the limit; a small hook saves one layout per view in `localStorage`; `columnsFor`'s result is arranged by it; pinned columns are held with CSS (a fixed width each, each `left` the sum of the widths before it, as Brand and Label are); a header context menu changes the layout. Drag reordering is a second plan, built on this store.

**Tech Stack:** Next.js 16, React 19, Tailwind v4, Radix context menu (already used for rows), vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-03-bulk-editor-pin-reorder-design.md` (approved 2026-12-03).

## Global Constraints

- Brand and Label stay frozen first; pinned columns follow, in the order pinned. A unit is a column's `with ?? id`: Age's Y, M and D, and any `with` column, pin and move together.
- The frozen area (Brand, Label and the pinned columns) may use at most **half the sheet's width**. A pinned unit that does not fit is not held (it scrolls as an unpinned one) but stays remembered.
- A pinned column's width is its own `column.width`, else **120px**, and the existing drag-to-resize (`--cw-<id>`) still applies.
- Layout is saved in this browser per view: `bulk-editor:layout:both`, `:labels`, `:bottles`. The hidden-columns and widths settings stay global and untouched.
- Columns not currently shown (hidden, out of category scope, not in this view) keep their remembered slot and pin.
- Desktop only (from `md` up). Below `md` nothing is held and nothing changes.
- Nothing about unpinned reordering or dragging is built here.
- One branch `claude/bulk-editor-pin-columns`, one PR, a commit per task. Browser tests run on a scratch database whose name contains `test`, on a free port, with the dev server kept up by a restart-if-down loop (it has been ended from outside many times); `node -p "require('zod/package.json').version"` must print 4.x (else `npm ci`). Playwright and the DB-backed suites do not run in CI; put the counts in the PR. Known failures on `main`: `bulk-editor.spec.ts` "lines pasted at the empty row", the Fields-picker tests at about lines 348 and 1049, `bulk-editor-full-page.spec.ts` "the page and the nav run edge to edge", and an order-dependent failure of "a pasted value that breaks a rule" that passes alone.

## Review Focus

1. A pinned column's header, cells and the Label caption stay aligned while the sheet scrolls sideways, at 864 and 1366px (Task 2).
2. A window narrower than the pinned width allows holds only the pins that fit, and the rest are not lost (Task 2).
3. A pinned column hidden in Fields comes back still pinned and in its slot (Tasks 1 and 3).
4. Pins differ per view, and survive a reload (Task 3).
5. The keyboard cursor goes through the new order: ArrowRight from Label lands on the first pinned column (Task 2).

---

### Task 1: The layout rules, as pure logic

**Files:** Create `src/lib/bulk-editor/layout.ts`; Test `src/lib/bulk-editor/__tests__/layout.test.ts`.

**Interfaces:** Produces, all exported:
- `type ViewKey = "both" | "labels" | "bottles"`; `viewKey(view: SheetView): ViewKey` (both when both are on; otherwise the one that is).
- `type Layout = { order: string[]; pinned: string[] }` (unit ids; `order` is the order of units, including pinned ones' old slots, so an unpinned column returns to it); `const EMPTY_LAYOUT: Layout`; `parseLayout(raw: unknown): Layout` (defensive: ignores anything that is not arrays of strings).
- `const PINNED_DEFAULT_WIDTH = 120`; `unitOf(column: SheetColumn): string` (`column.with ?? column.id`); `pinnedWidth(column: SheetColumn, dragged: Readonly<Record<string, number>>): number` (dragged, else `column.width`, else 120).
- `arrange(columns: ReadonlyArray<SheetColumn>, layout: Layout, budget: number, widthOf: (column: SheetColumn) => number): { columns: SheetColumn[]; held: string[] }`: identity columns first in their given order; then the pinned units present in `layout.pinned` order, taking each while the running width stays within `budget` and stopping at the first that does not fit; then every other unit in `layout.order`; a unit with no remembered slot goes right after its default predecessor (the unit before it in `columns`), else first. A unit's columns stay together, in their given order. `held` is the ids of the columns placed in the pinned area, in order.
- `pinUnit`, `unpinUnit`, `unpinAll`, `resetLayout`, `moveUnit(layout: Layout, columns: ReadonlyArray<SheetColumn>, unit: string, delta: -1 | 1): Layout` (swaps with the neighbouring shown unit in the same area, leaving hidden units where they are), each returning a new `Layout`; `pinProblem(columns, layout, unit, budget, widthOf): string | null` (null when it can be pinned, else the reason: "Pinned columns can use at most half the sheet", "Already pinned", or "Brand and Label are always pinned").

- [ ] **Step 1: Write the failing tests** in `layout.test.ts`, with a small helper that builds columns (`{ id, group, with?, width? }` cast to `SheetColumn`). Assert: `viewKey`; `parseLayout` ignores junk and keeps good ids; `arrange` with an empty layout returns the input order and no held; pinning `c` then `a` holds `c` before `a` right after the identity columns and leaves the others in order; the budget stops at the first pinned unit that does not fit, which then appears among the unpinned at its remembered slot; a unit with `with` moves and pins as one; a unit absent from `columns` keeps its slot in `layout.order` and reappears there; a column with no remembered slot goes after its default predecessor; `unpinUnit` returns the unit to its old slot; `moveUnit` swaps within the pinned area and within the unpinned area and never across; `pinProblem` returns each reason.
- [ ] **Step 2: Run them** (`npx vitest run src/lib/bulk-editor/__tests__/layout.test.ts`). Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `layout.ts` as specified.
- [ ] **Step 4: Run them**, plus `npx tsc --noEmit` and `npx eslint src/lib/bulk-editor`. Expected: PASS.
- [ ] **Step 5: Commit** `Bulk editor: the rules for pinning and ordering columns`.

### Task 2: Pinned columns are held on screen

**Files:** Create `src/components/bulk/use-column-layout.ts`; Modify `src/components/bulk-editor/bulk-editor.tsx` (the `columns` memo at about line 587, `frozenProps` at about 239 and its two header uses and the row use at about 448, the `SheetRowView` props, `runs` and the caption row at about 2105 to 2210, the scroll box's `scroll-pl` class, the `--cwd-*` root variables); Test `e2e/bulk-editor-pin.spec.ts` (new; same `beforeAll`/`beforeEach` as `e2e/bulk-editor-open-page.spec.ts`).

**Interfaces:**
- Produces: `useColumnLayout(view: SheetView): { layout: Layout; setLayout: (next: Layout) => void }` (loads `bulk-editor:layout:<viewKey>` after hydration and again when the view changes; saves on every change; storage failure is ignored); `frozenProps(column: SheetColumn, header: boolean, held: Readonly<Record<string, string>>)` where `held` maps a pinned column id to its CSS `left`; the sheet root exposes `--frozen-w` (the held width in CSS) for the scroll padding.
- Consumes: Task 1's `arrange`, `pinnedWidth`, `unitOf`.

- [ ] **Step 1: Write the failing tests** in `e2e/bulk-editor-pin.spec.ts`, each setting `bulk-editor:layout:both` through `localStorage` and reloading: (a) at 1366px wide with `{ order: [], pinned: ["proof"] }`, scroll the sheet to the far right: the Proof header and its cells are still at the left, directly after Label (their left edge equals Label's right edge) and the Label caption cell and a "Pinned" caption sit above them; (b) the cells of the pinned column line up with its header (same left and width) before and after scrolling; (c) ArrowRight from the first row's Label cell lands on the pinned column's cell; (d) at 864px with `pinned: ["proof", "abv"]` only the first is held (the second scrolls away) and the layout in storage still lists both; at 1366px both are held; (e) with no stored layout nothing changes: Brand and Label are the only held columns.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Add the hook; arrange `columnsFor`'s result with `arrange`, the budget being half the scroll box's measured width minus Brand's and Label's drawn widths (infinite until measured) and `widthOf` being `pinnedWidth(column, widths)`; give a pinned column the width `var(--cw-<id>, <width>px)` and a `left` of Brand's width plus Label's plus the widths before it (as CSS `calc` of the same variables), the sticky and background classes the frozen cells use, and a right edge on the last pinned one like Label's; `runs` skip pinned columns; add a "Pinned" caption cell spanning them and sticky at the right left offset; make the scroll box's left scroll padding `var(--frozen-w)` and set that variable on the root to the Brand, Label and pinned widths. Rows receive the `held` map as a prop.
- [ ] **Step 4: Run them**, and `bulk-editor.spec.ts` "Brand and Label stay put while the sheet scrolls sideways", `bulk-editor-full-page.spec.ts`, `tsc` and `eslint`. Expected: PASS apart from the known failures.
- [ ] **Step 5: Commit** `Bulk editor: pinned columns stay on screen while the sheet scrolls`.

### Task 3: Pin and unpin from the header's right-click menu

**Files:** Create `src/lib/bulk-editor/column-menu.ts` and `src/components/bulk-editor/column-menu.tsx`; Modify `src/components/bulk-editor/bulk-editor.tsx` (a `data-col` on each header cell, a context menu around `TableHeader`, the key handler); Test `src/lib/bulk-editor/__tests__/column-menu.test.ts`, `e2e/bulk-editor-pin.spec.ts`.

**Interfaces:**
- Produces: `columnMenuItems(column: SheetColumn, layout: Layout, problem: string | null): ColumnMenuItem[]` with `type ColumnMenuId = "pin" | "unpin" | "moveLeft" | "moveRight" | "unpinAll" | "reset"` and `ColumnMenuItem = { id: ColumnMenuId; label: string; disabled?: string }`: Pin column or Unpin column (not both, by whether the unit is pinned; Pin carries `problem` as its disabled reason), Move left and Move right (disabled at the ends of the area, with the reason), Unpin all columns (disabled when nothing is pinned), Reset column order; none for Brand and Label (it returns an empty list, and the menu does not open for them). `ColumnMenuContent({ items, handlers, onCloseAutoFocus })` renders like `RowMenuContent`.
- Consumes: Task 1's `pinUnit`, `unpinUnit`, `unpinAll`, `resetLayout`, `moveUnit`, `pinProblem`; Task 2's `setLayout`.

- [ ] **Step 1: Write the failing tests.** Unit (`column-menu.test.ts`): the items for an unpinned column, a pinned column, one at the end of its area, a column with a pin problem (Pin dimmed with its reason), nothing pinned (Unpin all dimmed), and Brand (empty). Browser: right-clicking the Proof header opens a menu whose first item is "Pin column"; choosing it holds Proof after Label, the menu then says "Unpin column", and a reload keeps it; "Unpin column" releases it; at 864px a second pin is dimmed with "Pinned columns can use at most half the sheet"; the pin is per view (pin in Both, then switch to Labels only and back: pinned only in Both); hiding the pinned column in Fields and showing it again leaves it pinned in its slot; "Unpin all columns" and "Reset column order" clear them; Alt+F10 with a cell selected opens the menu for that cell's column; right-clicking Brand opens no app menu.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Wrap `TableHeader` in its own `ContextMenu` whose trigger reads the clicked header's `data-col`; handlers call the layout operations and `setLayout`; Alt+F10 in the cell key handler dispatches a `contextmenu` MouseEvent on the active column's header (`#bulk-editor-col-<id>`), which the Radix trigger handles like a right-click; the browser's own menu stays on Brand and Label.
- [ ] **Step 4: Run them**, the existing `bulk-editor-row-menu.spec.ts` (the row menu must be unchanged), `tsc` and `eslint`. Expected: PASS.
- [ ] **Step 5: Commit** `Bulk editor: pin and unpin a column from its header's menu`.

### Task 4: Verify and open the PR

- [ ] **Step 1:** `npx tsc --noEmit`, `npx eslint src e2e`, `npx vitest run`, all the bulk editor Playwright specs on the scratch database; screenshots at 864 and 1366 wide with columns pinned, and of the header menu.
- [ ] **Step 2:** Push and open one PR "Bulk editor: pin columns (#359 item 11, part 1)" with what ran and what did not, and say drag reordering follows in a second plan.

## Self-review

Pin, unpin, unpin all, reset, move left and right: Task 3 (rules in Task 1). Held columns, the limit, the Pinned caption, the scroll padding: Task 2. Per view and remembered: Tasks 2 and 3. Linked columns and columns that come and go: Task 1 tests, Task 3 browser test. Desktop only: nothing is held below `md` (Task 2 builds on the `md:` classes frozen cells already use). Drag and the snap rule: the next plan, by design.
