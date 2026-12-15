# One data sheet for adding and editing a bottle and its label

Date: 2026-12-14. Status: approved in conversation 2026-12-15, mockup settled. Size: a project.
Mockup (clickable, not the app): `2026-12-14-bottle-label-combined-edit/combined-sheet.html`, stills in `screenshots/`.

## Why

The owner edits a bottle (often one of several single-barrel picks of one label) and finds the label's details missing or wrong.
Today that takes many steps: `/bottles/[id]/edit` hides the label behind a collapsed "Label details" box with a link to
`/expressions/[id]/edit` (`src/app/(app)/bottles/[id]/edit/page.tsx`), which loses any unsaved bottle edits, and the label edit page has no
link to its bottles at all (`src/app/(app)/expressions/[id]/edit/page.tsx`). The Add bottle page already solved this: it is one
page, "The Label" then "The Bottle", in the data-sheet look (`src/components/catalog/catalog-bottle.tsx`, design record
`2026-11-23-add-bottle-redesign-design.md`). Editing is the part still on two separate forms.

## Goals

- **One page for add and edit**, for both the bottle and the label, in the same data-sheet look. Label first, always.
- Fix a label field while editing a bottle, on the same page, without losing bottle edits. No popup (ruled out by the owner).
- Switch between the bottles of one label (picks share a label) without leaving the page.
- Works in a half-width window on a 16" MacBook Pro (about 864px). One column.
- Keep everything today's pages do: all label fields and tables, other names, vintages, TTB approvals, photos, the fuel gauge, delete, change label.

## Non-goals and anti-goals

- No popup or dialog for editing the label. No two-column layout. No merge of label and bottle into one record.
- No "start from a copy" chooser (tried in the mockup, dropped: confusing). A new bottle starts from the label's standard information.
- iOS is out of scope (web only). The old `BottleForm` and `ExpressionForm` stay for `/bottles/new` (duplicate bottle) and `/expressions/new`; nothing is deleted here.
- Anti-goal: a label change that looks as if it only affects this bottle.

## Approaches considered

1. Links both ways between the two edit pages: rejected, it does not let you cross-fill.
2. Label form in a popup over the bottle page: rejected by the owner.
3. Two columns, label beside bottle: rejected, does not fit a half-width window.
4. **One sheet, label zone above bottle zone (chosen).** The Add page's component grows an edit mode.

## Design

### Pages and routes

One component, `CatalogBottle`, in `mode: "add" | "edit"`. Routes keep their URLs (the bulk editor's popup intercepts them:
`src/app/(wide)/bulk-editor/@modal/(...)bottles/[id]/edit/page.tsx` renders the real page inside `PopupFrame`, and the component already
reports saves to it through `usePopup()`).

| Route | Shows |
| --- | --- |
| `/bottles/[id]/edit` | Edit bottle: label collapsed, that bottle selected. |
| `/expressions/[id]/edit` | Edit label: label open, no bottle selected (the bottle zone lists the label's bottles). |
| `/bottles/add` (and `?expression=ID`) | Add: search first, or the chosen label collapsed with a "New bottle" tab. |

### Zones

Two zones, each headed by a 28px serif heading with a 3px rule above, a scope line, and its actions on the right. Anything inside a
zone has a smaller heading (13px bold), so the hierarchy reads at a glance.

- **The Label** ("Shared by N bottles. A change here reaches all of them."): actions **Delete label** and **Edit label details / Collapse label**.
  Rows are today's data sheet (`SHEET_LAYOUT`, `src/lib/expressions/sheet-layout.ts`), then Other / old names, Vintages, Label approvals
  (the sections the label edit page has now). The one photo slot sits beside the rows.
- **The Bottle** ("Only this bottle: Batch 4CF"): actions **Delete bottle** and **Change label**. A tab strip of the label's bottles
  heads the zone ("Bottles of this label"), then today's bottle rows (`BOTTLE_SHEET_ROWS`, `src/lib/expressions/bottle-sheet-layout.ts`)
  and the fuel gauge (`OpenedLevel`) at the right.

### Label collapsed and open

- Arriving from a bottle (edit or add) the label is **collapsed** to a short summary (name, category, proof, age, size, distilleries,
  mashbills, finishes, "Not filled in: …"). Arriving from the label it is **open**.
- A label with unsaved detail edits cannot be collapsed silently: the button reads **Save and collapse label**, saves the label only,
  and collapses. If that save fails the label stays open with the error.
- Label photos are editable collapsed or open. A photo change marks the label **Edited** (pill on the heading); the page Save button
  names what it will save ("Save label and bottle").

### Photos (one slot, in the label zone)

The existing `PhotoSlot` (`src/components/photos/photo-slot.tsx`) is the slot. Thumbnails are tagged LABEL, BOTTLE or HIDDEN. Right-click
(or Shift+F10) gives: **Set as hero photo**, **To bottle** / **To label**, **Hide for this bottle** (a label photo, with a bottle open),
**Remove**, **Show again** (hidden). No buttons under the photos. New photos go to the bottle on an existing label and to the label on a
new label (existing rule, `addPhoto` in `src/lib/photos/photo-slot-model.ts`). With a bottle open, "Set as hero photo" sets that
bottle's hero (its photo order); the label's own hero is set from the Edit label page (no bottle open). Photos stay staged until Save.

### Saving

One **Save** at the top. Its text says what it writes: Save bottle, Save label, Save label and bottle, Move and save bottle. The label
and bottle are written in one transaction, as the Add page does today (`catalogBottleAction`, `src/app/(app)/bottles/add/actions.ts`):
if either fails, nothing is saved, the edits stay, and the failing zone is marked. (The mockup shows a partial save; build the atomic one.)
Unsaved changes plus a click on another bottle tab asks: Save and switch, Discard and switch, Stay.

### Bottles of a label

Tabs are named pick name, else `Barrel <number>`, else `Batch <batch>`, else `Bottle #<id>`, with store and price under the name. A
"+ Add a bottle of this" tab opens `/bottles/add?expression=ID`. On the add page the strip shows the label's bottles and a selected "New bottle" tab.

### Change label (moving a bottle)

Stays on the page, not the label's edit page. "Change label" opens the same search as the Add page (`LabelSearchBox`,
`src/components/catalog/label-search-box.tsx`: category counts, grouped results, inverted selected row, new-label guess from the typed text).
Picking one puts the page in a **moving** state: the label zone shows the new label read-only with a banner ("Moving this bottle from X
to Y. Nothing is saved until you press Save…"), the tabs show the new label's bottles plus this one ("Moving here"), the label version
resets, and Save reads "Move and save bottle". Undo move and Cancel back out. On Save: the bottle's tastings and tournament entries move
with it in the same statement (`movesHistory`, `src/lib/bottles/relabel.ts`), `settleLabelChoices` (`src/lib/expressions/label-choices.ts`)
resets a vintage or label version that belongs to the old label, and the old label keeps its other bottles (it is not deleted even if empty).

### Delete

Both buttons sit in their zone header, red outline, with an inline confirmation bar where **Keep it** is green.
- **Delete bottle**: "This removes the bottle and its photos and pour log for good. Its tasting notes stay on the label." (`deleteBottleAction`, `src/app/(app)/bottles/actions.ts:145`; copy from `delete-bottle-button.tsx`).
- **Delete label**: refused while the label has bottles ("This label still has N bottles. Move or delete them first.", button "Close"), as `delete-expression-button.tsx` says; otherwise "Delete this label? This cannot be undone." (`deleteExpressionAction`).
- Neither button is shown on the add pages; Delete bottle is not shown with no bottle selected; neither is shown while moving.

### Search first (the Add page)

Unchanged in behaviour, which the owner likes: auto-adjusting search, category chips with counts, results grouped ("Newest labels", "Your labels",
"Distilled at …"), inverted selected row, and the new-label row that recognises brand, spirit and a distillery from the typed name
(`guessNewLabel`). Picking a label shows the same page collapsed; "New label" opens the label zone blank and open. Save reads Save label and bottle.

## Constraints

- Web only; the data-sheet look is the default (`useNewLook`), so build to it and keep `?look=old` working for the dead forms.
- Never touch a real database in tests: Playwright uses `assertThrowawayDatabase()` (`e2e/support/tournament-field.ts`).
- Existing behaviour that must not change: bulk-editor popup saves (`popup.saved`), the phone's reads of `expressions.photo_*`, label photo files shared by pointer.

## Left to the builder

- The unified save's exact input type (this spec fixes behaviour; `CatalogInput` is extended, see the plan).
- How "To bottle" copies a label photo's file (copy then remove, as `setLabelPhotoFromBottleImageAction` does the other way in `src/app/(app)/expressions/photo-actions.ts`).
- The unsaved-changes guard on tab clicks (client click handler on the tab links).

## Not verified (read before relying on)

- Whether `bottle_hero_photo()` / the layout read tolerate `bottle_photo_layout` rows that point at another label's photos after a move (`src/db/schema.ts:842`). The plan removes them on move; confirm they matter.
- Whether `bottles.expression_id` is `RESTRICT` in the database (the delete dialog says a label with bottles can't be deleted; the FK was not read).
- The mockup's search catalog is sample data; the real search is `searchCatalogLabelsAction` and does barcode and TTB-ID lookup, which the mockup omits.
- Not drawn in the mockup: the distillery, mashbill and finish popups, the TTB search, vintage rows, phone width.
