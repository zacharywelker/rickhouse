# Edit mode in the distillery, mashbill and finish popups (#393, slice 2)

Short design. Parent: `2026-12-04-configuration-data-sheet-design.md`.

## Intent

Pressing Edit on a distillery, mashbill or finish page opens the same data-sheet popup used to add one, filled with
the row, instead of the generic admin form. The generic form stays reachable from the popup ("All fields") so
nothing the popup cannot show becomes uneditable.

## Goals / non-goals

- Goals: edit in the popup for the three resources; one-click fallback to the generic form; the add flow unchanged.
- Non-goals: popups for other entities (slice 3); maps (slice 4); changing what the popups show.
- Anti-goal: an edit that silently erases a value the popup does not display.

## Approaches

- **A. Make the existing popups dual-mode (chosen).** Each takes an optional `initial` row and `save`. Create mode is untouched.
- B. Separate edit dialogs sharing extracted rows: twice the files, create and edit drift. Rejected.
- C. Restyle the generic form: cannot do the spirit-specific identifier, grain total or type suggestion. Rejected.

## Design

- `EditEntityButton` opens the popup for `distilleries`, `mashbills`, `finishes`; any other resource keeps today's generic dialog.
  The popup's "All fields" link swaps to the existing `EditDialog` (generic form).
- Each popup loads via `adminEditSpecAction(resource, id)` (row values, options, `locked`), then mounts the body with `initial`.
  A locked row shows its reason, as today.
- Saving calls `saveEntityEditAction(resource, id, …)`, so the slug redirect from slice 1 applies unchanged.
- **Save is a full overwrite** (`registry.ts` distillery `save`: every omitted field is written null). So an edit sends
  every field of the row: shown fields from the popup state, unshown ones (founded, notes, other names, region,
  company, slug) carried through from `initial`. Pinned by a test per resource that edits one field and asserts the rest are unchanged.
- Slug (my call): unchanged name sends the current slug; a changed name sends none, so it regenerates and the
  page redirects. A hand-customised slug is edited under "All fields".
- Duplicate checks (name taken, same recipe) exclude the row being edited. Distillery `disclosure` is never sent (the
  server leaves it as it was).
- Mashbill: show "Used by N bottles" in the footer when N > 0; does not block the save (my call).
- Titles and buttons read "Edit …" / "Save changes"; the "Use it" duplicate action is create-only.

## Left to the builder

Prop names; how the body components share the create and edit save paths; where "All fields" sits in `PopupShell`.

## Verification

Unit tests for the carry-through payload builder; e2e: edit each of the three in the popup, check the page and a
rename redirect; open "All fields"; locked row. Mutation-check each test.
