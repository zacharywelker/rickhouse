# Labels List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the `/expressions` table with the approved Labels list: a server-paged brand index with per-spirit Details, filters, Incomplete, foldable groups, a jump rail and vintage panels.

**Architecture:** Pure, unit-tested modules do the thinking (title case, category display, ranges, Details, gap rules, URL state, rail maths). A new `queryLabelList` composes them with Postgres. Thin React components render a `LabelListPage` and keep interaction state in a "model" module (the repo's pattern, e.g. `finish-picker-model.ts`). The Bulk editor keeps using the old `queryExpressions`, `parseLabelFilters` and `columns.ts`, which this plan does not change.

**Tech Stack:** Next.js (App Router, server components and actions), TypeScript, Drizzle on Postgres, Vitest (static-markup component tests, opt-in `*.integration.test.ts`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-labels-list-design.md` (approved 2026-12-08), with its mockup at `docs/superpowers/specs/2026-12-08-labels-list-design/labels-list-mockup.html`. Read both before Task 1; section numbers below ("5.4") are the spec's.

## Global Constraints

- Defaults: group **Brand**, sort label name ascending, **50 per page**; page sizes `25, 50, 100, 250` (`PAGE_SIZES` in `src/lib/expressions/filters.ts`).
- Columns, in order: Label (Brand · Label), Category, Details, Proof, MSRP, Own. No column picker. No Owned / Not Owned filter. Own is only a count ("×N", regular weight, blank when 0); no individual-bottle information anywhere, including vintage rows.
- Values and controls are Title Case (`titleCase`, 5.5); running sentences stay sentence case. Anything not filled in is **blank, never a dash**.
- Jump rail: Brand grouping always; no grouping sorted by Brand, Label, Proof or MSRP; **never** for Details, Category, Own or Category grouping (5.11).
- Vintage panel: up to **four** vintages, background `#F5EBD2`, text contrast ≥ 7:1 (ink) and ≥ 4.5:1 (secondary) (5.14).
- Do not change the behaviour of `queryExpressions`, `parseLabelFilters`, `serialiseLabelFilters` or `src/lib/expressions/columns.ts` (the Bulk editor uses them: `src/lib/bulk-editor/load.ts`, `fields.ts`).
- Build on whatever tokens ship (issue #483 is separate). Add the new colours as CSS variables; never hard-code them in components.
- CI does not run DB-backed or Playwright suites. Run them against a scratch database `rickhouse_labellist_test` (assert the name in `beforeAll`, copy the guard in `src/lib/housekeeping/__tests__/photo-queries.integration.test.ts:1-42`) and put the pass counts in the PR.
- No migration is needed. If one becomes necessary, hand-write it (`drizzle-kit generate` fails in this repo).

## Review Focus

Failure modes the spec implies; each has its test in the named task.
1. A group that ends exactly on a page boundary must not repeat its heading as "continued"; one that spans the boundary must (Task 7).
2. A vintage with blank proof/MSRP/age inherits the label's value; a single vintage or all-blank vintages must give a single value, not a range (Task 3).
3. A page number past the end after a filter narrows the list must clamp to the last page, and an empty result must render an empty state, not an error (Task 7).
4. Brand and label names that start with a digit, an accent or an apostrophe ("1792", "Éire", "'Tis") must land in the right rail bucket (`#`, `E`, and the next letter) (Task 8).
5. A category whose slug the Details table does not know must render with blank Details, never throw (Task 4).

**Needs an owner decision (the approved spec is silent):** "Single Barrel" is not a label fact in the schema; it lives on bottles (`src/db/schema.ts` ~717). This plan derives it as "any of the owner's bottles of this label is flagged single barrel", so it never shows for a label with no bottles (Task 7). Confirm at plan review, or choose a label-level flag instead (a data change, not in this plan).

## File Structure

New, all under `src/lib/expressions/` unless noted: `title-case.ts`, `list-category.ts`, `list-ranges.ts`, `list-details.ts`, `incomplete.ts`, `list-types.ts` (shared types and URL state), `list-queries.ts`, `list-rail.ts`, `list-model.ts` (fold and popover state). New components under `src/components/expressions/`: `label-list-filters.tsx`, `label-list-table.tsx`, `label-list-rail.tsx`, `label-list-pager.tsx`. New action: `src/app/(app)/expressions/vintage-actions.ts`. Modified: `src/lib/housekeeping/missing-label-rules.ts` (key-fact rule), `src/lib/expressions/filters.ts` (export `first`, `idList`), `src/lib/expressions/queries.ts` (extract `labelClauses`), `src/app/(app)/expressions/page.tsx`, `src/app/globals.css`. Deleted at the end of Task 13: `label-table.tsx`, `label-table-body.tsx`, `label-filter-bar.tsx`, `label-pagination.tsx`, `use-label-filters.ts` (used only by the old page; `column-picker.tsx` in `components/bulk/` stays).

## Setup (once, before Task 1)

- [ ] **Step 1: Check nothing already covers this.** `git fetch origin`; `git ls-remote origin 'refs/heads/claude/*'` and `gh pr list --state all --search "labels list"`. If a matching branch or PR exists, build on it instead of starting a new one.
- [ ] **Step 2: Make a dedicated worktree** (the primary checkout is shared): `git worktree add .claude/worktrees/labels-list -b claude/labels-list-394 origin/main`, then inside it `rm -rf node_modules && npm ci` (a copied `node_modules` can hold a stale zod and break every save). Copy in the approved spec, its mockup folder and this plan from the worktree where they were written (`bridge-cse_01QZZCFPViWN66vYigKP67CE`, uncommitted): `docs/superpowers/specs/2026-12-08-labels-list-design.md`, `docs/superpowers/specs/2026-12-08-labels-list-design/`, `docs/superpowers/plans/2026-12-08-labels-list.md`. Commit them as `docs(labels): list design and plan (#394)`.
- [ ] **Step 3: Baseline.** `npm run typecheck && npx vitest run src/lib/expressions src/lib/bulk-editor` must be green before any change.
- [ ] **Step 4: Scratch database.** In the `rickhouse-db` container create `rickhouse_labellist_test` (never use `rickhouse`). Point a **copy** of `.env` at it, assert the database name in the copy, and run `scripts/migrate.ts` then `scripts/reset.ts` with `env -i PATH="$PATH" HOME="$HOME" node --env-file=<copy> --import tsx …` (a variable already set in your shell silently wins over an env file, and `reset.ts` empties whatever database it points at). Drop the database when the work is done.

---

### Task 1: Title Case

**Files:** Create `src/lib/expressions/title-case.ts`; Test `src/lib/expressions/__tests__/title-case.test.ts`.

**Interfaces:** Produces `export function titleCase(text: string): string`.

- [ ] **Step 1: Write the failing test.** `it.each` over these pairs (all verified against the mockup): `"pays d'auge"→"Pays d'auge"`, `"Pays d'Auge"→"Pays d'Auge"`, `"Hors d'Âge"→"Hors d'Âge"`, `"eau de vie"→"Eau de Vie"`, `"cask strength"→"Cask Strength"`, `"bottled-in-bond"→"Bottled-in-Bond"`, `"Bottled-in-Bond"→"Bottled-in-Bond"`, `"madurado en vidrio"→"Madurado en Vidrio"`, `"aged / base"→"Aged / Base"`, `"spiced / flavored rum"→"Spiced / Flavored Rum"`, `"medium-bodied"→"Medium-Bodied"`, `"NAS · 12 yr · Kentucky"` unchanged, `"6–7 yr"` unchanged, `"VSOP · France"` unchanged, `"vanilla, cinnamon"→"Vanilla, Cinnamon"`, `"the old tom"→"The Old Tom"`. Plus: `titleCase("")===""`, and `titleCase(titleCase(x))===titleCase(x)` for every input.
- [ ] **Step 2: Run** `npx vitest run src/lib/expressions/__tests__/title-case.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `titleCase` per 5.5.** Split on spaces; keep a token untouched if it contains a digit, equals `yr`, `·`, `/` or `–`, has a capital after its first letter, starts with two capitals, or starts with an elision (`d'`, `l'`); otherwise capitalise each hyphen-separated part, except these small words when not first: a an and as at but by de del en for in of on or the to vs.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(labels): titleCase for list values`.

### Task 2: Display category and palette

**Files:** Create `src/lib/expressions/list-category.ts`; Modify `src/app/globals.css` (add `--category-<key>` variables for the 16 values in `DESIGN.md` 3.2, same value light and dark, dark is undecided); Test `src/lib/expressions/__tests__/list-category.test.ts`.

**Interfaces:** Produces
```ts
export type PaletteKey = "bourbon" | "rye" | "american-whiskey" | "scotch" | "irish-whiskey" | "canadian-whiskey" | "japanese-whiskey" | "international-whiskey" | "rum" | "agave" | "brandy" | "gin" | "vodka" | "amaro" | "liqueur" | "other";
export type ListCategory = { name: string; paletteKey: PaletteKey; family: Family };
export type Family = "Whiskey" | "Rum" | "Agave" | "Brandy" | "Gin" | "Vodka" | "Amaro" | "Liqueur" | "Other";
export const FAMILY_ORDER: readonly Family[]; // Whiskey, Rum, Agave, Brandy, Gin, Vodka, Amaro, Liqueur, Other
export function listCategory(c: { name: string; slug: string; parentName: string | null; parentSlug: string | null }): ListCategory;
export function categorySortRank(c: ListCategory): number; // family order, then name; used for Category grouping (5.9)
export const paletteVar = (key: PaletteKey): string => `var(--category-${key})`;
```

- [ ] **Step 1: Write the failing test.** Table-driven over every slug in `drizzle/0047_spirit_category_tree.sql` and `0055_category_tree.sql`. Assertions: children of `scotch` and `irish-whiskey` return the **parent's** name (`"Scotch"`, `"Irish Whiskey"`) with keys `scotch`/`irish-whiskey`; children of `american-whiskey` return their own name, with `bourbon`→`bourbon`, `rye`→`rye`, and `tennessee`, `american-single-malt`, `corn-whiskey`, `wheat-whiskey`, `light-whiskey`→`american-whiskey`; `cachaca`, `agricole`, `spiced-rum`→own name, key `rum`; `tequila`, `mezcal`→own name, key `agave`; `cognac`…`eau-de-vie`→own name, key `brandy`; `genever`→key `gin`; `flavored-vodka`→key `vodka`; liqueur children→key `liqueur`; `absinthe`, `akvavit`, `shochu`→key `other`; `canadian-whisky`/`japanese`→their keys, `international` and `flavored-whisky`→`international-whiskey`. Plus: every `PaletteKey` has a `--category-<key>` line in `src/app/globals.css` (read the file in the test).
- [ ] **Step 2: Run** `npx vitest run src/lib/expressions/__tests__/list-category.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the mapping and add the CSS variables. Use the stored category names as given (e.g. "Canadian Whisky"); never rename (spec 7.2).
- [ ] **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(labels): display category and palette keys`.

### Task 3: Ranges and age text

**Files:** Create `src/lib/expressions/list-ranges.ts`; Test `src/lib/expressions/__tests__/list-ranges.test.ts`.

**Interfaces:** Produces
```ts
export type NumRange = { min: number | null; max: number | null };
export function mergeRange(label: number | null, vintages: ReadonlyArray<number | null>): NumRange; // blank vintage inherits the label
export function formatProofRange(r: NumRange): string | null; // "93", "121.4–129.0" (one decimal throughout if any member has one)
export function formatMsrpRange(r: NumRange): string | null;  // "$64.99", "$89.99–$99.99"
export function rangeSortValue(r: NumRange, desc: boolean): number | null; // top when desc, bottom when asc
export type AgeFact = { years: number | null; isNas: boolean };
export function formatAgeRange(label: AgeFact, vintages: ReadonlyArray<AgeFact | null>): string | null; // "NAS", "12 yr", "6–7 yr", "NAS–8 yr"
```

- [ ] **Step 1: Write the failing tests.** `mergeRange(124.7,[129,126.8,null])` → `{min:124.7,max:129}`; `mergeRange(90,[])` → `{90,90}`; `mergeRange(null,[null])` → `{null,null}`; a single vintage equal to the label → one value (Review Focus 2); `formatProofRange({min:121.4,max:129})` → `"121.4–129.0"`; `{93,93}` → `"93"`; `{null,null}` → `null`; MSRP `{89.99,99.99}` → `"$89.99–$99.99"`; `rangeSortValue({121.4,129},true)===129` and `(…,false)===121.4`; `formatAgeRange({years:6,isNas:false},[{years:7},{years:6}])` → `"6–7 yr"`; label NAS with an 8-year vintage → `"NAS–8 yr"`; all NAS → `"NAS"`; no age at all → `null`.
- [ ] **Step 2: Run** `npx vitest run src/lib/expressions/__tests__/list-ranges.test.ts`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(labels): ranges and age text`.

### Task 4: Details per spirit

**Files:** Create `src/lib/expressions/list-details.ts`; Test `src/lib/expressions/__tests__/list-details.test.ts`.

**Interfaces:** Consumes `titleCase` (Task 1), `listCategory` (Task 2), `formatAgeRange` (Task 3), `strengthTier` and `STRENGTH_TIER_LABELS` (`src/lib/expressions/rules.ts`, derive Navy Strength / Overproof from proof; do not add a flag), `INGREDIENT_KIND_LABELS` kinds from `src/lib/expressions/ingredient-rules.ts`. Produces
```ts
export type DetailsInput = {
  slug: string; parentSlug: string | null; fieldGroup: FieldGroup; proof: string | null;
  isBottledInBond: boolean; isCaskStrength: boolean; singleBarrel: boolean; peatStatus: string | null;
  isNas: boolean; ageText: string | null; // already from formatAgeRange
  isAged: boolean | null; tequilaClass: string | null; mezcalProduction: string | null; brandyGrade: string | null; brandyVintageYear: number | null;
  calvadosAppellation: string | null; ginStyle: string | null; amaroStyle: string | null; molassesOrCane: string | null;
  scotchRegions: string[] | null; originCountry: string | null; originRegion: string | null;
  ingredients: ReadonlyArray<{ kind: IngredientKind; name: string }>; mainGrain: string | null; subtypeName: string | null; // subtype for Scotch/Irish (e.g. "Single Malt")
};
export type ListDetails = { facts: string[]; origin: string | null }; // Title Cased; absent facts are omitted, never ""
export function mainGrain(grains: ReadonlyArray<{ grain: string; percent: number }>): string | null; // largest share; ties by input order
export function listDetails(input: DetailsInput): ListDetails;
```

- [ ] **Step 1: Write the failing tests**, one `describe` per row of spec 5.4, each asserting the exact `facts` array and `origin`. Examples: bourbon `{isBottledInBond,isCaskStrength,singleBarrel,ageText:"6 yr"}` → `["Bottled-in-Bond","Cask Strength","Single Barrel","6 yr"]`, origin = `originRegion`; no `"Straight"` for any American kind; American single malt never `"Peated"` even if `peatStatus==="peated"`; Scotch single malt peated cask strength 16 yr → `["Single Malt","Peated","Cask Strength","16 yr"]`, origin from `scotchRegions`; Irish never Peated; Canadian → `[mainGrain, "Cask Strength","Single Barrel", age]`; Japanese/International: no Single Barrel, no Peated; flavored whisky → flavor first; rum aged at 114 proof → `["Molasses","8 yr","Overproof"]`, unaged rum has no age fact; rhum agricole/cachaça base `"Cane Juice"`; spiced rum with no flavors → `["Molasses","Spiced"]`; tequila → `[class]` and `origin === null`; mezcal → `["Ancestral","Joven","Espadín"]` (production, class, maguey) with `originRegion`; cognac `["VSOP"]`; armagnac Millésime with year → `["Millésime 1998"]`; calvados → `[appellation, grade]`; pisco; eau de vie `["Pear"]`; apple brandy `[]`; gin style, genever class; vodka base; flavored vodka `["Citrus"]` (Citron); amaro style; liqueur `["Orange"]` and `["Coffee","Cream"]` for a cream liqueur; absinthe/akvavit botanicals; shochu base. **Review Focus 5:** an unknown slug with unknown field group returns `{facts:[],origin:null}` without throwing. Blank inputs (`null`, `""`) never produce empty strings in `facts`.
- [ ] **Step 2: Run** `npx vitest run src/lib/expressions/__tests__/list-details.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** a per-kind table keyed on `slug`/`parentSlug`/`fieldGroup`, applying `titleCase` once at the end. Origin precedence per 5.4: State (American, mezcal) = `originRegion`; Region (Scotch) = `scotchRegions`; Region (brandy) = `originRegion ?? originCountry`; otherwise `originCountry`; Tequila none. Ingredient-backed facts use the ingredient kind: maguey→`maguey`, rum base→`rum_base` (fall back to `molassesOrCane`), vodka base→`vodka_base`, flavors→`flavor`, botanicals→`botanical`, shochu base→`distillate` (**verify against the seed in Task 7's integration test; adjust the kind here if wrong**).
- [ ] **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(labels): per-spirit Details`.

### Task 5: Gap rules (Incomplete)

**Files:** Modify `src/lib/housekeeping/missing-label-rules.ts` (add the key-fact rule, shared with issue #485); Create `src/lib/expressions/incomplete.ts`; Test `src/lib/housekeeping/__tests__/key-fact-rule.test.ts`, `src/lib/expressions/__tests__/incomplete.integration.test.ts`.

**Interfaces:** Produces
```ts
// missing-label-rules.ts
export type KeyFactInput = { slug: string; parentSlug: string | null; fieldGroup: FieldGroup; tequilaClass: string | null; mezcalProduction: string | null; brandyGrade: string | null; calvadosAppellation: string | null; ginStyle: string | null; amaroStyle: string | null; isAged: boolean | null; ingredientKinds: ReadonlySet<IngredientKind> };
export function keyFactName(input: KeyFactInput): string | null; // "Class" | "Designation" | "Appellation" | "Style" | "Flavor" | "Base" | "Botanicals" | null (whiskey, apple brandy)
export function labelLacksKeyFact(input: KeyFactInput): boolean;
// incomplete.ts
export type GapKind = "photo" | "msrp" | "proof" | "age" | "mashbill" | "distillery" | "fact";
export const GAP_KINDS: readonly GapKind[];
export async function labelGaps(ownerId: number): Promise<Map<number, GapKind[]>>; // every label with at least one gap, honouring "Leave blank"
```

- [ ] **Step 1: Write the failing tests.** Unit: a tequila with no class lacks its key fact, named `"Class"`; with a class it does not; whiskey and apple brandy return `keyFactName === null` and never lack one; liqueur lacks it unless a `flavor` ingredient exists; vodka needs `vodka_base` or `flavor`; gin genever uses class. Integration (skipIf no `DATABASE_URL`, name guard): seed labels so each of the seven kinds fires once, plus one with no gaps; assert `labelGaps` returns exactly the expected kinds; a label dismissed with "Leave blank" in Housekeeping is excluded for that kind (use `listDismissed` and `missingScope` from `src/lib/housekeeping/`); another owner's labels never appear.
- [ ] **Step 2: Run** `npx vitest run src/lib/housekeeping/__tests__/key-fact-rule.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The five existing kinds call the existing `labelGapIds(ownerId, field)` (`src/lib/housekeeping/missing-record-queries.ts:35`); `photo` is `expressions.photo_path` blank; `fact` runs `labelLacksKeyFact` over one narrow select of the owner's labels. Do **not** add `fact` to Housekeeping's `MISSING_FIELDS`; that is issue #485.
- [ ] **Step 4: Run the unit test, then the integration test** against the scratch DB. Expected: PASS. **Step 5: Commit** `feat(labels): shared gap rules and labelGaps`.

### Task 6: Shared types and URL state

**Files:** Create `src/lib/expressions/list-types.ts`; Modify `src/lib/expressions/filters.ts` (export the existing private helpers `first` and `idList`; no behaviour change); Test `src/lib/expressions/__tests__/list-state.test.ts`.

**Interfaces:** Produces
```ts
export type ListGroup = "brand" | "category" | "none";
export type ListSort = "brand" | "name" | "category" | "details" | "proof" | "msrp" | "bottles";
export type LabelListState = { q: string | null; brandIds: number[]; categoryIds: number[]; incomplete: "any" | GapKind[] | null; sort: ListSort; desc: boolean; page: number; pageSize: number; group: ListGroup };
export const DEFAULT_LIST_STATE: LabelListState; // group "brand", sort "brand" ascending (under Brand grouping that orders labels by name inside each brand), page 1, pageSize 50, no filters
export function parseListState(params: Record<string, string | string[] | undefined>): LabelListState;
export function serialiseListState(state: LabelListState): string; // omits defaults
export type RailItem = { label: string; page: number; rowId: number | null; groupKey: string | null };
export type LabelListRow = { id: number; groupKey: string | null; brand: string; brandId: number; name: string; category: ListCategory; details: ListDetails; proofText: string | null; msrpText: string | null; bottleCount: number; vintageCount: number; gaps: GapKind[] };
export type LabelListGroup = { key: string; name: string; paletteKey: PaletteKey | null; total: number; continued: boolean };
export type LabelListPage = { rows: LabelListRow[]; groups: LabelListGroup[]; total: number; pageCount: number; page: number; rail: { caption: string | null; items: RailItem[] }; gapCounts: Record<GapKind, number> };
```

- [ ] **Step 1: Write the failing tests.** Parse/serialise round-trips; defaults produce an empty query string; `?group=none&sort=proof&dir=desc&size=100&page=3&inc=photo,fact&category=1,2&brand=5` parses exactly; `inc=any` → `"any"`; unknown values fall back to defaults; old bookmarks still parse: `sort=age` → `"details"`, `sort=name` stays `"name"`, a stray `cols=` is ignored.
- [ ] **Step 2: Run** `npx vitest run src/lib/expressions/__tests__/list-state.test.ts`. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(labels): list state and shared types`.

### Task 7: The list query

**Files:** Create `src/lib/expressions/list-queries.ts`; Modify `src/lib/expressions/queries.ts` (extract the clause-building at lines ~246-257 into `export async function labelClauses(filters: Pick<LabelFilters,"q"|"brandIds"|"categoryIds">, ownerId: number)`, and have `queryExpressions` call it, no behaviour change); Test `src/lib/expressions/__tests__/list-queries.integration.test.ts`.

**Interfaces:** Consumes Tasks 2-6 and `linksFor` (`queries.ts`). Produces
```ts
export async function queryLabelList(state: LabelListState, ownerId: number): Promise<LabelListPage>; // fills gapCounts from labelGaps; rail is {caption:null,items:[]} until Task 8
export async function labelFacets(ownerId: number): Promise<{ categories: Array<{ id: number; category: ListCategory; count: number }>; brands: Array<{ id: number; name: string; count: number }> }>; // unfiltered counts for the Category and Brand lists, sorted by categorySortRank and name
```

- [ ] **Step 1: Write the failing integration tests** (scratch DB `rickhouse_labellist_test`; seed the tree via the migrations; ~60 labels across brands and categories). Assert: default state returns 50 rows ordered brand A–Z then label name; `groups` lists each brand on the page with `total` = its labels in the **filtered** set and `continued===true` only for a first group that began on the previous page (**Review Focus 1**, include the exact-boundary case); `rows[i].groupKey` matches; sorting by `proof` desc orders by the **top** of each label's vintage range, `NULLS LAST`; by `bottles` orders by owned count; by `details` orders by category rank then the Details text; `group:"category"` orders by `categorySortRank`; `incomplete:"any"` returns only labels in `labelGaps`, and `["photo"]` only those; `categoryIds` and `brandIds` combine with `q`; `page` beyond the end clamps and an empty result returns `rows:[]`, `pageCount:1` (**Review Focus 3**); `vintageCount` and `proofText`/`msrpText` show ranges per Task 3 (a vintage with blank proof inherits); `bottleCount` is the count of **this owner's** bottles; `details.facts` includes `"Single Barrel"` only when one of the owner's bottles of that label has `isSingleBarrel` (**owner decision above**); `labelFacets` returns unfiltered counts (each category and brand once, counts equal the seeded labels, sorted by `categorySortRank` and name); another owner's labels never appear; the Details ingredient kinds from Task 4 match the seeded ingredients (fix Task 4's `distillate` assumption here if it fails).
- [ ] **Step 2: Run** `DATABASE_URL=<scratch> npx vitest run src/lib/expressions/__tests__/list-queries.integration.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `queryLabelList`.** Reuse `labelClauses` plus an `inArray` on the gap ids; select the rows with the category parent (self-join `categories` on `parentId`), `bottleCount`, a `singleBarrel` EXISTS, vintage aggregates (`count`, min/max of the release `proof`/`msrp`/age via `expressionReleases`, blank = inherit) and `mainGrain` from the label's first mashbill grains; call `linksFor` for ingredients; build `facts` with `listDetails`. Order by the sort key then `brands.name, expressions.name`, with `LIMIT/OFFSET`. Compute each page group's `total` with one grouped count over the same clauses.
- [ ] **Step 4: Run the test.** Expected: PASS. Also run `npx vitest run src/lib/bulk-editor` and the Bulk editor parity test to prove `queryExpressions` is unchanged.
- [ ] **Step 5: Commit** `feat(labels): queryLabelList`.

### Task 8: The jump rail

**Files:** Create `src/lib/expressions/list-rail.ts`; add its server half to `list-queries.ts`; Test `src/lib/expressions/__tests__/list-rail.test.ts` and extend the Task 7 integration test.

**Interfaces:** Produces
```ts
export function railBucket(name: string): string; // "A".."Z" or "#"; strips accents and leading apostrophes/quotes
export function buildLetterRail(counts: ReadonlyArray<{ bucket: string; firstRowId: number; firstGroupKey: string | null; before: number }>, pageSize: number, desc: boolean): RailItem[];
export const MSRP_TICKS: readonly number[]; // 10,15,20,25,30,40,50,60,75,100,125,150,200,250,300,400,500
export function buildValueRail(kind: "proof" | "msrp", min: number, max: number, offsets: (tick: number) => { before: number; rowId: number } | null, pageSize: number, desc: boolean): RailItem[];
export function railCaption(state: LabelListState): string | null; // null for Details, Category, Own, Category grouping
```

- [ ] **Step 1: Write the failing tests.** `railBucket("1792")==="#"`, `("Éire")==="E"`, `("'Tis")==="T"`, `("Blanton's")==="B"` (**Review Focus 4**); `buildLetterRail` returns Z–A when `desc`, puts `#` first when ascending and last when descending, and gives a letter's `page` as `floor(before/pageSize)+1`; `buildValueRail("proof",23,131.8,…)` spans `20…140` in steps of 10 and drops ticks with no row; descending runs highest first; `railCaption` is `null` for sorts `details`, `category`, `bottles` and for `group:"category"`, `"Brand"` for brand grouping, `"Label"`/`"Brand"` for no grouping sorted by name/brand, `"Proof"`/`"MSRP"`. Integration: clicking-equivalent check that the row `rowId` of each tick sits at or below (desc) or at or above (asc) the tick value and the previous row does not.
- [ ] **Step 2: Run** `npx vitest run src/lib/expressions/__tests__/list-rail.test.ts`. Expected: FAIL. **Step 3: Implement** the pure functions, then fill `LabelListPage.rail` in `queryLabelList` from one grouped count (letters) or `count(*) filter (where key <= tick)` (ticks) under the same clauses. **Step 4: Run both tests.** Expected: PASS. **Step 5: Commit** `feat(labels): jump rail`.

### Task 9: Vintage rows on demand

**Files:** Create `src/app/(app)/expressions/vintage-actions.ts`; Test `src/lib/expressions/__tests__/list-vintages.integration.test.ts`.

**Interfaces:** Produces `export type VintageRow = { id: number; name: string; note: string | null; detailsText: string; originText: string | null; proofText: string | null; msrpText: string | null; hasPhoto: boolean; photoThumbPath: string | null; overrides: { proof: boolean; msrp: boolean } }` and `export async function loadVintagesAction(expressionId: number): Promise<{ rows: VintageRow[]; more: number }>` (four rows, `more` = the rest).

- [ ] **Step 1: Write the failing integration test.** A label with six vintages returns four rows in `position` order and `more===2`; each `detailsText` is the label's Details with that vintage's age (e.g. `"Cask Strength · 7 yr"`); `overrides.proof` is true only when the vintage sets its own proof; blank values inherit; no bottle data in any field; a label owned by another owner returns `{rows:[],more:0}`.
- [ ] **Step 2: Run** (scratch DB). Expected: FAIL. **Step 3: Implement** with `requireSession()` and `expressionReleaseList` (`src/lib/releases-store.ts:135`), reusing `listDetails`. **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(labels): vintage rows action`.

### Task 10: Interaction model

**Files:** Create `src/lib/expressions/list-model.ts`; Test `src/lib/expressions/__tests__/list-model.test.ts`.

**Interfaces:** Produces
```ts
export type FoldState = Readonly<Record<string, true>>;
export function toggleFold(s: FoldState, key: string): FoldState;
export function foldAll(s: FoldState, keys: readonly string[]): FoldState;
export function foldToggleLabel(s: FoldState, keys: readonly string[]): "Collapse All" | "Expand All" | null; // null when there are no groups
export function unfoldFor(s: FoldState, key: string | null): FoldState; // rail jump opens its group
export type ChipText = { label: "Category" | "Brand" | "Incomplete"; suffix: string | null; active: boolean };
export function chipText(kind: ChipText["label"], names: readonly string[], incomplete?: LabelListState["incomplete"]): ChipText; // "Category · Scotch", "Category · 2", "Incomplete · any", "Incomplete · 2"
```

- [ ] **Step 1: Write the failing tests** for each function (fold, fold-all flips to "Expand All" when every key is folded, null when no keys, `unfoldFor(null)` unchanged, chip texts exactly as above). **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(labels): fold and chip model`.

### Task 11: Filter row

**Files:** Create `src/components/expressions/label-list-filters.tsx` (client); add the state hook `useLabelListState` in the same file (writes `serialiseListState` to the URL, any change except `page` resets to page 1, same as the old `use-label-filters.ts`); Test `src/components/expressions/__tests__/label-list-filters.test.tsx` (static markup).

**Interfaces:** Consumes `LabelListState`, `chipText`, `listCategory`, `FAMILY_ORDER`, `gapCounts`. Produces `export function LabelListFilters(props: { state: LabelListState; categories: Array<{ id: number; category: ListCategory; count: number }>; brands: Array<{ id: number; name: string; count: number }>; gapCounts: Record<GapKind, number>; total: number }): JSX.Element`.

- [ ] **Step 1: Write the failing test** (`renderToStaticMarkup`): exactly three chips (Category, Brand, Incomplete) and no Owned control; with `categoryIds:[1]` the chip reads `Category · Scotch`; the Incomplete list is Title Case ("Any Missing Detail", "Key Fact") with counts; the Group control offers Brand, Category, None with Brand `aria-pressed`; "Collapse All" is not rendered here (Task 12 owns it). Interaction (Esc closes, focus returns, Clear) is proven in Task 14.
- [ ] **Step 2: Run** `npx vitest run src/components/expressions/__tests__/label-list-filters.test.tsx`. Expected: FAIL. **Step 3: Implement** the three popovers as `role="dialog"` with checkbox lists (family-grouped categories, searchable brands, the Incomplete explanation text from 5.13 at sentence case), Esc and outside-click closing, focus returned to the chip. **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(labels): filter row`.

### Task 12: Table

**Files:** Create `src/components/expressions/label-list-table.tsx` (client); Test `src/components/expressions/__tests__/label-list-table.test.tsx`.

**Interfaces:** Consumes `LabelListPage`, `FoldState`, `foldToggleLabel`, `loadVintagesAction`, `paletteVar`, `titleCase`. Produces `export function LabelListTable(props: { page: LabelListPage; state: LabelListState }): JSX.Element`.

- [ ] **Step 1: Write the failing test.** Static markup for a fixture page asserts: headers Label/Category/Details/Proof/MSRP/Own (the first reads "Brand · Label" when `group!=="brand"`, and Category is absent when `group==="category"`); the active sort header has `aria-sort`; each group heading is a `<button aria-expanded="true">` with its label count and "continued" when `continued`; a pill `"9 Vintages"` with `aria-expanded="false"` for a label with `vintageCount: 9`; no `"—"` anywhere in the output; Own renders `×2` or an empty cell; a gap label shows no "Missing" pill unless `state.incomplete` is set, and then shows `Missing 2` with `aria-expanded="false"` (opening it adds the line `Missing: Photo, MSRP · Add Them`); Details text is Title Case with the origin in a dimmer span; `Collapse All` is shown only when `group!=="none"`.
- [ ] **Step 2: Run** `npx vitest run src/components/expressions/__tests__/label-list-table.test.tsx`. Expected: FAIL. **Step 3: Implement** fixed column widths with ellipsis plus a `title`; fold state in a `useState<FoldState>`; vintages fetched on first open via `loadVintagesAction`, rendered as the warm panel (`--panel-warm` = `#F5EBD2`, defined in `globals.css`, header, up to four rows each with a framed thumbnail, name, note, Details line, Proof and MSRP, overrides in ink and inherited dim, footer "N More Vintages · Open the Label Page"); folding a group hides its open panels. **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(labels): list table`.

### Task 13: Rail, pager and page

**Files:** Create `label-list-rail.tsx`, `label-list-pager.tsx` (numbered pager: first, last, current ±1, "Showing 1–50 of 347 labels", Per Page select); Modify `src/app/(app)/expressions/page.tsx` to `parseListState(searchParams)` → `queryLabelList` → render header ("Labels", "N labels.", **New Label**), `LabelListFilters`, `LabelListTable`, rail and pager; delete the five old components listed in File Structure; Test `src/components/expressions/__tests__/label-list-pager.test.tsx`, `label-list-rail.test.tsx`.

**Interfaces:** Consumes `LabelListPage`, `RailItem`, `railCaption`. Produces the page itself; the rail's `onJump(item)` navigates to `?page=…` and focuses `#row-<id>` or the group heading.

- [ ] **Step 1: Write the failing tests.** Pager: page 1 of 7 renders `1 2 … 7`, Previous disabled, "Showing 1–50 of 347 labels"; page 4 renders `1 … 3 4 5 … 7`. Rail: renders the caption and one anchor per `RailItem`; renders nothing when `caption` is null; letters that have no bucket are rendered dim and not links.
- [ ] **Step 2: Run both.** Expected: FAIL. **Step 3: Implement**, wire the page, delete the old components, then `npm run typecheck` and `npm run lint` clean (the Bulk editor must still compile). **Step 4: Run** `npx vitest run src/components src/lib/expressions` (all pass; if an older test imported a deleted component, delete that test with it). **Step 5: Commit** `feat(labels): new Labels page`.

### Task 14: End to end and verification

**Files:** Create `e2e/labels-list.spec.ts`; Modify any of `e2e/expressions.spec.ts`, `catalog.spec.ts`, `housekeeping-labels.spec.ts` that drive the old table or column picker.

- [ ] **Step 1: Write the spec** (scratch DB, seed ~120 labels with vintages and gaps, reuse the helpers in `e2e/support/`). Assertions: loads grouped by Brand at 50 per page ("Showing 1–50 of 120"); a heading click folds its group, Enter on a focused heading toggles, "Collapse All" leaves only headings and flips to "Expand All", the folded state survives page 2, and a rail click unfolds its group; the rail letter lands on a row of that brand; Proof sort shows ticks that jump to the right value both ways; Details and Category sorts show no rail; the Category chip opens, filters, reads `Category · <name>`, closes on Esc with focus back on the chip, and Clear removes it; Incomplete adds the `Missing N` pill and the **same table columns**; "9 Vintages" opens the panel with four rows and "5 More Vintages"; no "—" and no "Own" wording other than the column; the longest Category and Details strings are not clipped on numbers.
- [ ] **Step 2: Run** `env -i PATH="$PATH" HOME="$HOME" DATABASE_URL=<scratch> npx playwright test e2e/labels-list.spec.ts --trace off` (a clean environment, because a variable that is already set is not overridden by an env file). Expected: PASS. If an assertion fails, fix the page, not the assertion.
- [ ] **Step 3: Run the old specs** that touched `/expressions` and repair only the selectors that moved. **Step 4: Run** `npm test`, `npm run typecheck`, `npm run lint`, then the integration and Playwright suites against the scratch DB, and record the pass counts for the PR.
- [ ] **Step 5: Commit** `test(labels): end to end`; open the PR from branch `claude/labels-list-394`, listing: the Single Barrel assumption (see "Needs an owner decision"), Housekeeping follow-up #485, and the open spec items 7.3-7.9.

---

## Self-review (run against the spec)

Coverage: 5.1-5.2 → Tasks 11-13; 5.3 → 2; 5.4 → 4; 5.5 → 1; 5.6 → 4, 12 (and the "no dash" assertions); 5.7 → 3, 7; 5.8 → 6, 7; 5.9 → 7, 10, 12; 5.10 → 6, 13; 5.11 → 8, 13; 5.12 → 11; 5.13 → 5, 7, 11, 12; 5.14 → 9, 12; 5.15 search → 7 (reuses `matchingLabelIds`; Details-text search is deferred per 7.3); 5.16 → 7, 12; 5.17 accessibility → 11, 12, 14. Section 6's server work is Tasks 7-9. Gap found and fixed: the spec never says where "Single Barrel" comes from (see "Needs an owner decision"). Types: `LabelListPage`, `RailItem`, `GapKind`, `ListCategory` are each defined once (Tasks 2, 5, 6) and used by the names given. Not covered, by design: phone layout (spec 7.7), subtype filter (7.4), Details sort semantics beyond "category rank then text" (7.5).
