# Bulk editor: drag a column header to reorder (second piece of #359 item 11) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dragging a column header moves that column (with its linked columns) within its own area: a pinned column among the pinned ones, an unpinned column among the unpinned ones, and an unpinned column dragged into the pinned area snaps to the first unpinned slot without being pinned.

**Architecture:** Two pure functions in `layout.ts` turn a pointer position into a slot and a slot into a new `Layout` (so the snap is just clamping). A small gesture module owns the pointer listeners and the geometry (header rectangles, a drop line, edge scrolling). The sheet starts it from a header's `pointerdown`, draws the drop line, and applies the result through the existing `applyLayout`, which already keeps the cursor on its column and saves per view.

**Tech Stack:** Next.js 16, React 19, pointer events (no drag library; the resize handle works the same way), vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-03-bulk-editor-pin-reorder-design.md` (approved 2026-12-03). **Builds on:** PR #465 (pin columns: `layout.ts`, `useColumnLayout`, the header menu, `applyLayout`). Branch from `claude/bulk-editor-pin-columns`; if #465 has merged, rebase onto `origin/main` first.

## Global Constraints

- A unit is a column's `with ?? id`; Age's Y, M and D and any `with` column move as one.
- A pinned column reorders only among the pinned (held) ones; an unpinned column only among the unpinned ones. Dragging an unpinned column into the pinned area puts it at the **first unpinned slot**; dragging a pinned column past the pinned area puts it at the **last pinned slot**. A drag never pins or unpins.
- Brand and Label cannot be dragged and nothing can be dropped before or between them.
- A drag begins only after the pointer moves **5px**; a press that does not move is the header's normal click (sorting) and the resize edge keeps working. After a drag the header's click is swallowed once.
- Hidden or not-shown units keep their remembered slot (as `moveUnit` does); a drop changes only the order of the shown units of that area.
- Desktop only (from `md` up). Escape during a drag cancels it. Nothing changes if the pointer is released where the order would not change.
- The layout is saved per view through `setLayout` as in #465; no new storage key.
- Dragging an unpinned column near the left or right edge of the scroll box scrolls the sheet; the scrolling stops on release, cancel or leaving the window.
- One branch `claude/bulk-editor-drag-reorder`, one PR (base `claude/bulk-editor-pin-columns` until #465 merges), a commit per task. Browser tests run on a scratch database whose name contains `test`, on a free port, with the dev server kept up by a restart-if-down loop; `node -p "require('zod/package.json').version"` must print 4.x (else `npm ci`). Playwright and the DB-backed suites do not run in CI; put the counts in the PR. Known failures on `main`: `bulk-editor.spec.ts` "lines pasted at the empty row", the Fields-picker tests at about lines 348 and 1049, `bulk-editor-full-page.spec.ts` "the page and the nav run edge to edge"; "a pasted value that breaks a rule", "a pasted name that is a complete store name" and "an entered age locks the statement" fail in a full run but pass alone.
- Do not add re-renders to the sheet on load: #465 found that an extra render in the first moments dropped a Sort choice. The gesture holds its state in a ref and listeners, and re-renders only while a drag is live.

## Review Focus

1. A release over something that is not a header (the toolbar, outside the window) ends the drag cleanly with no change, and the listeners are gone (Task 2).
2. A drop with hidden units in the area keeps the hidden units' slots and the shown order is what the person saw (Task 1).
3. A pinned unit that did not fit the budget (drawn among the unpinned) is dragged as an unpinned one without losing its pin (Task 1).
4. The swallowed click after a drag does not swallow the next real click (Task 2).
5. Edge-scrolling stops when the drag ends by any route (Task 2).

---

### Task 1: The drop rules, as pure logic

**Files:** Modify `src/lib/bulk-editor/layout.ts`; Test `src/lib/bulk-editor/__tests__/layout.test.ts`.

**Interfaces:** Produces, exported from `layout.ts`:
- `dropSlot(x: number, spans: ReadonlyArray<{ left: number; right: number }>, from: number): number`: `spans` are the on-screen horizontal extents of the units of one area in order, `from` the dragged unit's index in them; returns the index the unit will have after the move (0 to `spans.length - 1`): the number of **other** spans whose midpoint is left of `x`. A pointer left of everything gives 0, right of everything gives `spans.length - 1`.
- `placeUnit(layout: Layout, columns: ReadonlyArray<SheetColumn>, unit: string, slot: number, held: ReadonlyArray<string>): Layout`: `held` is the column ids `arrange` returned as held. The unit's area is the held units if the unit is held, else every shown unit that is not held. Moves the unit to index `slot` among the shown units of that area (clamped), leaving units not shown where they are in `order`; for a held unit it reorders `layout.pinned`, otherwise `layout.order`; the other list is returned untouched. Returns the same `layout` object when nothing would change.
- Consumes: `unitOf`, the existing `settled` behaviour (a unit with no remembered slot is placed as `arrange` places it).

- [ ] **Step 1: Write the failing tests** in `layout.test.ts` (same column helper): `dropSlot` with spans 0-100, 100-200, 200-300: pointer at 20 from index 2 gives 0; from index 0 the other midpoints are 150 and 250, so a pointer at 150 gives 0, at 160 gives 1 and at 999 gives 2; `placeUnit` moving `c` to slot 0 of `a b c d` gives order `c a b d`; to the last slot; to its own slot returns the identical object; with a hidden `x` remembered between `b` and `c` and `d` moved to slot 1 the order is `a d b x c` (hidden units keep their relative place: state the expected array); a held unit reorders `pinned` only and leaves `order` untouched, and cannot leave the held area (slot beyond the end clamps to the last pinned slot); an unpinned unit dragged to slot 0 stays after every held unit (it is never put into `pinned`); a linked unit (`y`, `m`, `d`) moves as one; a pinned unit that is not held moves among the unpinned and stays in `pinned`.
- [ ] **Step 2: Run them** (`npx vitest run src/lib/bulk-editor/__tests__/layout.test.ts`). Expected: FAIL (functions missing).
- [ ] **Step 3: Implement** `dropSlot` and `placeUnit` in `layout.ts` as specified, reusing `unitsOf` and `settled`.
- [ ] **Step 4: Run them**, plus `npx tsc --noEmit` and `npx eslint src/lib/bulk-editor`. Expected: PASS.
- [ ] **Step 5: Commit** `Bulk editor: the rules for dropping a dragged column`.

### Task 2: Drag a header

**Files:** Create `src/components/bulk-editor/column-drag.ts`; Modify `src/components/bulk-editor/bulk-editor.tsx` (the last header row's `TableHead` gets `onPointerDown`, `select-none`, a dragged look; the drop line; the `applyLayout` call; `ShortcutsButton` text via `shortcuts.tsx`); Test `e2e/bulk-editor-drag.spec.ts` (new; same `beforeAll`/`beforeEach` and helpers as `e2e/bulk-editor-pin.spec.ts`).

**Interfaces:**
- Produces: `startColumnDrag(event: React.PointerEvent<HTMLElement>, options: { unit: string; held: boolean; spansFor: () => Array<{ unit: string; left: number; right: number }>; box: HTMLElement; frozenRight: () => number; onLive: (state: { unit: string; slot: number; lineX: number } | null) => void; onDrop: (unit: string, slot: number) => void }): void`. `spansFor` returns, for the dragged unit's own area (held units, or the shown non-held units), one span per unit in order, measured from the header cells on screen. The function registers `pointermove`, `pointerup`, `pointercancel` and `keydown` (Escape) on `window`; nothing happens until the pointer has moved 5px; then it reports `onLive` with the slot from `dropSlot` and the x of the drop line (the left edge of the span now at that slot, or the right edge of the last); on release it calls `onDrop` if the slot differs from the unit's own index and then `onLive(null)`; Escape, cancel and release all remove every listener, stop the edge scrolling and call `onLive(null)`. While live, it swallows the next `click` on the page (capture, once, removed on the next `pointerdown` or after 0ms of the following task so it cannot catch a later click). Edge scrolling: for an unpinned drag, while the pointer is within 40px of the box's left edge (beyond `frozenRight()`) or right edge, scroll the box 12px per animation frame in that direction.
- Consumes: Task 1's `dropSlot`, `placeUnit`; #465's `arrangeColumns` result `held`, `unitOf`, `applyLayout`, `pinsFor`.

- [ ] **Step 1: Write the failing tests** in `e2e/bulk-editor-drag.spec.ts`, each at 1366px wide using real mouse moves (`page.mouse.move/down/up`, several steps): (a) dragging the ABV header left past the Proof header puts ABV before Proof in the header order (read `th[data-col]` ids), and a reload keeps it; (b) with Proof and ABV pinned, dragging ABV left of Proof reorders the pinned two, and the saved `pinned` is `["abv","proof"]`; (c) dragging an unpinned column's header onto the pinned area leaves it as the first unpinned column and the pinned list unchanged; (d) dragging a pinned column far right keeps it last among the pinned and does not unpin it; (e) a press and release without moving 5px on a sortable header sorts as before (`aria-sort` set) and does not reorder; (f) dragging the Y (age) header moves Y, M and D together; (g) Escape during a drag leaves the order unchanged and a following click on a header sorts normally (the swallowed click was only the drag's); (h) Brand and Label headers do not start a drag; (i) a drop line element is visible while dragging and gone after release; (j) dragging to the right edge of the box scrolls the sheet sideways (`scrollLeft` increases).
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** `column-drag.ts` as specified; in `bulk-editor.tsx` add a `drag` state (`{ unit, slot, lineX } | null`, set only by `onLive`) and render the drop line as a `fixed`, `pointer-events-none`, 2px, `bg-foreground`, `z-40` element spanning the scroll box's height at `lineX`, with `data-drop-line`; start the gesture from the last header row's `onPointerDown` for a non-identity column from `md` up when `event.button === 0` and the press is not on the resize edge (it already stops propagation); give the dragged unit's header cells `opacity-60` while `drag` is set; `onDrop` calls `applyLayout(placeUnit(layout, shownColumns, unit, slot, heldIds))`; `spansFor` groups the header cells (`th[data-col]` of the last header row) by `unitOf`, keeping the dragged area's units only. Add one sentence to `Shortcuts` in `shortcuts.tsx`: drag a column header to move it (pinned columns among the pinned, the rest among the rest).
- [ ] **Step 4: Run them**, `e2e/bulk-editor-pin.spec.ts`, `e2e/bulk-editor-row-menu.spec.ts`, the two sort tests in `bulk-editor.spec.ts` ("sort by a column", "can be sorted"), the resize tests (`-g "resize|width"`), `tsc` and `eslint`. Expected: PASS.
- [ ] **Step 5: Commit** `Bulk editor: drag a column header to reorder it`.

### Task 3: Verify and open the PR

- [ ] **Step 1:** `npx tsc --noEmit`, `npx eslint src e2e`, `npx vitest run`, all the bulk editor Playwright specs on the scratch database (rerun failures alone to tell order-dependent ones from real ones); a screenshot at 1366 wide mid-drag showing the drop line.
- [ ] **Step 2:** Push and open one PR "Bulk editor: drag columns to reorder (#359 item 11, part 2)" with what ran and what did not (base `claude/bulk-editor-pin-columns` if #465 is still open, else `main`). Say that with this, item 11 of #359 is complete.

## Self-review

Drag within an area, the snap and the clamp, linked units, hidden units keeping their slots, per-view saving, Escape, the 5px threshold, edge-scrolling, desktop only: Tasks 1 and 2. Keyboard reordering already exists from #465 (Move left and right). Touch dragging is out by the spec.
