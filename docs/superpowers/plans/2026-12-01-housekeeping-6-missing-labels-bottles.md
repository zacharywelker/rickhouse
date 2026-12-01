# Housekeeping 6: Missing details, part 2 (labels and bottles) Implementation Plan

**Goal:** The Labels and Bottles tabs of Missing details, each with a second row of pills by missing field, each pill a count. Labels: MSRP, Proof, Age (and, in plan 7, Mashbill and Distillery). Bottles: Price paid, Store, Date acquired. Same fix rows, same Enter-to-next, same "Leave blank" as plan 5.

**Spec:** `docs/superpowers/specs/2026-11-17-tidy-up-page-design.md`, "Missing details" (Labels, Bottles). Plan 6 of 7. **Depends on plan 5** (page state, section shell, rows, dismissals, notices).

## Decisions for you (my recommendations are what the plan builds)

1. **Split the labels work.** Mashbill and Distillery come with sibling suggestions ("6 of 6 other Wild Turkey labels use …"), an Accept / Choose another flow and the existing pickers: the largest piece of the whole section. Recommended: plan 6 ships Labels with **MSRP, Proof, Age** (typed boxes) plus **Bottles**; **plan 7** adds the **Mashbill and Distillery** pills with suggestions. Each plan stays reviewable, and the first useful half lands sooner.
2. **Which labels are asked for what follows the field matrix**, not a new rule. `field-matrix.ts` already says, per category group, whether a field is always shown (A), conditional (C) or never (N). MSRP and Proof are "A" everywhere. Age is asked only where the matrix has it as A or C **and** the label is not marked NAS and has no age years, months, days or age statement; the matrix is consulted by category group so a vodka is never asked for an age. A conditional (C) age counts as applicable only when the label's own toggles make the field visible (the same `showsX` rules the label form uses, not a copy of them).
3. **Releases (vintages) that override a label's value.** A label counts as complete for MSRP, Proof or Age when it **has vintages and every one of them has the value**; otherwise its own blank is "missing". (The spec leaves this to the builder; this is the safest reading: it never hides a real gap, and never asks about a label whose vintages already cover it.)
4. **Bottles are asked for price and store only when bought**: acquisition `purchase`, `allocation`, `lottery` or `secondary`. `gift`, `trade` and the other kinds are not. Wishlist and sampled bottles are excluded entirely. Because acquisition defaults to `purchase`, a gift never marked as one is listed, so the price row offers **"It was a gift"** (sets the acquisition, saves nothing else). Date acquired is asked of every owned-collection bottle.
5. **Saves go through the existing in-process save functions**: `patchLabel` (`src/lib/expressions/label-patch.ts`, the partial path the phone and bulk editor use; it validates with the web form's rules) and `updateBottle` (`src/lib/bottles/state.ts`). No new write logic, and no HTTP round trip. This is why labels and bottles are simpler than reference data: partial saves already exist.

## Architecture

- Tabs gain `labels` and `bottles`; the pill row is the page state's `mf` (plan 5). A record missing two things appears under both pills.
- **Queues** are SQL per pill (count and windowed list, owner-scoped, dismissed excluded), joining the category's field group for the matrix rule (decision 2) and aggregating vintages for decision 3 in one grouped query joined in code (the Drizzle correlated-subquery trap).
- **Rows**: money box (MSRP, price paid), proof box (the row shows ABV as you type: ABV is generated from proof, the box computes `proof / 2` for display only), age (years box, or "It's NAS" which sets `isNas`), store picker (the existing store picker component, with create-new left to the bulk editor), date box, "It was a gift".
- Rows link to the bulk editor for anything that is not a clean fix.
- **Dismissals:** scope `missing:labels:<field>` / `missing:bottles:<field>`, key = the record id; deleted with the record's merge (labels: `mergeLabelPair` clears the removed label's `missing:` keys in its transaction, as it already does for TTB; a test pins it).

## Files

- Create: `src/lib/housekeeping/missing-label-rules.ts` (pure: does this category group / toggle state ask for age; matrix lookup), `missing-label-queries.ts`, `missing-bottle-queries.ts`, tests; `src/components/housekeeping/missing-label-row.tsx`, `missing-bottle-row.tsx`; e2e spec and seed.
- Modify: `missing-queries.ts` / `missing-actions.ts` (new kinds), `missing-section.tsx` (tabs and pills), `src/lib/housekeeping/label-merge.ts` (the `missing:` cleanup).

## Tasks

1. **Pure rules (Codex).** `missing-label-rules.ts`: from a category group, the label's toggles and its fields, whether it is asked for Age; exhaustively tested against `LABEL_MATRIX` (a test iterates every group so a change to the matrix cannot silently change the page). Acquisition → "asked for a price/store" predicate.
2. **Label queues (me; DB tests).** MSRP, Proof, Age counts and lists per decisions 2-3, including a label with vintages that all have the value (not listed), one with a gap (listed), NAS, no-age categories, owner scope, dismissals.
3. **Bottle queues (me; DB tests).** Price paid, Store, Date acquired per decision 4; wishlist and sampled excluded; gifts and trades not asked for price/store; owner scope.
4. **Saves and actions (me, mocked tests; Haiku for the action tests).** `fixMissingAction` extended: labels through `patchLabel` (a validation error from the label form's rules is shown plainly), bottles through `updateBottle`, "It was a gift" and "It's NAS" as their own narrow actions. Fields are whitelisted per tab and pill.
5. **UI (me).** Label and bottle rows, pills with counts, notices, Enter-to-next, 390 px. Component tests and a look at 1100 and 390.
6. **e2e + wrap-up (Haiku: seed; me: spec).** Fix an MSRP and see the count drop; proof shows ABV; "It's NAS" removes an age row; a gift stops asking for a price; a bottle's store picks from the picker; "Leave blank" persists; a label whose vintages cover the value is not listed; neighbour specs, mutation checks, full gates, one fresh review, finishing choice.

## Review Focus

The matrix rule is read from `field-matrix.ts`, not copied; owner scoping; a label save cannot clobber unrelated facts (partial patch); decision 3 never hides a real gap; counts equal lists; the gift path changes only the acquisition.

## Out of scope (plan 7)

Mashbill and Distillery pills, sibling suggestions with evidence, Accept / Choose another, inferred distillery links (`expression_distilleries.is_inferred`), and the undisclosed-distillery exclusion.
