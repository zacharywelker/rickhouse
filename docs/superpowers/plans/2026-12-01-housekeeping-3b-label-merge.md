# Housekeeping 3b: Likely duplicate labels, with a facts picker Implementation Plan

**Goal:** A "Labels" tab in the Duplicates section, listing labels that look like the same product entered twice, with a card that lets the owner pick the survivor, choose which facts to carry over from the other label, and merge. Reuses `mergeLabels` (the iOS route's engine) and this section's dismissal, count and log machinery.

**Spec:** `docs/superpowers/specs/2026-11-17-tidy-up-page-design.md`, "Duplicates" (Labels bullet). Plan 3 (`2026-11-21-housekeeping-3-duplicates.md`, merged as #387) deferred this because the web has no facts picker. Plan 3b of 7.

## Decisions for you (my recommendations are what the plan builds)

1. **What counts as a likely duplicate label.** The spec says "the existing label match", but the only existing matcher (`label-search.ts`) is a search, not a pairing rule. Recommended: **two labels of the same brand** whose names match by the page's existing rule (same name apart from spacing/punctuation, same once filler words like "Bourbon", "Whiskey", "Straight" are dropped, or a typo apart with every digit agreeing, so "10 Year" never pairs with "12 Year"). Category may differ (a wrong category is a common cause of a duplicate). **Not** across brands: merging keeps the survivor's brand, and the same words under two brands are usually two products.
2. **What the merge does not carry over.** `mergeLabels` moves bottles, tastings, older names, releases and approvals, and lets the owner keep the other label's category, proof, age, size, MSRP and UPC. It **deletes the other label's distilleries, mashbills and finishes** (spec 2026-10-08, section 4). Recommended: leave that as is, and say so on the card ("Its distilleries, mashbills and finishes are not carried over") with the counts, so nothing is lost silently. Carrying lists over when the survivor has none is a real improvement but changes the shared engine and iOS behaviour; I'd make it its own change.
3. **Default survivor:** the label with more bottles (ties: the one with more filled facts, then the lower id), same rule as the other kinds ("the busier one").

## Architecture

- `labels` becomes a ninth-plus-one `DuplicateKind` (first in the tab order, as in the spec). Counts, listing, dismissals ("Not a duplicate"), and the section/tab/URL plumbing then come for free.
- Label pairs use `findNamePairs` per brand. The existing `group` check (ingredients pair only within a kind) is widened to labels, with the brand id as the group.
- Merging does **not** go through the generic relink handlers. `mergeReference` hands the `labels` kind to `mergeLabels` inside one transaction. `mergeLabels` gains an optional `inside(tx)` hook so the log row and dismissal cleanup are in the same transaction as the merge (a merge that succeeded but was not logged is the failure to avoid). The iOS route passes no hook and is unchanged.
- The picker only offers a fact where the other label has a value that differs from the survivor's. `mergeLabels` copies the source value even if null, so the server refuses to keep a fact the other label has no value for (otherwise a stale tab could blank the survivor's proof).
- No migration: `housekeeping_merges.kind` and `housekeeping_dismissals.scope` are text.

## Files

- Create: `src/components/housekeeping/label-facts-picker.tsx`, `src/lib/housekeeping/label-merge.ts` (preview, facts, default survivor), tests beside each.
- Modify: `duplicate-kinds.ts`, `pair-detection.ts`, `duplicate-queries.ts`, `merge-reference.ts`, `adoption.ts`, `src/lib/expressions/merge.ts` (hook only), `duplicate-actions.ts`, `duplicate-pair-card.tsx`, `duplicates-section.tsx`, `page.tsx`, `housekeeping-duplicates.spec.ts` + its seed.

## Tasks (one commit set each; ledger as before)

1. **Label pairs (pure; Codex candidate).** `FILLER_WORDS.labels`, `KIND_LABELS.labels = "Labels"`, widen the group check, tests: same brand pairs, different brand never, digits must agree, filler words, plural, ranking. Mutation: drop the group check and see cross-brand pairs appear.
2. **Kind plumbing.** Add `labels` to `DUPLICATE_KINDS` (first), every `Record<DuplicateKind,…>` (compiler finds them), `load()` for labels (uses = bottle count; detail = category, proof, size; `row` carries the keepable facts and the counts that will not carry over). Integration test on a scratch DB: pairs found, owner-scoped, dismissed pair gone, counts match the tab.
3. **The merge.** `mergeLabels(..., inside?)`; `previewMerge` for labels (moves: bottles, tastings, older names, releases, approvals; not carried: distilleries, mashbills, finishes; `blocked` never); `mergeReference` labels path with log + `clearDismissalsFor` + removing the removed label's `ttb` dismissal. Integration tests: everything `mergeLabels` promises still holds, log row written once, rollback leaves no log row, photo files removed only after commit, other owner's label refused.
4. **The action.** `mergePairAction` gains `keep: string[]`, validated against `KEEPABLE_FACTS` and against the facts actually offered (a fact the other label lacks is ignored, not applied). Unit tests with the mocked store, as for TTB.
5. **The card.** For labels, a picker under the pair: one row per fact that differs, "Keep <survivor's value>" / "Take <other's value>", defaulting to the survivor's except where the survivor has none (then the other's). The not-carried line. Swapping the survivor re-derives the picker. Component tests, then look at it at 1100px and 390px.
6. **e2e + wrap-up.** Seed two near-identical labels under one brand with differing proof and a bottle each, one pair across brands (must not list), one dismissed. Cases: lists with reason; picking the other's proof changes the survivor; merge asks once; log and notice; cross-brand absent; stale tab says already merged. Neighbour specs (duplicates, photos, ttb), mutation checks, full gates in a clean shell, one fresh review, finishing choice.

## Review Focus

Owner scoping on every query and on the action; a stale tab (label already merged or deleted) never writes; `keep` cannot null a survivor fact; merge + log atomic; the iOS route's behaviour unchanged; labels' tab count equals the list; tests that would still pass with the rule broken.

## Out of scope

Carrying distillery/mashbill/finish lists over (decision 2); cross-brand label merges; undo.
