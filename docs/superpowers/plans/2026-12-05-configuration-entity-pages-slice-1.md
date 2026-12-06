# Configuration entity pages and lists (#393, slice 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Configuration resource with something to show gets an entity page; list names link to it; lists get search and a Bottles count; entity pages get an Edit button; the pages and lists take on the data-sheet look.

**Architecture:** Reuse `EntityPage` and the collection grid's `queryBottles`/`summariseBottles` (preset filter per entity). The list's Bottles count calls `summariseBottles` itself per row, so it cannot disagree with the page. The Edit button reuses the generic `ResourceForm` in a dialog (slice 2 swaps in the data-sheet popups). No migration, no schema change.

**Tech Stack:** Next.js 16 App Router (server components, server actions), Drizzle on Postgres, vitest (node environment, no component-test library), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-04-configuration-data-sheet-design.md` (slice 1; "The look"). Mockups: `docs/superpowers/specs/2026-12-04-configuration-data-sheet/` (`list.html`, `entity.html`).

## Global Constraints

- Today's tokens only (`src/app/globals.css`, `src/components/ui`); the look is the shipped data sheet (`src/components/sheet/*`), no new palette.
- No rule, field, schema or save-path changes. No migration in this slice.
- A list's Bottles count equals the entity page's Bottles figure (`summariseBottles(...).count`, default statuses), always.
- Everything is per-owner: a record that is not the signed-in account's is a 404 on its page and "not found" in the edit action.
- Entity routes: slug for companies, brands, distilleries, finishes, stores, cooperages; id for mashbills and ingredients. Categories and tags have no page.
- Hand-run verification needs a scratch database (name contains `test`, `proto`, `scratch` or `tourney`); never the real `rickhouse` database. CI skips the DB-backed suites, so show their counts in the PR.

## Review Focus

1. **Slug edited on the entity page:** saving a new slug then refreshing would 404 on the old URL. Expected: the page moves to the new URL. (Task 7 e2e.)
2. **Another account's record:** `/companies/<someone else's slug>` and the edit action for someone else's id must not leak it. Expected: 404 / "could not be found". (Tasks 6 and 7 integration tests.)
3. **Search text that is regex or SQL-looking** (`(`, `[`, `%`, `\`) or only whitespace. Expected: a plain case-insensitive substring match, no throw; blank shows everything. (Task 4 unit test.)
4. **A record with no bottles, and a company with no brands.** Expected: Bottles 0 in the list and the page's empty message, no crash. (Tasks 3 and 9.)
5. **A legacy row with a blank slug.** Expected: its name renders as plain text, not a broken link. (Task 4 unit test.)

---

## File structure

| File | Responsibility |
|---|---|
| `src/lib/bottles/filters.ts` (modify) | `companyIds`, `cooperageIds` in the filter model and URL |
| `src/lib/bottles/grid.ts` (modify) | the two new clauses in `buildWhere` |
| `src/lib/entities/counts.ts` (create) | `entityBottleCounts`: per-record Bottles counts, via `summariseBottles` |
| `src/lib/entities/queries.ts` (modify) | `getCompany`, `getCooperage` |
| `src/lib/admin/entity-href.ts` (create) | `entityHref`: where a list name links |
| `src/lib/admin/search.ts` (create) | `filterAdminRows`: the list search |
| `src/lib/admin/types.ts` (modify) | `AdminRow.href?` |
| `src/lib/admin/nav.ts` (modify) | Cooperages tab |
| `src/app/(app)/admin/[resource]/page.tsx` (modify) | add Bottles column, counts and hrefs |
| `src/components/admin/resource-view.tsx` (modify) | name link, search box, ruled table |
| `src/app/(app)/companies/[slug]/page.tsx`, `src/app/(app)/cooperages/[slug]/page.tsx` (create) | the two new pages |
| `src/app/(app)/admin/actions.ts` (modify) | `adminEditSpecAction` |
| `src/components/entities/edit-entity-button.tsx` (create) | Edit button and dialog |
| `src/components/entities/entity-page.tsx` (modify) | `actions` slot; sheet-row details; ruled headings |
| the six existing entity pages (modify) | pass `actions` |
| `e2e/configuration-entities.spec.ts` (create) | the loop, end to end |

---

### Task 1: Company and cooperage filter keys

**Files:**
- Modify: `src/lib/bottles/filters.ts` (type `BottleFilters`, `DEFAULT_FILTERS`, `parseFilters`, `serialiseFilters`, `activeFilterCount`)
- Test: `src/lib/bottles/__tests__/filters.test.ts`

**Interfaces:**
- Produces: `BottleFilters.companyIds: number[]` (URL `company`) and `BottleFilters.cooperageIds: number[]` (URL `cooperage`), both `[]` by default, counted once each by `activeFilterCount`.

- [ ] **Step 1: Write the failing tests** in `filters.test.ts` (same `parse` helper): `reads company and cooperage id lists` (`parse("company=3,3,x&cooperage=9")` gives `companyIds [3]`, `cooperageIds [9]`); `round-trips company and cooperage` (parse then serialise returns `"company=3&cooperage=9"`); `counts each once` (`activeFilterCount(parse("company=1,2&cooperage=4"))` is 2). Update the existing "round-trips every filter" test to include both.
- [ ] **Step 2: Run** `npx vitest run src/lib/bottles/__tests__/filters.test.ts`. Expected: new tests FAIL.
- [ ] **Step 3: Implement** the type fields, defaults, `idList(params, "company")` / `"cooperage"`, `ids("company", ...)` / `ids("cooperage", ...)` and the two `activeFilterCount` lines, placed beside the other entity ids.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `npx tsc --noEmit`; fix every place that builds a full `BottleFilters` literal by adding the two empty arrays (most spread `DEFAULT_FILTERS`).
- [ ] **Step 5: Commit** `feat: company and cooperage bottle filters (#393)`.

### Task 2: The two new clauses in the collection query

**Files:**
- Modify: `src/lib/bottles/grid.ts` (`buildWhere`, after the `finishIds` clause)
- Test: `src/lib/bottles/__tests__/entity-filters.integration.test.ts` (create; opt-in like `src/lib/admin/__tests__/ingredients.integration.test.ts`, using `connect`, `fixtures` and `url` from `src/lib/tournaments/__tests__/fixtures.ts`, `describe.skipIf(!url)`)

**Interfaces:**
- Consumes: `companyIds`, `cooperageIds` from Task 1.
- Produces: `queryBottles` / `summariseBottles` honour them. A bottle matches a company when its label's brand belongs to the company **or** one of its label's distilleries does (`expression_distilleries` joined to `distilleries.company_id`); a bottle matches a cooperage through `expressions.cooperage_id`.

- [ ] **Step 1: Write the failing integration test.** Seed with `m.sql`: a company; one brand under it with a label and a bottle; a second company's distillery on another label with a bottle; a label with a cooperage and a bottle; a label with none of these. Assert `queryBottles({ ...DEFAULT_FILTERS, companyIds: [c1] }, owner)` returns exactly the brand's bottle, `companyIds: [c2]` returns exactly the distillery's, a bottle with both brand and distillery under the same company is counted once, `cooperageIds: [k]` returns exactly its bottle, and the same ids queried as `stranger` return `total` 0.
- [ ] **Step 2: Run** `TOURNAMENT_TEST_DATABASE_URL=<scratch url> npx vitest run src/lib/bottles/__tests__/entity-filters.integration.test.ts`. Expected: FAIL (filters ignored, all bottles returned).
- [ ] **Step 3: Implement** both clauses as `EXISTS`/`IN` subqueries in the style of the neighbouring `distilleryIds` clause (company: brand route `bottleList.brandId IN (SELECT id FROM brands WHERE company_id IN (...))` OR the distillery `EXISTS`; cooperage: `bottleList.expressionId IN (SELECT id FROM expressions WHERE cooperage_id IN (...))`). The owner clause already scopes everything.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: collection query by company and cooperage (#393)`.

### Task 3: Per-record Bottles counts

**Files:**
- Create: `src/lib/entities/counts.ts`
- Test: `src/lib/entities/__tests__/counts.integration.test.ts` (opt-in, same harness as Task 2)

**Interfaces:**
- Consumes: `summariseBottles`, `DEFAULT_FILTERS`.
- Produces: `COUNT_FILTER_KEY` (`companies→companyIds, brands→brandIds, distilleries→distilleryIds, mashbills→mashbillIds, finishes→finishIds, ingredients→ingredientIds, stores→storeIds, cooperages→cooperageIds`), `type CountedResource`, `isCountedResource(key: string): key is CountedResource`, and `entityBottleCounts(resource: CountedResource, ids: number[], ownerId: number): Promise<Map<number, number>>` (one `summariseBottles({ ...DEFAULT_FILTERS, [key]: [id] }, ownerId).count` per id, run in parallel; every id present in the map, 0 when empty).

- [ ] **Step 1: Write the failing test:** a brand with two shelf bottles and one with none; `entityBottleCounts("brands", [a, b], owner)` equals `new Map([[a, 2], [b, 0]])`, and for each id equals `(await summariseBottles({ ...DEFAULT_FILTERS, brandIds: [id] }, owner)).count`. Same assertion shape for `"stores"`. `isCountedResource("tags")` is false.
- [ ] **Step 2: Run** the file. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the module. Add the comment `// ponytail: one query per row; batch into a grouped query if a list passes a few hundred rows`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: bottle counts per Configuration record (#393)`.

### Task 4: Name links and list search (pure helpers)

**Files:**
- Create: `src/lib/admin/entity-href.ts`, `src/lib/admin/search.ts`
- Modify: `src/lib/admin/types.ts` (add `href?: string` to `AdminRow`), `src/lib/admin/nav.ts` (add `{ href: "/admin/cooperages", label: "Cooperages" }` after Ingredients)
- Test: `src/lib/admin/__tests__/entity-href.test.ts`, `src/lib/admin/__tests__/search.test.ts`

**Interfaces:**
- Produces: `entityHref(resource: string, row: { id: number; values: Record<string, CellValue> }): string | null`; `filterAdminRows(rows: AdminRow[], columns: ColumnSpec[], query: string): AdminRow[]`.

- [ ] **Step 1: Write the failing tests.** `entityHref`: `("distilleries", { id: 4, values: { slug: "mgp" } })` is `"/distilleries/mgp"`; companies, brands, finishes, stores, cooperages likewise by slug; `("mashbills", { id: 7, values: {} })` is `"/mashbills/7"`; `("ingredients", { id: 9, values: {} })` is `"/ingredients/9"`; `("categories", …)` and `("tags", …)` are null; a blank or missing slug on a slug resource is null (Review Focus 5). `filterAdminRows`: a blank or whitespace query returns the same array; matching is case-insensitive over every string cell and ignores columns not in `columns`; `"("`, `"["`, `"%"` and `"\\"` return `[]` without throwing (Review Focus 3).
- [ ] **Step 2: Run** `npx vitest run src/lib/admin/__tests__/entity-href.test.ts src/lib/admin/__tests__/search.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both as pure functions (substring via `toLocaleLowerCase().includes`, no regex), plus the type field and the nav entry.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: entity links and list search helpers (#393)`.

### Task 5: Wire the list page

**Files:**
- Modify: `src/app/(app)/admin/[resource]/page.tsx`, `src/components/admin/resource-view.tsx`

**Interfaces:**
- Consumes: `entityBottleCounts`, `isCountedResource` (Task 3), `entityHref`, `filterAdminRows`, `AdminRow.href` (Task 4).

- [ ] **Step 1: Implement in the page.** When `isCountedResource(config.key)`, fetch counts for the listed ids, append `{ key: "bottles", label: "Bottles", numeric: true }` to the columns passed on (and to `parseAdminSort`, so it sorts), and map each row to `{ ...row, cells: { ...row.cells, bottles: counts.get(row.id) ?? 0 }, href: entityHref(config.key, row) ?? undefined }`. Leave `categories` and `tags` unchanged.
- [ ] **Step 2: Implement in `ResourceView`.** The first column's cell is a `next/link` to `row.href` when present, otherwise plain text; a search input (label "Search <label lowercase>") above the table filters with `filterAdminRows`, showing "N of M" while filtering; an empty result shows "No <label lowercase> match".
- [ ] **Step 3: Check in a browser** against the scratch database (dev server on `localhost`, never `127.0.0.1`): `/admin/distilleries` shows linked names and a Bottles column; `/admin/tags` is unchanged; the Cooperages tab appears and works. Run `npx tsc --noEmit`.
- [ ] **Step 4: Check the old "Collection" column.** Run `grep -rn "Collection" e2e src/lib/admin` for the brands and distilleries `collection` column. It duplicates Bottles; remove the column and its SQL from `registry.ts` and fix any spec that names it. If a test still needs it, keep it and say so in the PR.
- [ ] **Step 5: Commit** `feat: Configuration lists link to entity pages, search, Bottles count (#393)`.

### Task 6: Company and cooperage pages

**Files:**
- Modify: `src/lib/entities/queries.ts`
- Create: `src/app/(app)/companies/[slug]/page.tsx`, `src/app/(app)/cooperages/[slug]/page.tsx`
- Test: `src/lib/entities/__tests__/queries.integration.test.ts` (opt-in)

**Interfaces:**
- Consumes: `companyIds`, `cooperageIds` presets (Tasks 1 and 2).
- Produces: `getCompany(slug: string, ownerId: number): Promise<{ id; name; slug; parent: string | null; city; state; country; website; notes; brands: { id: number; name: string; slug: string }[]; distilleries: { id: number; name: string; slug: string }[] } | null>` and `getCooperage(slug: string, ownerId: number): Promise<{ id; name; slug; notes } | null>`.

- [ ] **Step 1: Write the failing test.** `getCompany` returns its brands and distilleries; `getCompany(slug, stranger)` and `getCooperage(slug, stranger)` are null (Review Focus 2); a company with no brands returns `brands: []` (Review Focus 4).
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** the two queries in the style of `getDistillery`, and the pages as `EntityPage` callers modelled on `src/app/(app)/brands/[slug]/page.tsx`: company shows badges (parent, website), `meta` (Location from `formatPlace`, Website, Parent) and `extra` chips (`EntityChip`) linking its brands (`/brands/<slug>`) and distilleries (`/distilleries/<slug>`); preset `{ companyIds: [row.id] }`; empty message "Nothing on the shelf from this company yet." Cooperage: meta none, preset `{ cooperageIds: [row.id] }`, empty message "No bottles are matured in this cooperage's casks yet."
- [ ] **Step 4: Run** the test, then load both pages in the browser for a seeded record. Expected: PASS and both render.
- [ ] **Step 5: Commit** `feat: company and cooperage entity pages (#393)`.

### Task 7: Edit button on every entity page

**Files:**
- Modify: `src/app/(app)/admin/actions.ts`, `src/components/entities/entity-page.tsx` (new prop `actions?: React.ReactNode`, rendered at the top right of the header), the eight entity pages (pass `actions={<EditEntityButton resource="…" id={row.id} />}`)
- Create: `src/components/entities/edit-entity-button.tsx`
- Test: `src/app/(app)/admin/__tests__/edit-spec.integration.test.ts` (opt-in)

**Interfaces:**
- Produces: `adminEditSpecAction(resource: string, id: number): Promise<ResourceFormSpec>` (all `RESOURCE_KEYS`; `categories` refused for non-admins as `saveResourceAction` does; returns the row, so `row.locked` is available); `EditEntityButton({ resource, id }: { resource: string; id: number }): JSX.Element` (client).

- [ ] **Step 1: Write the failing test:** `adminEditSpecAction("brands", id)` as the owner returns `{ ok: true, row }` with `row.id === id`; as `stranger` it returns `{ ok: false }` (Review Focus 2); for an ingredient with `row.locked` the row carries the lock.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement the action** modelled on `resourceFormSpecAction` (same owner-scoped `config.list` lookup), but over `RESOURCE_KEYS` and so including ingredients.
- [ ] **Step 4: Implement `EditEntityButton`:** an outline `Button` "Edit" that opens a `Dialog`, loads the spec on open, renders `ResourceForm` as `ResourceView` does (title "Edit <singular lowercase>"); a locked row shows its `locked.reason` instead of the form. After save it re-reads the spec; if `entityHref(resource, row)` differs from the current path it calls `router.replace` to it, else `router.refresh()` (Review Focus 1).
- [ ] **Step 5: Wire `actions`** into `EntityPage` and the eight pages. Run `npx tsc --noEmit` and the integration test. Expected: PASS.
- [ ] **Step 6: Commit** `feat: Edit button on entity pages (#393)`.

### Task 8: The data-sheet look for lists and entity pages

**Files:**
- Modify: `src/components/entities/entity-page.tsx`, `src/components/admin/resource-view.tsx`

**Interfaces:**
- Consumes: `SheetRow` from `src/components/sheet/sheet-row.tsx`.

- [ ] **Step 1: Entity page.** Replace the `Section` and `dl` details block with a heading "Details" (Georgia, `text-lg font-semibold`, `border-b-2 border-foreground`, as the Add bottle section headings) over one `SheetRow` per `meta` item, its value in 13px semibold; give the bottle list the same heading style ("Bottles"). `StatStrip` is unchanged. No map yet (slice 4a).
- [ ] **Step 2: List table.** In `ResourceView`, drop the outer `border border-border bg-card`; head cells 10px uppercase `tracking-[0.06em]` with a `border-b border-foreground`, row cells with a hairline (`border-border`); override via `className`, do not edit the shared `src/components/ui/table.tsx` (the collection grid uses it).
- [ ] **Step 3: Verify visually.** Screenshot `/admin/distilleries` and a distillery page at 1240px and 864px against `screenshots/list-dist.png` and `screenshots/entity-mgp.png` in the mockup folder; fix differences in spacing and type, not structure.
- [ ] **Step 4: Run** `npx tsc --noEmit` and `npx eslint` on the changed files.
- [ ] **Step 5: Commit** `feat: data-sheet look for Configuration lists and entity pages (#393)`.

### Task 9: End-to-end check of the loop

**Files:**
- Create: `e2e/configuration-entities.spec.ts` (same set-up as `e2e/admin.spec.ts`: `signIn`, `resetDatabase`, `stamp`)

- [ ] **Step 1: Write the spec** with these tests: `a list name opens its entity page` (distilleries, then the heading and the Bottles figure); `the list Bottles count equals the page's` (read the cell, open the page, read its "Bottles" stat, assert equal, for a brand and a store); `search narrows the list` (type part of a name, the row stays, others go, clear restores; type `(` and see the empty message, no error); `Edit saves and the page updates` (change notes, see them); `changing the slug moves the page` (store: edit the slug, the URL becomes the new slug, no 404); `a company page lists its brands`; `a company with no brands and no bottles shows the empty message and 0` (Review Focus 4); `the Cooperages tab is reachable`.
- [ ] **Step 2: Run against the scratch database** following the recipe in memory `e2e-suite-recipe-and-baseline` (database name guard, `UPLOAD_DIR`, `COLA_LOOKUP=false`): `npx playwright test e2e/configuration-entities.spec.ts --trace off`. Expected: all pass. Then run `e2e/admin.spec.ts` and confirm it still passes.
- [ ] **Step 3: Run the whole unit suite** `npx vitest run` and the opt-in integration files from Tasks 2, 3, 6 and 7 with the scratch URL; record the counts for the PR.
- [ ] **Step 4: Commit** `test: e2e for Configuration entity pages (#393)`.

---

## Execution notes (added after the build)

- **Task 7's redirect mechanism, as written above, does not work and was replaced (Task 7b).** A client-side re-read and `router.replace` after the save cannot run: a Server Action that calls `revalidatePath` makes Next re-render the *current* route in the same response, and the old slug is a 404 by then. The shipped design is `saveEntityEditAction` (server side): it compares the row's entity URL before and after the save and calls `redirect()` after the revalidation; `ResourceForm` takes an optional `action`; `pathAfterEdit` became `movedTo(resource, before, after)`. Found only in a real browser; the e2e spec's slug test now guards it.
- **Task 5 also removed the brands and distilleries "Collection" columns** (the distilleries one never had values). **Task 3's `COUNT_FILTER_KEY` is also the source of every entity page's preset filter**, so a list and its page cannot be wired to different filters; the per-row counts run four at a time.
- **Task 9's e2e covers brands and distilleries for the list-equals-page check** (two resources, not all eight: the seeded rows all have id 1, so an e2e cannot tell two filter keys apart, and the map is pinned by a unit test instead).
- Not done in this slice, by design: the map slot on entity pages (slice 4a), the data-sheet popups for edit (slice 2).

## Self-review

- **Spec coverage (slice 1):** pages for all eight (existing six plus Task 6), `companyIds`/`cooperageIds` (1, 2), name link and pencil kept (5), search (4, 5), shared Bottles count (3, 5), Cooperages in the nav (4), Edit button (7), #343 untouched (nothing to do), the look (8). The design doc did not assign the look to a slice; this plan carries it in slice 1 and the design doc is updated to say so.
- **Type consistency:** `entityHref`, `filterAdminRows`, `entityBottleCounts`, `adminEditSpecAction`, `EditEntityButton`, `AdminRow.href` are used with the same names and signatures in the tasks that consume them.
- **Proportion:** nine tasks, signatures and assertions only; the one body left to the implementer is each function's logic.
