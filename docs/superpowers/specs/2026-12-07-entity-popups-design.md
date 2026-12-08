# Popups for company, brand, store, cooperage and ingredient, and one dialog for all of them (#393, slice 3)

Parent: `2026-12-04-configuration-data-sheet-design.md` (slice 3 table). Builds on slice 2: `2026-12-06-popup-edit-mode-design.md`.

## Intent and why

The owner wants to add and adjust configuration rows in the same data-sheet look as the add-bottle page, from wherever they
are. Today company, brand, store, cooperage and ingredient open the generic admin form, and even the three slice 2 popups open
only from the entity page's Edit button. The list's "Add" and row pencil, the picker's "Add details…" and the label form's
pencil still open the generic form. The owner chose all four entry points, so that one row never opens two different forms.

## Goals, non-goals, anti-goals

- Goals: a popup for each of the five, with add and edit; every add/edit entry point for the eight popup resources opens one dialog.
- Non-goals: categories and tags (keep the generic form); place fields for cooperages and all maps (slice 4a: cooperages have no place columns until then); link import (4b).
- Anti-goals: an edit that erases a value the popup does not show; a re-cased stored name; a second edit form for the same row.

## Approaches

- 1. Extend `CreateWithDetailsDialog` into the front door. Smallest diff, but the name stays wrong.
- 2. Patch each entry point separately. Routing duplicated four times; this is how the list pencil was missed in slice 2. Rejected.
- **3. A new `EntityDialog` that replaces `CreateWithDetailsDialog` (chosen by the owner).** One component, honest name; the rename touches every call site.

## Design

**`EntityDialog`** (`src/components/admin/entity-dialog.tsx`, replaces `create-with-details-dialog.tsx`, which is deleted).
Props: `resource`, `open`, `onOpenChange`, plus either add context (`initialName`, `defaultCountry`, `defaultCompanyId`, `noun`, `kind`, `category`, `onCreated(option)`) or an edit target (`recordId`, and optionally `row`, the `AdminRow` the caller already has, to skip loading).
- For `distilleries, mashbills, finishes` (slice 2) and the five new ones it renders the popup; add mode as today, edit mode with `edit: PopupEdit`. For `categories, tags` it renders the generic form as today.
- Edit without a `row` loads it with `adminEditSpecAction` and shows loading, error, or the lock reason before any popup (today's `EditEntityButton` behaviour moves here). "All fields" swaps to the generic form inside the same dialog.
- `EditEntityButton` becomes a button that opens `EntityDialog`; its private `EditPopup` and `EditDialog` go.

**Entry points** (all use `EntityDialog`): list "Add" and row pencil (`resource-view.tsx`, passes the row), entity-page Edit, the picker's "Add details…" (`reference-combobox.tsx`), the label form's pencil (`ordered-picker.tsx`, two sites). In the list, a save refreshes the list through the action's revalidation; in a picker, `onCreated` hands the option back as today.

**Shared save logic.** A hook `usePopupSave` (`src/components/admin/popups/use-popup-save.ts`) holds `saving`, `serverError`, the mounted guard, and the create-or-edit branch (add: `saveResourceAction` then `createdOptionAction`, then `onCreated`; edit: `saveEntityEditAction`, then `onSaved`). The five new popups use it. The three slice 2 popups are left as they are (retrofitting verified code is risk for no behaviour change); two patterns exist until someone converts them. That is a follow-up.

**The five popups** (headline rows, then "More"):

| Resource | Headline | More | Notes |
|---|---|---|---|
| Company | Name, Parent company | City, State, Country, Website, Notes | Parent picker excludes the row itself; a loop is refused by the server (`createsCycle`) and shown as a notice. |
| Brand | Name, Company, Non-distiller producer chip | Notes | Company picker's "Add details…" opens the company popup, nested as the distillery popup does. |
| Store | Name, Online chip, Place (City, State, Country), Website | Notes | Place is hidden when Online is on, but a stored place is still carried. |
| Cooperage | Name | Notes | Place arrives with slice 4a. |
| Ingredient | Name, Kind, Family | none | Kind is a choice on add and read-only on edit (the server overrides it). Family is read-only with a one-line reason when labels use it (the server refuses the change). A locked row (`lockFor`) shows its reason, not the popup. |

Rules shared with slice 2: edit sends the whole row (`editFormData`: shown state wins, the rest is carried, a cleared field is sent as `""`); a name is tidied only when the user changes it (`tidyName`; for ingredients the reserved-name and "Already exists" server errors show as notices); slug unchanged while the name is unchanged, none when it changes (companies, brands, stores, cooperages; ingredients have no slug); duplicate-name check by `referenceOptionsAction`, excluding the row, with "Use it" in add mode only (companies, brands, cooperages; stores and ingredients rely on the server's error, since a store's identity is name plus place).

## Left to the builder

Exact column widths, placeholder text, the `usePopupSave` signature, how `ResourceView` keeps its Add button label, and the e2e seed names.

## Verification

Unit: the hook's create/edit branches are not unit-testable without a component runner (none here); `editFormData` already is. Browser (throwaway DB): per resource, add from the list, edit from the list pencil and from the entity page, unchanged save keeps every field, clearing a field clears it, rename lands on the new URL, "All fields" opens the generic form; a brand's nested company add returns to the brand; an ingredient lock shows its reason; a picker "Add details…" returns the option. Mutation-check each test. The host guard applies: `tsc` alone with a heap cap, browser runs when memory is up.

## Decisions I made (flag any you disagree with)

1. Cooperage popup is name and notes only until 4a, since it has no place columns today.
2. Company parent picker excludes only the row itself; cycles are caught by the server.
3. No retrofit of the slice 2 popups onto `usePopupSave`.
4. Ingredients get no picker "Add details…" (they are not a picker resource today); entry points for them are list Add, list pencil and entity-page Edit.

## Answers to the builder check (read from the code, 2026-12-07)

- **Brand chip:** it is the existing `brands.is_ndp` boolean (default false), the generic form's "Non-Distiller Producer" checkbox. Sent as `isNdp`, carried like any other field.
- **Which pickers exist:** a resource offers "Add details…" exactly when it is in `DETAILED_RESOURCES` and a `ReferenceCombobox` is rendered for it (`field.tsx`, `grid-cell.tsx`, `ordered-picker.tsx`). `EntityDialog` does not need to know which resources have a picker; each call site passes what it has. Ingredients are not in `DETAILED_RESOURCES`, so they have no picker route.
- **`createdOptionAction`:** it reads `REFERENCE_OPTION_LOADERS`, which exist for every `DETAILED_RESOURCES` member (companies, brands, cooperages, stores included). Ingredients are never added from a picker, so they need no case. Adding from the list passes no `onCreated`; the revalidation refreshes the list.
- **Locks:** only ingredients return `locked` (`registry.ts:1153`, via `lockFor`). The dialog's load flow shows a lock reason for any resource that returns one, so nothing else is needed for the other seven.
- **Ingredient Kind and Family on edit:** both are sent as stored when unchanged (the server overrides Kind regardless, and refuses a Family change only when it differs). When labels use the ingredient (`cells.uses > 0`), Family is shown read-only with the server's reason, so a change cannot be attempted.
- **Usage for Family:** `row.cells.uses` is the number of labels using the ingredient; no new data is needed.
- **Store Online and place:** the generic form edits them independently and the server ties them together nowhere, so the popup hides the place when Online is on and still carries the stored place unchanged.
- **Nesting:** the brand popup's company picker is a `ReferenceCombobox`, which renders `EntityDialog` for "Add details…", exactly as the distillery popup's does today. The nested dialog is therefore an `EntityDialog` and its `onCreated` returns the option to the brand's picker.
