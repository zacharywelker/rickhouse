# Housekeeping 7: Missing details, part 3 (mashbill and distillery, with suggestions) Implementation Plan

**Goal:** Two more pills on the Labels tab of Missing details, **Mashbill** and **Distillery**, listing labels that have none on file. Where the brand's other labels agree, the row suggests the value with its evidence ("6 of 6 other Wild Turkey labels use Wild Turkey Distillery") and **Accept** saves it; **Choose another** opens the label form's own picker. Nothing is applied without a click.

**Spec:** `docs/superpowers/specs/2026-11-17-tidy-up-page-design.md`, "Missing details", Labels (Mashbill and Distillery). Plan 7 of 7. Depends on plans 5 and 6 (merged: #454, #456).

## Decided with you

1. **Siblings = same brand and same category.** A brand's rye and bourbon may differ in distillery and mashbill.
2. **Same mashbill = exactly the same recipe** (`recipeKey`: the same grains at the same percentages, whichever mashbill row carries them).
3. **A blend's distilleries must match as a set** (order, share and the inferred flag ignored).
4. **Choose another reuses the label form's own pickers** (`DistilleryPicker`, `MashbillPicker`, already used by the bulk editor's popover), not a new control.

## What is listed (the spec's rules)

- **Distillery**: a label with no distillery link, whose brand is not a non-distiller producer (`brands.is_ndp`). A label that has an "Undisclosed (…)" placeholder has a link, so it is not listed.
- **Mashbill**: a label with no mashbill link, in a category whose form has a mashbill picker (`hasMashbillPicker(fieldGroup, singleMalt)`), none of whose distilleries is an undisclosed placeholder (the owner's rule: an undisclosed distillery also means the mashbill is not knowable).
- Left blank: the usual "Leave blank" (`missing:labels:mashbill` / `missing:labels:distillery`).

## What is suggested

For a listed label, its **siblings** are the other labels of the same brand and category that *have* the value (a sibling with none is ignored, not a disagreement; a sibling whose distillery is a placeholder gives no distillery to infer). Then:

- **At least three siblings with the value, all identical** (as a set; for mashbills by `recipeKey`): suggest it. The row says "N of N other <Brand> labels use <value>".
- **Siblings disagree**: no suggestion; the row says so ("The other Wild Turkey labels use 3 different distilleries") and offers the picker alone.
- **Fewer than three**: no suggestion ("Only 2 other Elijah Craig labels have one").
- Finishes are never suggested (they differ by label on purpose).

## How it saves

- The server **recomputes the suggestion itself** on Accept (the client's ids are never trusted), then writes through the bulk editor's existing `patchLabelRow` with the label's three ordered lists together (`loadLinks`, the changed list replaced, the others as loaded): the same path the bulk editor's link popover uses. A suggested distillery is saved as an **inferred** link (`expression_distilleries.is_inferred`), a suggested mashbill carries the label's sole distillery when it has exactly one.
- **Choose another** opens the real picker in a panel under the row; each change saves as it is made (as in the bulk editor), through the same action, and the row leaves the list when the label has one.
- A fix runs only while the label still lacks it, under the per-record lock (plan 5), so two tabs cannot both save.
- Known and left to the label form: linking a distillery to a Scotch label also adds its region as a fact (a client-side rule of the form's `changeLinks`); Accept and the picker panel here do not.

## Architecture

- `labels` gains pills `mashbill` and `distillery` (`MISSING_FIELDS`); queues are id lists in `missing-record-queries.ts` like plan 6; a row's suggestion is computed for just the page's labels in two grouped queries (siblings by brand and category), joined in code.
- Pure rules in `missing-suggestions.ts` (agreement, evidence text) and `missing-link-rules.ts` (who is asked), tested exhaustively and mutation-checked.

## Tasks (one commit set each)

1. **Pure rules (Codex).** `missing-rules.ts` pills; `missing-suggestions.ts`: `siblingAgreement(siblings, minimum)` returns `agree` (the identical set, and how many), `disagree` (how many different sets) or `few` (how many have one); `evidenceLine`; `missing-link-rules.ts`: who is asked for a distillery and for a mashbill.
2. **Queues and suggestions (me; DB tests).** Candidate ids, the sibling queries, the suggestion per row, owner scope, dismissals, same-category scoping, placeholder handling, NDP brands.
3. **Saves (me; Haiku for mocked action tests).** `acceptSuggestionAction`, and the picker panel's load and save actions; recompute server-side; inferred flag; lock; stale check.
4. **UI (me; Haiku for component tests).** The evidence line, Accept, Choose another panel with the form's pickers, pill counts, 390 px.
5. **e2e and wrap-up (Haiku: seed; me: spec).** Suggest on agreement; no suggestion on disagreement and on fewer than three; same-category scoping (a rye is not suggested a bourbon's distillery); Accept saves an inferred link and the row leaves; Choose another saves a pick; undisclosed and NDP labels not listed; neighbour specs, mutation checks, full gates, one fresh review, finishing choice.

## Review Focus

Owner scoping on every query; the server recomputes the suggestion (a forged id cannot be accepted); the three lists are saved together without losing finishes or finish pairs; inferred flag; same-category scoping; the picker panel cannot write another account's rows; counts equal lists; tests that pass with a rule broken.

## Out of scope

Suggesting finishes; adding a Scotch distillery's region on Accept (a form rule); changing how the bulk editor's popover works.
