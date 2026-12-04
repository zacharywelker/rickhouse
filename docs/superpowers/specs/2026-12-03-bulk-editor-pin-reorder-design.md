# Bulk editor: pin columns and drag to reorder (#359 item 11)

**Status: approved by the owner, 2026-12-03.** The behaviour below was agreed in conversation on 2026-12-03 and this document was reviewed by the owner and by a fresh reader.

## Why

The owner enters bottles and fills in blanks in the bulk editor, often in half of the screen (about 864px wide, where about ten columns fit). Two needs, in the owner's words: to **streamline entering information**, and to **keep some columns visible, or compare rows directly**, while scrolling sideways to enter others. Today the column order is fixed, and only Brand and Label stay on screen.

## The design (the owner's decisions)

- **Frozen area.** Brand and Label stay frozen at the left. Any other column can be **pinned**; pinned columns sit right after Label, stay on screen while the rest scrolls sideways, and keep the order they have.
- **Pin and unpin only from a right-click menu on the column header.** The menu has Pin column or Unpin column for the column clicked, and an option to unpin all.
- **Drag a header to reorder.** A pinned column reorders among the pinned ones; an unpinned column among the unpinned ones. **An unpinned column can never sit between pinned ones**: dragging one into the pinned area snaps it to the first unpinned slot (it is not pinned by being dragged).
- **Linked columns move as one.** Age's Y, M and D, and any column that is shown with another (`with`), are pinned and moved together.
- **Remembered in this browser, separately for the Labels, Bottles and both views.** Pins and order are saved per view. (The hidden columns and the widths are single settings for all views today, so the new store is keyed by view and does not copy their hook.)
- **A limit.** The frozen area (Brand, Label and the pinned columns) may use at most half the sheet's width. At the limit Pin is dimmed in the menu with the reason. If the window later gets too narrow for what is pinned, the pinned columns that no longer fit scroll like unpinned ones until there is room; they are not forgotten.

## Calls I made (to be checked)

1. **Pinned columns have a fixed width:** their own width if they have one (SB, PS, Y, M, D), else a default of 120px, changeable by the existing drag-to-resize. A frozen column cannot size itself to its content, because its neighbours' positions depend on it.
2. **The header menu also has Move left and Move right,** and a route from the keyboard, so reordering and pinning do not need a mouse. (Drag alone would leave them out.)
3. **Reset column order** is in the menu, next to Unpin all.
4. **Pinned columns get their own caption** ("Pinned") over the header; the unpinned columns keep their Label, Bottle and values captions, one per run of neighbours.
5. **Desktop only** (from `md` up, like the pane). Touch dragging is not covered.
6. **Columns not currently in the sheet** (hidden, out of scope for the category filter, or not in the current view) keep their remembered slot and pin, and come back to it when they return. A column that has no remembered slot appears at its default position.

## Approaches

1. **Fixed-width pinned columns held with CSS (chosen).** Each frozen column's `left` is the sum of the widths before it, written as CSS variables, the way Brand and Label are held today. No measuring, so it cannot drift; the cost is the fixed width in call 1.
2. **Measure each pinned header and position it from the measurement.** Lets a pinned column size to its content, but a table that re-lays-out as values are typed leaves the offsets stale and the columns overlapping. Rejected.
3. **Two tables, one frozen and one scrolling.** Cleanest to reason about, but it means keeping row heights, scrolling, the keyboard cursor, copy and paste and the active-cell outline in step across two tables. Far larger than the feature. Rejected.

Drag is built with pointer events, as the column resize handle is: the project has no drag-and-drop library, and one more dependency is not worth it for a single gesture.

## Goals, non-goals, anti-goals

- **Goals:** the behaviour above; the same keyboard flow, with Tab following the new order.
- **Non-goals:** pinning rows; dragging columns between the Fields picker and the sheet; changing which columns exist or their defaults; touch; the Details pane.
- **Anti-goals:** a column pinned by an accidental drag; a pinned area that leaves no room to scroll; headers, cells or the active-cell outline misaligned after a pin or a reorder; losing an order the owner set because a filter hid a column for a while.

## Constraints (read in the code, 2026-12-03)

- Brand and Label are held by `FROZEN` and `frozenProps` in `src/components/bulk-editor/bulk-editor.tsx` (about lines 92 and 239), used by the row cells (about 448) and the header cells (about 2215 and 2231). Label's `left` is Brand's width, as a CSS variable.
- The "Label" caption over them is one cell spanning the frozen columns (`colSpan={frozenCount}`, about 2194); the other captions come from runs of neighbouring columns of one group (`runs`, about 2107) and the Age band.
- The visible columns are `columnsFor(view, hidden, oneCategory, inScope)` in `src/lib/bulk-editor/sheet.ts`: the fixed `SHEET_COLUMNS` order, filtered. Every consumer after that (the keyboard cursor, Tab, selection ranges, copy and paste) uses the position in that array, so a reordered array flows through them. Widths, hidden columns, sort and filters are keyed by column id.
- Saved state: `bulk-editor:hidden`, `bulk-editor:widths`, `bulk-editor:view` and `bulk-editor:rail` in `localStorage`, each through a small hook.
- The scroll box's left scroll padding is the frozen width (Brand plus Label), so an arrowed-to cell stays clear of them; it must grow with the pinned columns.
- The only context menu is on the body rows; the header has none. Alt+Shift+Left and Right already resize the active column.
- The cells already truncate their text, so a fixed width is safe for content.

## Order of work (a suggestion; the builder may change it)

1. **The layout store and pinning:** per-view saved order and pins, `columnsFor`'s order, the frozen offsets for pinned columns, the limit, the header menu (Pin, Unpin, Unpin all, Reset, Move left and right), captions.
2. **Drag to reorder** on top of the store, with the snap rule.

## Left to the builder

The default pinned width if 120px looks wrong; the caption wording; how the limit is measured; the keyboard route to the header menu (it must not clash with Alt+Shift+Arrow or the row menu's Shift+F10); how the drop position is shown while dragging; edge-scrolling the sheet while dragging.

## How it is checked

Unit tests for the layout rules (pin, unpin, reorder, the snap, the limit, linked columns, columns that come and go). Browser tests at 864 and 1366px wide: pinned columns stay put while the sheet scrolls and their cells and headers line up; Tab follows the new order; a drag reorders within its area and snaps at the boundary; the limit dims Pin; the layout survives a reload and differs per view.
