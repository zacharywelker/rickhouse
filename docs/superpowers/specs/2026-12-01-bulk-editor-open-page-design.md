# Bulk editor: open the selected row's own page (#359 item 6)

**Status: approved by the owner, 2026-12-01.**

## Why

The owner wants to jump from a row in the editor to that bottle's own page (or the label's) without leaving the sheet. Today nothing in the editor links to either page.

## The design (the owner's calls in bold)

- **It opens in a new tab.** The sheet keeps its scroll, filters and any unsaved new rows; the editor already warns before they would be lost, and this never navigates away from them.
- **Which page:** a bottle row opens `/bottles/[id]`; a row with no bottle (the Labels-only view, or a label with no bottle) opens the label page `/expressions/[id]`. A new, unsaved row has no page: the action does nothing and its menu item is dimmed ("Not saved yet").
- **Three ways in, one action:**
  1. **Option+Enter** (Alt+Enter on other keyboards) on a selected cell. Not while a cell is being edited.
  2. **An "Open bottle page" / "Open label page" link in the Details pane's header.**
  3. **An item in the right-click row menu**, first in its group.
- The shortcut is added to the shortcuts help text.

## Calls I made

- Option+Enter, because Alt+Arrow and Alt+Shift+Arrow are taken and Enter already means "edit" (so a plain Enter must keep editing).
- The rule for which page is a pure function with its own tests, shared by all three entries so they cannot disagree.
- New tab opened with `noopener,noreferrer`.

## Goals, non-goals, anti-goals

- **Goals:** the three entries above, one rule.
- **Non-goals:** opening the edit pages; opening several rows at once; changing the popups ("Expand record" and Duplicate still open in the same tab as popups).
- **Anti-goals:** losing the sheet's state; a plain Enter that stops starting an edit; an action on an unsaved row that opens a page for the wrong record.

## Where it lives

A pure `pageFor(row, view)` in `src/lib/bulk-editor/page-link.ts`; a new `open` item in `src/lib/bulk-editor/row-menu.ts`; the key handling, menu handler and pane link in `src/components/bulk-editor/bulk-editor.tsx`; one sentence in `src/components/bulk-editor/shortcuts.tsx`.
