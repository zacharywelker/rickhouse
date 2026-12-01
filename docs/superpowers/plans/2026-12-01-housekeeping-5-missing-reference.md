# Housekeeping 5: Missing details, part 1 (distilleries, finishes, stores) Implementation Plan

**Goal:** A fourth Housekeeping section, **Missing details**, with the reference-data tabs first: Distilleries (location; DSP/NOM), Finishes (type), Stores (location). Each row is a small inline fix: type, press Enter, the row saves and focus moves to the next row's box. "Leave blank" / "Not known" records the decision so the record is not listed again.

**Spec:** `docs/superpowers/specs/2026-11-17-tidy-up-page-design.md`, "Missing details". Plan 5 of 7 (6 and 7: labels and bottles, then mashbill/distillery suggestions; see `2026-12-01-housekeeping-6-missing-labels-bottles.md`). Plans 1-4 and 3b are merged.

## Decisions for you (my recommendations are what the plan builds)

1. **How a fix saves.** The admin forms save the **whole row** from a full payload (`RESOURCES[key].save`: `set(values)` from the schema, and an absent field becomes null), so a fix row that sent only `city` would blank the DSP number, notes, company and the rest. There is no partial-update path for reference data. Recommended: a `patchReference(kind, id, changes)` that loads the row, writes it back into the admin form's field shape, overlays the fix, and calls the **existing admin `save`**, so validation, normalisation, slugs and other-names stay in one place. A round-trip test per kind proves every untouched column survives. The alternative (a narrow direct `UPDATE` using `normalizePlace`) is simpler but is the "parallel write logic" the spec rules out.
2. **DSP / NOM only for US and Mexico distilleries.** Other countries have no such number, so listing every Scotch or Irish distillery under "DSP/NOM missing" would be noise. The box's hint follows the country (DSP for the USA, NOM for Mexico).
3. **A distillery counts as located if it has a city, a state or a region** (a Scotch distillery named by region is located). Country alone is not a location (it is required and defaults to the USA).
4. **Defunct distilleries** are left out of the DSP/NOM pill (their numbers are often gone) but stay in Location. "Leave blank" covers any other case.

## Architecture

- **Page state** gains a fourth place: tab `mt`, pill `mf`, offset `mo`, per-page `mp` (default 8). `PageState`, `parsePageState` and `pageHref` already carry three sections; this adds the fourth the same way, so a link in any section keeps the others' places. The window pager and per-page select are reused (both already take a parameter name).
- **What is missing** is computed in SQL per tab and pill (a count query and a windowed list query, offset-based because fixed rows leave the list), owner-scoped, and excluding dismissed records.
- **"Leave blank" storage** is the existing `housekeeping_dismissals` table: scope `missing:<kind>:<field>`, key = the record id. No migration. A dismissal left behind by a merged or deleted record is harmless (its id is never matched again), so nothing is added to the merge or delete paths.
- **Counts on the page's top strip** ("... and N records are missing details") are cheap grouped counts, computed on every visit like the other sections'.
- **Fix rows** are client components. Enter in a box submits; on success the row reports in the section notice list and focus moves to the next row's first box before the refresh removes it (found by a data attribute in the section, not by index). Errors show in the row and keep it.

## Files

- Create: `src/lib/housekeeping/missing-queries.ts`, `src/lib/housekeeping/missing-rules.ts` (pure: which tabs/pills exist, country → number hint), `src/lib/housekeeping/patch-reference.ts`, `src/app/(app)/housekeeping/missing-actions.ts`, `src/components/housekeeping/missing-section.tsx`, `missing-row.tsx`, `missing-tabs.tsx`, tests beside each, `e2e/housekeeping-missing.spec.ts`, `e2e/support/housekeeping-missing.ts`.
- Modify: `page-state.ts` (+ test), `page.tsx` (section and lede), `per-page-select.tsx` / `window-pager.tsx` only if a parameter is missing.

## Tasks (one commit set each; ledger as before)

1. **Page state + pure rules (Codex).** `mt` / `mf` / `mo` / `mp` parse and href (bad values fall back, default per-page omitted from the address); `missing-rules.ts`: the tab and pill list, the country → DSP/NOM hint. Mutation: drop one key from `pageHref` and see tests fail.
2. **Queues (me; DB tests).** `countMissing(ownerId)` for every tab and pill; `listMissing(ownerId, kind, field, offset, limit)`; rules from decisions 2-4; dismissed ids excluded; owner scope; a record missing two things appears under both pills. Scratch-DB integration tests, with the older-suite trap noted (no example label in the DB, run serially).
3. **Saving (me).** `patchReference` with a serialiser per kind (distillery, finish, store) and a **round-trip test per kind** that changes one field and asserts every other column is unchanged. Store collisions (unique name + place) return a clear message pointing to Duplicates. `leaveBlank(ownerId, kind, field, id)` writes the dismissal.
4. **Actions (me or Haiku; mocked store).** `fixMissingAction({kind, field, id, values})` and `leaveBlankAction`: account from the session, kind/field/id validated, `values` validated per field (state via `normalizePlace`, number length), unknown fields refused, errors generic. Tests as for TTB's action.
5. **UI (me).** Section, tabs with counts, pills for distilleries, per-row boxes by field (city + state; one DSP/NOM box with the country hint; finish type picker with "Leave as Other"; store city + state with "It's online"), Enter-to-next, notices, pager and per-page, 390 px layout. Component tests (static markup) and a look at 1100 and 390 px.
6. **e2e + wrap-up (Haiku: seed and helpers; me: spec).** Cases: counts and pills; Enter saves and focus lands on the next row's box; the saved row leaves and a notice stays; a store collision says so; "Leave blank" is gone after a reload; another tab's already-fixed row says so; each section keeps its place. Neighbour specs, mutation checks, full gates in a clean shell, one fresh review, finishing choice.

## Review Focus

Owner scoping on every query and action; the round-trip tests (no column lost on any save); a stale tab never writes over a record that changed; Enter/focus behaviour with the refresh; a fix cannot reach a field outside the tab's own; counts equal the lists; tests that pass with the rule broken.

## Out of scope

Labels and bottles (plans 6-7); merging from here (a collision points to Duplicates); making the finish type column nullable (spec: not proposed).
