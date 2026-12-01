# Bulk editor: made for half of a 16" MacBook Pro screen

**Status: approved by the owner, 2026-12-01.**

## Why

The owner snaps the editor to half the screen (about 864px wide) while adding new bottles or filling in blanks, never to check values against something. At that width only 7 of 22 columns are in view: Brand and Label take 41% of the sheet, two mostly-empty yes/no columns take 245px, and the hidden-pane tab floats over the Proof column, where the owner types.

## The changes (the owner's)

1. **A. Narrower Brand and Label below 1280px wide:** 128 and 152px instead of 156 and 180. A wider window keeps today's widths. A width the person dragged still wins.
2. **C. Single barrel and Private selection become narrow columns** (46px) with the short headers **SB** and **PS**, and the full name on hover and for screen readers. The Fields picker still lists them by their full names.
3. **The hidden-pane tab becomes just the icon.** A small icon button (24px) at the top right, in the band above the column headers, instead of a 36 by 96px card over the data. The pane itself is unchanged.

## Decided against, for now

- **B, a pane control in the toolbar.** The icon-sized tab fixes what it was for.
- **D, a "Bottle essentials" preset in the Fields picker.** The owner likes the idea; it is parked, not built.

## Goals, non-goals, anti-goals

- **Goals:** the three changes; about two more columns in view at 864px.
- **Non-goals:** column order (Vintage, Single barrel and Private selection stay where the one-value design put them); the toolbar's two-row wrap; the pane's size or contents; widths above 1280px.
- **Anti-goals:** a hidden-pane control that covers data; a header the person cannot identify (hence the hover name and the accessible name); changing a width the person has dragged.

## Where it lives

`src/components/bulk-editor/bulk-editor.tsx` (the tab; the frozen widths, as CSS default variables that change below `xl`; the header text and title), `src/lib/bulk-editor/sheet.ts` (`SheetColumn.short`), `src/lib/bulk-editor/fields.ts` (the two columns' width and short header). The existing browser specs that find those two columns by header text change to SB and PS.
