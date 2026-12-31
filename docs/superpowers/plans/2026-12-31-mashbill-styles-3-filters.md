# Mashbill Styles 3: Style Filters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Filter the Collection and the Labels list by mashbill family and style.

**Architecture:** One filter value, a list of tokens such as `wheated-bourbon` or `rye-recipe-bourbon/high-rye`, kept in the URL as `style=` on both pages. A pure module parses, orders and toggles tokens. One SQL clause matches a label when any of its mashbills matches, reading the stored `style_family` and `style_level`. One checklist component serves both filter bars.

**Tech Stack:** Next.js, TypeScript, Drizzle on Postgres, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-mashbill-styles-design.md`, step 3 of "Order of work" and "Labels with several mashbills".

## Global Constraints

- Picking a family includes its styles, and mashbills that have the family with no style.
- Several picks widen the result (any of them). The style filter combines with every other filter, Mashbill included, by narrowing.
- A label matches when any of its mashbills matches. An inferred mashbill counts as usual.
- `unknown` is a pick of its own: a linked mashbill whose style is unknown or not calculated. A label with no mashbill at all does not match it; Incomplete already finds those.
- Styles are read from the stored columns, never worked out on read.
- A style is shown with its family wherever it could be read alone: "Rye Whiskey · High-rye".
- The same picks always give the same URL, whatever order they were made in, so a saved smart group is recognised.
- No migration, no new dependency, no iOS change. The bulk editor and Spin the Bottle are out of scope.
- Work in `.claude/worktrees/mashbill-filters` on `claude/mashbill-style-filters`. Never run a test against the database named `rickhouse`.

## Review Focus

1. **A blend.** A label with a wheated and a rye mashbill shows under both, once each, and is counted once per family. (Tasks 1, 2)
2. **Unticking one style under a ticked family** must leave the family's other styles on, not clear everything. (Task 1)
3. **A saved smart group** with a style filter reopens the same bottles, shows as selected on the rail, and survives a mashbill merge. (Task 1)
4. **A hand-edited or old link** with an unknown token ignores that token instead of failing or hiding everything. (Task 1)
5. **A picked style that no longer matches anything** still shows in the list, ticked, so it can be turned off. (Task 2)

## Files

| File | Responsibility |
|---|---|
| Create `src/lib/mashbill-styles/filter.ts` | Tokens: parse, order, label, toggle |
| Create `src/lib/mashbill-styles/filter-query.ts` | The SQL clause and the counts |
| Create `src/components/expressions/style-checklist.tsx` | The list both filter bars show |
| Modify `src/lib/bottles/{filters,grid}.ts`, `src/lib/expressions/{list-types,queries,list-queries,list-model}.ts` | The filter in each page's state and query |
| Modify `src/components/bottles/filter-bar.tsx` and the pages that build its options, `src/components/expressions/label-list-filters.tsx`, `src/app/(app)/expressions/page.tsx` | The control |

---

### Task 1: The filter itself

**Files:** the two new library files; `filters.ts`, `grid.ts`, `list-types.ts`, `queries.ts` (`labelClauses`). Tests: `src/lib/mashbill-styles/__tests__/filter.test.ts` and `filter-query.integration.test.ts`; extend `src/lib/bottles/__tests__/filters.test.ts`, the test for `list-types.ts`, and `src/lib/groups/__tests__`.

**Interfaces, produced:**

```ts
// filter.ts (pure)
/** "wheated-bourbon", "wheated-bourbon/medium-wheat" or "unknown". */
export type StyleToken = string;
/** From a URL: drops anything not in the catalog, drops a family's styles when the family is there, and puts the rest in catalog order, unknown last. */
export function parseStyleTokens(raw: string | null): StyleToken[];
export function styleTokenLabel(token: StyleToken): string;       // "Rye Whiskey · High-rye", "Wheated Bourbon", "Unknown"
/** Tick or untick one row. `available` is the tokens the list shows. */
export function toggleStyleToken(selected: readonly StyleToken[], token: StyleToken, available: readonly StyleToken[]): StyleToken[];

// filter-query.ts
/** True for a label (by the given expression id column) with a mashbill matching any token; undefined for no tokens. */
export function styleClause(expressionId: SQL | AnyColumn, tokens: readonly StyleToken[]): SQL | undefined;
export type StyleFacet = { token: StyleToken; count: number };
/** The families and styles on this account's labels, in catalog order, with how many labels have each. */
export function styleFacets(ownerId: number): Promise<StyleFacet[]>;
```

State: `BottleFilters.styles: StyleToken[]` and `LabelListState.styles: StyleToken[]`, URL key `style`, default `[]`.

- [ ] **Step 1: Write the failing pure tests.**

```ts
expect(parseStyleTokens("unknown,rye-recipe-bourbon/high-rye,wheated-bourbon")).toEqual(["wheated-bourbon", "rye-recipe-bourbon/high-rye", "unknown"]);
expect(parseStyleTokens("wheated-bourbon/high-wheat,wheated-bourbon")).toEqual(["wheated-bourbon"]);
expect(parseStyleTokens("nope,wheated-bourbon/high-rye,corn")).toEqual(["corn"]);
expect(parseStyleTokens(null)).toEqual([]);

const all = ["wheated-bourbon", "wheated-bourbon/traditional-wheat", "wheated-bourbon/medium-wheat", "wheated-bourbon/high-wheat", "corn"];
expect(toggleStyleToken([], "wheated-bourbon/medium-wheat", all)).toEqual(["wheated-bourbon/medium-wheat"]);
expect(toggleStyleToken(["wheated-bourbon/medium-wheat"], "wheated-bourbon", all)).toEqual(["wheated-bourbon"]);
expect(toggleStyleToken(["wheated-bourbon"], "wheated-bourbon", all)).toEqual([]);
// Unticking one style under a ticked family leaves the others.
expect(toggleStyleToken(["corn", "wheated-bourbon"], "wheated-bourbon/medium-wheat", all)).toEqual(["wheated-bourbon/traditional-wheat", "wheated-bourbon/high-wheat", "corn"]);
```

  Also: both pages' parse and serialise round-trip `style`; a plain view has no `style` in its URL; `activeFilterCount` counts it once; two orders of the same picks serialise the same; `smartGroupQuery` keeps it and the rail matches the saved group.
- [ ] **Step 2: Write the failing database tests,** on two accounts, through `queryBottles` and `queryLabelList`:
  - A family matches its styles and a family-only mashbill; a style matches only itself; two tokens match either.
  - A blend of a wheated and a rye mashbill is returned once for either and once for both.
  - `unknown` matches a linked mashbill with `unknown` and with null, not a label with no mashbill.
  - A hand pick that disagrees with its grains is matched by the pick.
  - With a Mashbill or Category filter as well, both must hold.
  - `styleFacets` counts a label with two Medium rye mashbills once, counts family-only mashbills under the family, puts unknown last, and never counts the other account's.
  - `GET /api/v1/bottles?style=wheated-bourbon` narrows the same way, with no route change.
- [ ] **Step 3: Run them.** Expected: FAIL.
- [ ] **Step 4: Implement.** `styleClause` is one `EXISTS` over `expression_mashbills` joined to `mashbills`, with the tokens as an `OR`. Alias both tables and write the correlated column out in full: Drizzle drops the table name from a column in a one-table select. Use it in `grid.ts` beside the mashbill clause and in `labelClauses`, where `styles` is optional so the bulk editor is unaffected.
- [ ] **Step 5: Run the tests again, plus** `src/lib/bottles`, `src/lib/groups` and `src/lib/expressions`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: filter bottles and labels by mashbill family and style`.

---

### Task 2: The control on both pages

**Files:** `style-checklist.tsx`; `filter-bar.tsx` (`FilterOptions` gains `styles: StyleFacet[]`) and every page that builds those options; `label-list-filters.tsx`; `list-model.ts` (`chipText`); `src/app/(app)/expressions/page.tsx`. Tests: a component test beside the checklist, `e2e/grid.spec.ts`, `e2e/labels-list.spec.ts`.

**Interfaces:**
- Consumes: everything in Task 1.
- Produces: `StyleChecklist({ facets, selected, onChange, showCounts }: { facets: StyleFacet[]; selected: StyleToken[]; onChange: (next: StyleToken[]) => void; showCounts: boolean })`.

The list, on both pages:

```
☐ Rye Whiskey                 12
    ☐ Barely legal rye         5
    ☐ High-rye                 7
☑ Wheated Bourbon             14
    ☑ Traditional wheat        6
    ☑ Medium wheat             7
☐ Rye-recipe Bourbon          88
    ☐ Traditional rye         51
    …
☐ Unknown                      9
```

- [ ] **Step 1: Write the failing component tests.** Families in catalog order with styles indented under them; only facets that exist, plus any selected token that does not (count 0); every row a `checkbox` with the right `aria-checked`; a style row's accessible name includes its family; a ticked family shows its styles ticked; with nothing to list, "No mashbills on your labels yet."
- [ ] **Step 2: Write the failing browser tests.**
  - Collection: "Filter by mashbill style" opens the list; ticking Wheated Bourbon narrows the bottles and puts `style=wheated-bourbon` in the URL; unticking Medium wheat leaves the others; Back restores the previous view; Clear filters clears it; saving it as a smart group and opening the group shows the same bottles.
  - Labels: the same list with counts; the chip reads "Mashbill Style · Wheated Bourbon" for one pick and "Mashbill Style · 2" for two; Clear works; it combines with Category.
  - Both at 390px wide: the list opens, scrolls and does not run off the screen.
- [ ] **Step 3: Implement.** Collection: a "Mashbill Style" button right after Mashbill, looking and behaving like its neighbours, with the number of picks as its badge and no counts in the list, because the other lists there have none. Labels: a "Mashbill Style" chip after Brand, with counts of labels. Counts are for the whole account and do not shrink as filters apply, as Category and Brand do now.
- [ ] **Step 4: Run** the component tests, then `grid`, `labels-list`, `entities` and `tournaments` against a production build. Look at both lists open at 1280px and 390px.
- [ ] **Step 5: Commit** `feat: Mashbill Style filter in the Collection and Labels`.

---

### Task 3: Whole-branch check and pull request

- [ ] **Step 1: Run everything:** typecheck, lint, full vitest with and without a database, a production build, and the specs above plus `field-guide`, `housekeeping-duplicates` and `admin`. Known failures on `main`: `catalog.spec` (5), `entities.spec` (1), `expressions.spec` (3), `missing-reference` (6), `release-remove`, `absinthe-flavor`.
- [ ] **Step 2: Mutation check,** restoring after each: make a family match only family-only mashbills; join instead of `EXISTS`, so a blend repeats; drop the owner from `styleFacets`; keep the URL order as clicked. Each must fail a test.
- [ ] **Step 3: Time it.** On a scratch database with 500 labels and 1,500 bottles, compare the Collection query with and without the filter, and record both numbers in the pull request.
- [ ] **Step 4: Open the pull request** when the owner asks.
