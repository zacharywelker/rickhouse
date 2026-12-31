# Mashbill Styles 1: Rule, Storage, Style Field, Flight Titles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every mashbill gets a stored family and style worked out from its grains, which can be picked by hand, is shown on mashbills, labels and bottles, and names flights.

**Architecture:** A pure rule in `src/lib/mashbill-styles/` turns grains into stable text keys. The mashbill save writes those keys to three new columns; readers turn keys into names. An SQL migration maps the named styles, and `scripts/migrate.ts` calculates the recipes, since the rule is TypeScript.

**Tech Stack:** Next.js, TypeScript, Drizzle on Postgres, zod 4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-mashbill-styles-design.md`. This plan covers step 1 of "Order of work" only.

## Global Constraints

- Family and style names, rule order and lines are exactly the spec's "The built-in list" table.
- Lines: Medium starts 5 points above barley; High starts at 28; Rye Whiskey splits at 60 and 80; a second grain counts from 10. Fixed: 51 majority, 30/30 Pot Still, 99 for 100% Malt.
- The rule is pure: no database or React import in `catalog.ts` or `rule.ts`.
- The style is never read from a mashbill's name after the upgrade.
- "Generic style" reads **Generic** everywhere in the web app. iOS is not touched.
- `NULL` in `style_family` means "not calculated yet"; readers show it as Unknown. The text `unknown` means calculated and unknown.
- No new dependency. Migrations are written by hand (SQL plus a `_journal.json` entry); `drizzle-kit generate` does not work here.
- Work in a dedicated worktree on `claude/mashbill-styles-1`, based on the commit holding this plan. Run `npm ci` there; do not copy `node_modules`.
- Never run a test against the database named `rickhouse`. Use `rickhouse_mashstyles_test`, and print `select current_database()` before the first write.
- Not in this pull request: per-account families, styles and lines; filters; the inferred mark. The bottle page stripe stays as it is.

## Review Focus

1. **Turning Generic off keeps the old pick.** A Generic "High Rye" turned into a 100% corn recipe must not stay High rye. The popup returns to Automatic. (Task 4)
2. **Decimal shares on a line.** 17.1 rye against 12.1 barley is exactly 5 points, though floating point says otherwise, so it is Medium. (Task 1)
3. **Grain names typed freely.** "Red Winter Wheat" is wheat, "Buckwheat" is not, and "Unmalted Barley" is not malted. (Task 1)
4. **A mashbill made on the phone,** which sends no style choice, saves without an error: a recipe is Automatic and a Generic one is Unknown. (Task 3)
5. **Accounts created after the upgrade, and restarts.** A new account's built-in Generic mashbills have styles at once, and running the migration script twice never changes a hand pick. (Task 2)

## Files

| File | Responsibility |
|---|---|
| Create `src/lib/mashbill-styles/catalog.ts` | Keys, names, families with their styles, labels, form choice values |
| Create `src/lib/mashbill-styles/rule.ts` | Grains to family and style; the columns to store |
| Create `src/lib/mashbill-styles/backfill.ts` | One-time calculation for rows not calculated yet |
| Create `src/components/admin/mashbill-style-select.tsx` | The Style field, used by the popup and the All fields form |
| Create `drizzle/0065_mashbill_styles.sql` | Columns, named-style mapping, new-account seeding |
| Delete `src/lib/mashbill-style.ts` | Replaced |
| Modify | `src/db/schema.ts`, `src/lib/admin/{schemas,registry}.ts`, `src/lib/expressions/{save,queries}.ts`, `src/lib/entities/queries.ts`, `src/lib/tournaments/{types,entrants,facts,grains,flight-title}.ts`, `src/components/admin/{resource-form,grain-editor}.tsx`, `src/components/admin/popups/mashbill-dialog.tsx`, `src/components/field-guide/composition.tsx`, `src/app/(app)/mashbills/[id]/page.tsx`, `scripts/{migrate,seed}.ts` |

---

### Task 1: The rule

**Files:** Create `catalog.ts`, `rule.ts`, `__tests__/rule.test.ts`, `__tests__/catalog.test.ts` in `src/lib/mashbill-styles/`. Modify `src/lib/tournaments/grains.ts:23-31`; test in `src/lib/tournaments/__tests__/grains.test.ts`.

**Interfaces, produced:**

```ts
// catalog.ts
export const FAMILIES = [ /* in spec table order */
  { key: "malt-100", name: "100% Malt", styles: [] },
  { key: "pot-still", name: "Pot Still", styles: [] },
  { key: "malt-whiskey", name: "Malt Whiskey", styles: [] },
  { key: "rye-whiskey", name: "Rye Whiskey", styles: [
    { key: "barely-legal-rye", name: "Barely legal rye" }, { key: "standard-rye", name: "Standard rye" }, { key: "high-rye-whiskey", name: "High-rye" }] },
  { key: "wheat-whiskey", name: "Wheat Whiskey", styles: [] },
  { key: "other-grain-whiskey", name: "Other Grain Whiskey", styles: [] },
  { key: "uncommon-grain-bourbon", name: "Uncommon Grain Bourbon", styles: [] },
  { key: "four-grain-bourbon", name: "Four Grain Bourbon", styles: [] },
  { key: "wheated-bourbon", name: "Wheated Bourbon", styles: [
    { key: "traditional-wheat", name: "Traditional wheat" }, { key: "medium-wheat", name: "Medium wheat" }, { key: "high-wheat", name: "High wheat" }] },
  { key: "rye-recipe-bourbon", name: "Rye-recipe Bourbon", styles: [
    { key: "traditional-rye", name: "Traditional rye" }, { key: "medium-rye", name: "Medium rye" }, { key: "high-rye", name: "High rye" }] },
  { key: "corn", name: "Corn", styles: [] },
  { key: "other", name: "Other", styles: [] },
] as const;
export type FamilyKey; export type StyleKey;            // derived from FAMILIES
export type Assignment = { family: FamilyKey | "unknown"; style: StyleKey | null };
export const UNKNOWN: Assignment;                       // { family: "unknown", style: null }
/** Stored text back to an Assignment; null, or a key not in the catalog, gives UNKNOWN. */
export function readAssignment(family: string | null, style: string | null): Assignment;
/** "Rye-recipe Bourbon · Medium rye", "Wheated Bourbon", "Unknown". Always names the family, so High rye and High-rye cannot be confused. */
export function assignmentLabel(a: Assignment): string;
/** Form value: "" for Automatic, "wheated-bourbon", or "wheated-bourbon/medium-wheat". */
export function choiceOf(a: Assignment): string;
/** null for "" ; undefined when the text is not a valid choice. */
export function parseChoice(raw: string): Assignment | null | undefined;

// rule.ts
export type GrainShare = { grain: string; percent: string | number };
export function classifyMashbill(input: { grains: readonly GrainShare[]; isPartial: boolean }): Assignment;
/** What a mashbill row stores. A pick wins; Generic without a pick is unknown; otherwise the rule decides. */
export function styleColumns(input: { grains: readonly GrainShare[]; isPartial: boolean; isGeneric: boolean; picked: Assignment | null }):
  { styleFamily: string; styleLevel: string | null; stylePicked: boolean };
```

- [ ] **Step 1: Write the failing rule tests.** One `it.each` over all rows of the spec's Checks table, expecting `assignmentLabel(classifyMashbill(...))`. The "each under 51%" row is Rye 75, Corn 15, Malted Barley 10. Then:

```ts
const at = (...g: [string, number | string][]) => classifyMashbill({ grains: g.map(([grain, percent]) => ({ grain, percent })), isPartial: false });
const part = (...g: [string, number][]) => classifyMashbill({ grains: g.map(([grain, percent]) => ({ grain, percent })), isPartial: true });

it("puts a share exactly on a line in the higher style, whatever floating point says", () => {
  expect(at(["Corn", "70.8"], ["Rye", "17.1"], ["Malted Barley", "12.1"]).style).toBe("medium-rye");
  expect(at(["Corn", 62], ["Rye", 28], ["Malted Barley", 10]).style).toBe("high-rye");
  expect(at(["Rye", 60], ["Corn", 30], ["Malted Barley", 10]).style).toBe("standard-rye");
});
it("reads grain names as people type them", () => {
  expect(at(["Corn", 70], ["Red Winter Wheat", 16], ["Malted Barley", 14]).style).toBe("traditional-wheat");
  expect(at(["Corn", 60], ["Buckwheat", 20], ["Malted Barley", 20]).family).toBe("uncommon-grain-bourbon");
  expect(at(["Malted Barley", 50], ["Unmalted Barley", 50]).family).toBe("pot-still");
  expect(at(["Malted Barley", 50], ["Barley", 50]).family).toBe("pot-still");
  expect(at(["Malted Rye", 55], ["Corn", 35], ["Malted Barley", 10]).family).toBe("rye-whiskey");
});
it("lets the larger of rye and wheat decide when both are under 10, a tie being rye", () => {
  expect(at(["Corn", 78], ["Wheat", 8], ["Rye", 4], ["Malted Barley", 10]).family).toBe("wheated-bourbon");
  expect(at(["Corn", 78], ["Wheat", 6], ["Rye", 6], ["Malted Barley", 10]).family).toBe("rye-recipe-bourbon");
});
it("falls to Other when no grain has a majority, and to Unknown with no grains", () => {
  expect(at(["Corn", 40], ["Rye", 30], ["Malted Barley", 30])).toEqual({ family: "other", style: null });
  expect(at()).toEqual(UNKNOWN);
});
it("answers a partial recipe only as far as the missing share cannot change it", () => {
  expect(part(["Corn", 60], ["Rye", 36])).toEqual({ family: "rye-recipe-bourbon", style: "high-rye" });
  expect(part(["Rye", 55])).toEqual({ family: "rye-whiskey", style: null });
  expect(part(["Corn", 75])).toEqual(UNKNOWN);
  expect(part(["Corn", 75], ["Rye", 15], ["Malted Barley", 9.5]).style).toBe("medium-rye"); // missing 1 or less counts as complete
});
it("stores a pick over the rule, and unknown for a Generic with no pick", () => {
  const grains = [{ grain: "Corn", percent: 78 }, { grain: "Rye", percent: 10 }, { grain: "Malted Barley", percent: 12 }];
  expect(styleColumns({ grains, isPartial: false, isGeneric: false, picked: null })).toEqual({ styleFamily: "rye-recipe-bourbon", styleLevel: "traditional-rye", stylePicked: false });
  expect(styleColumns({ grains, isPartial: false, isGeneric: false, picked: { family: "wheated-bourbon", style: null } })).toEqual({ styleFamily: "wheated-bourbon", styleLevel: null, stylePicked: true });
  expect(styleColumns({ grains: [], isPartial: false, isGeneric: true, picked: null })).toEqual({ styleFamily: "unknown", styleLevel: null, stylePicked: false });
});
```

- [ ] **Step 2: Write the failing catalog tests.** `parseChoice(choiceOf(a))` returns `a` for every family and every style; `parseChoice("")` is null; `parseChoice("wheated-bourbon/high-rye")`, `parseChoice("unknown")` and `parseChoice("nope")` are undefined; `readAssignment(null, null)` and `readAssignment("nope", null)` are UNKNOWN; `assignmentLabel` of `high-rye-whiskey` is `"Rye Whiskey · High-rye"`. In `grains.test.ts`: `grainFamily("Buckwheat")` is `"buckwheat"` and `grainFamily("Malted Wheat")` is `"wheat"`.
- [ ] **Step 3: Run** `npx vitest run src/lib/mashbill-styles src/lib/tournaments/__tests__/grains.test.ts`. Expected: the new tests fail (module not found; buckwheat gives "wheat").
- [ ] **Step 4: Implement.** In `grainFamily`, match `/\bwheat\b/` and `/\brye\b/` instead of `includes`. Reuse `grainFamily` in `rule.ts` (it returns `"malt"` for any barley); a barley counts as malted when its name has `/\bmalt(ed)?\b/`. Round every sum and difference to 2 decimals before comparing. For a partial recipe missing more than 1 point, classify six times, giving the whole missing share to Corn, Rye, Wheat, Malted Barley, Barley and Oats in turn; keep the assignment if all six agree, the family if only that agrees, else UNKNOWN.
- [ ] **Step 5: Run the same command.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: work out a mashbill's family and style from its grains`.

---

### Task 2: Storage and upgrade

**Files:** Create `drizzle/0065_mashbill_styles.sql`, `src/lib/mashbill-styles/backfill.ts`, `src/lib/mashbill-styles/__tests__/backfill.integration.test.ts`. Modify `drizzle/meta/_journal.json`, `src/db/schema.ts:180-211`, `scripts/migrate.ts`, `scripts/seed.ts:114-148`.

**Interfaces:**
- Consumes: `styleColumns` (Task 1).
- Produces: `mashbills.styleFamily` (`style_family text`), `mashbills.styleLevel` (`style_level text`), `mashbills.stylePicked` (`style_picked boolean not null default false`); `backfillMashbillStyles(db): Promise<number>`, the number of rows calculated.

- [ ] **Step 1: Check the number is free.** `git fetch origin && git ls-tree --name-only origin/main drizzle/ | grep 0065` prints nothing. If taken, use the next number here and in the journal.
- [ ] **Step 2: Write the failing integration test,** using the `describe.skipIf(!url)` pattern of `src/lib/housekeeping/__tests__/missing-links.integration.test.ts`:
  - A new user's Generic mashbills, read straight after the insert, are: High Rye `rye-recipe-bourbon`/`high-rye`; Low Rye `rye-recipe-bourbon`/`traditional-rye`; Wheated `wheated-bourbon`/null; High Wheat `wheated-bourbon`/`high-wheat`; Four Grain `four-grain-bourbon`/null. All have `stylePicked` true.
  - A 75/21/4 row with null `styleFamily` becomes `rye-recipe-bourbon`/`medium-rye` with `stylePicked` false after `backfillMashbillStyles`.
  - A picked row and an `unknown` row are unchanged after two runs, and the second run returns 0.
- [ ] **Step 3: Write the migration.** Statements separated by `--> statement-breakpoint`:
  1. Add the three columns to `mashbills`.
  2. For `is_generic` rows, map the five names above to their keys with `style_picked = true`; every other `is_generic` row gets `style_family = 'unknown'`.
  3. For `is_secret` rows with no `mashbill_grains` and a non-null old `style`, apply the same five-name mapping to `style`, with `style_picked = true`.
  4. `CREATE OR REPLACE FUNCTION seed_generic_mashbills(account integer)` as in `drizzle/0024`, now also inserting the keys and `style_picked = true`. Keep its `NOT EXISTS` guard.

  All other rows keep `style_family` null for the backfill. Do not drop the old `style` column; the next pull request does, so this release can be rolled back. Journal entry: `idx` 65, `tag` `0065_mashbill_styles`, `when` 1798520000000.
- [ ] **Step 4: Implement `backfillMashbillStyles`** over rows where `styleFamily` is null, in one transaction. Type its parameter as `Pick<PostgresJsDatabase<Record<string, unknown>>, "transaction">` or the narrowest type that both `scripts/migrate.ts` and `@/db` satisfy, and do not import `@/db` at runtime. Call it in `scripts/migrate.ts` after `migrate(...)`, logging the count when above 0. In `scripts/seed.ts`, spread `styleColumns(...)` into the three seeded mashbills.
- [ ] **Step 5: Run it.** Create `rickhouse_mashstyles_test` in the `rickhouse-db` container, point `DATABASE_URL` at it, confirm the name, then `npx tsx scripts/migrate.ts` twice and `npx vitest run src/lib/mashbill-styles`. Expected: both migrations succeed; PASS with 0 skipped.
- [ ] **Step 6: Check the bundle.** `npm run build:scripts && node dist/migrate.mjs` against the same database. Expected: `migrations applied`. This is what the container runs.
- [ ] **Step 7: Commit** `feat: store each mashbill's family and style`.

---

### Task 3: Saving

**Files:** Modify `src/lib/admin/schemas.ts:125`, `src/lib/admin/registry.ts:796-900`, `src/lib/expressions/save.ts:335`. Delete `src/lib/mashbill-style.ts`. Test: `src/lib/admin/__tests__/schemas.test.ts`, create `src/lib/admin/__tests__/mashbill-style-save.integration.test.ts`.

**Interfaces:**
- Consumes: `parseChoice`, `choiceOf`, `readAssignment`, `assignmentLabel`, `styleColumns`, the columns.
- Produces: form field `styleChoice` (string, optional, default `""`), parsed by `mashbillSchema` to `Assignment | null`; admin row `values.styleChoice` (`""` unless picked) and `cells.style` (`assignmentLabel`).

- [ ] **Step 1: Write the failing schema tests.** Omitted and `""` give null; `"wheated-bourbon/medium-wheat"` gives the assignment; `"nope"` fails on path `styleChoice` with "Choose a style from the list."
- [ ] **Step 2: Write the failing save tests,** through `RESOURCES.mashbills.save`:
  - 78/10/12 saves as `traditional-rye`; editing it to 72/18/10 stores `medium-rye`.
  - The same edit on a mashbill picked as `wheated-bourbon` keeps the pick; saving it again with `styleChoice: ""` returns it to the rule.
  - A secret named "Test (High Rye)" with 78/10/12 is `traditional-rye`: the name is not read.
  - A Generic with no `styleChoice` saves and is `unknown`.
  - Saving a single malt label makes a 100% Malted Barley mashbill stored as `malt-100`.
  - Another account's identical mashbill is unchanged throughout.
- [ ] **Step 3: Run** `npx vitest run src/lib/admin/__tests__/schemas.test.ts src/lib/admin/__tests__/mashbill-style-save.integration.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement.** Replace `style: inferMashbillStyle(...)` with `...styleColumns(...)` built from the grains actually saved. Do the same where `singleMaltMashbillId` inserts. In `list`, select the new columns and fill `cells.style` and `values.styleChoice`. Delete `mashbill-style.ts`.
- [ ] **Step 5: Run the same command, plus** `npx vitest run "src/app/api/v1/lookups"`. Expected: PASS, with 0 skipped while `DATABASE_URL` is set.
- [ ] **Step 6: Commit** `feat: save a mashbill's style with its recipe`.

---

### Task 4: The Style field

**Files:** Create `src/components/admin/mashbill-style-select.tsx`. Modify `mashbill-dialog.tsx`, `resource-form.tsx:70-78`, `grain-editor.tsx:149`, `registry.ts:750-797` (labels and help), `src/lib/admin/schemas.ts:166`. Test: `e2e/mashbill-popup.spec.ts`, `e2e/admin.spec.ts`, `e2e/configuration-popup-edit.spec.ts`.

**Interfaces:**
- Consumes: `FAMILIES`, `classifyMashbill`, `assignmentLabel`.
- Produces:

```tsx
export function MashbillStyleSelect(props: {
  id: string; value: string; onChange: (value: string) => void;
  isGeneric: boolean; isPartial: boolean; grains: readonly { grain: string; percent: string }[];
}): React.JSX.Element;
```

- [ ] **Step 1: Write the failing browser tests** in `mashbill-popup.spec.ts`, finding the field with `dialog.getByLabel("Style")`:
  - Typing 72/18/10 makes the first option read `Automatic: Rye-recipe Bourbon · Medium rye`; changing the rye to 10 and barley to 18 makes it `Automatic: Rye-recipe Bourbon · Traditional rye`.
  - With Secret on and no grains it reads `Automatic: Unknown, pick one if you know it`.
  - With Generic on, the first option is `Not set` and no option starts with "Automatic".
  - Picking Medium wheat, saving and reopening shows Medium wheat still selected.
  - **Review Focus 1:** open the built-in High Rye, switch Generic off, enter Corn 100, save. The mashbill page shows `Corn`, not High rye.
- [ ] **Step 2: Implement `MashbillStyleSelect`** as a native `<select>` styled like the one in `distillery-dialog.tsx:269`. Each family is an `<optgroup>`: first the family alone (its name), then its styles. Families without styles are plain options.
- [ ] **Step 3: Use it in both forms.** Popup: a `Row` labelled "Style" below Ingredients, held in state from `loaded.styleChoice` and sent as `styleChoice` on create and edit. Switching Generic off sets it to `""`. All fields form: render it beside `GrainEditor` with a `name="styleChoice"` hidden input, also when Generic is on.
- [ ] **Step 4: Change the wording.** "Generic style" becomes "Generic" in the popup chip, the registry label, and the e2e selectors that name it (use `exact: true`). `kindHint` for Generic: "No recipe, just a name and a style." Drop "A trailing style such as (Low Rye) is tagged for tournament matching." from the Name help.
- [ ] **Step 5: Run the three spec files** against a production build and the test database: `npm run test:e2e -- mashbill-popup admin configuration-popup-edit --trace off`. Expected: PASS. Take one screenshot of the popup and look at it.
- [ ] **Step 6: Commit** `feat: pick a mashbill's family or style by hand`.

---

### Task 5: Showing it

**Files:** Modify `registry.ts:1515-1545` (`mashbillOptions`), `src/lib/entities/queries.ts` (`getMashbill`), `src/app/(app)/mashbills/[id]/page.tsx:36`, `src/lib/expressions/queries.ts:60-71,100-105,164-172`, `composition.tsx` (`GrainRecipe`). Test: `src/components/field-guide/__tests__/guide.test.tsx`, `e2e/mashbill-popup.spec.ts`.

**Interfaces:**
- Consumes: `readAssignment`, `assignmentLabel`.
- Produces: `LinkedMashbill.assigned?: Assignment`; `getMashbill` also returns `assigned: Assignment`.

- [ ] **Step 1: Write the failing tests.** `GrainRecipe` renders `Rye-recipe Bourbon · Medium rye` for that assignment and no style line when it is UNKNOWN or missing. The mashbill page shows a `Style` fact, reading `Unknown` when unknown, and `Recipe: Generic` for a Generic one.
- [ ] **Step 2: Implement.** `GrainRecipe` adds one `<p className="fg-muted">` under the recipe; the bottle and label pages both render it. In `mashbillOptions` the hint's style part becomes `assignmentLabel`, left out when unknown, for Generic mashbills too.
- [ ] **Step 3: Run** `npx vitest run src/components src/lib/entities src/lib/expressions`. Expected: PASS. Then open a bottle page, a label page and `/admin/mashbills` in the browser and look at each.
- [ ] **Step 4: Commit** `feat: show the mashbill style on mashbills, labels and bottles`.

---

### Task 6: Flights

**Files:** Modify `src/lib/tournaments/{types,entrants,facts,grains,flight-title}.ts`, `src/db/schema.ts` (remove the old `style` field). Test: `flight-title.test.ts`, `grains.test.ts`, `entrants.test.ts`, `grouping.test.ts` and the tournament integration suites.

**Interfaces:**
- Consumes: `Assignment`, `UNKNOWN`, `readAssignment`, `classifyMashbill` (tests only, and the made-up 100% malt row in `facts.ts`).
- Produces: `MashbillInput` recipe and generic kinds both gain `assigned: Assignment`; `MashbillRow.style` becomes `assigned: Assignment`; `flightStyleWord(mashbills: readonly (MashbillInput | null)[], category: string | null): string | null` in `grains.ts`.

- [ ] **Step 1: Update the tests first.** The `recipe()` helpers set `assigned` from `classifyMashbill`; `generic()` takes the assignment. Remove the `mashbillClass` block. Expected titles for a pair of bottles:

| Both bottles | Category | Title |
|---|---|---|
| 72/18/10 | Bourbon | Medium rye bourbons |
| 75/10/15 and 78/10/12 | Bourbon | Traditional rye bourbons |
| 78/10/12 and 60/35/5 | Bourbon | Bourbons (the family alone says nothing) |
| 70/16/14 and 51/45/4 wheated | Bourbon | Wheated bourbons |
| 70/16/14 wheated, both | Bourbon | Traditional wheat bourbons |
| four grain | Bourbon | Four grain bourbons |
| 95/5 rye | Rye | High-rye ryes |
| 51/39/10 rye | Rye | Barely legal ryes |
| Generic High Rye (a bourbon style) | Rye | Ryes |
| 95/5 rye | Bourbon and Rye mixed | High-rye whiskey |
| 100% malt | American Single Malt | American single malts |
| one Unknown | Bourbon | Bourbons |
| several mashbills | Bourbon | Bourbons |

- [ ] **Step 2: Update the grouping tests.** Keep the expected order in "sorting by mashbill alone" exactly as it is, and add: a secret "(High Rye)" name with 78/10/12 sorts beside 78/10/12, not beside generic High Rye; a recipe with no grains but a picked `high-rye` sorts beside generic High Rye.
- [ ] **Step 3: Run** `npx vitest run src/lib/tournaments`. Expected: FAIL.
- [ ] **Step 4: Implement `flightStyleWord`,** replacing `mashbillClass`. A word is given only when no mashbill is null, a blend or Unknown.
  - All share a style: its name. For Rye Whiskey styles the word is `Barely legal`, `Standard` or `High-rye` when the category contains "rye", else `Barely legal rye`, `Standard rye` or `High-rye whiskey`.
  - Else all share a family: `Wheated`, `Four grain` or `Uncommon grain` for those three; nothing for the rest. Families without styles follow this line too.
  - A Rye-recipe Bourbon style gives nothing when the category contains "rye".
- [ ] **Step 5: Implement grouping.** `mashbillInput` no longer turns a row with a style into a generic one. In `mashbillKey`, use real grains when the recipe is complete; for a generic, partial or grainless mashbill use typical shares keyed by assignment: traditional-rye rye 12, medium-rye rye 18, high-rye rye 30, traditional-wheat or wheated-bourbon alone wheat 15, medium-wheat wheat 20, high-wheat wheat 40, barely-legal-rye rye 53, standard-rye rye 70, high-rye-whiskey rye 95, four-grain-bourbon as today, anything else null. `facts.ts` selects `style_family` and `style_level`.
- [ ] **Step 6: Remove `style` from `src/db/schema.ts`.** `git grep -nE "mashbills\.style\b|m\.style\b|inferMashbillStyle|mashbillClass" -- src scripts` prints nothing.
- [ ] **Step 7: Run** `npx vitest run src/lib/tournaments` with `DATABASE_URL` set. Expected: PASS, 0 skipped.
- [ ] **Step 8: Commit** `feat: name and group flights by mashbill style`.

---

### Task 7: Whole-branch check and pull request

- [ ] **Step 1: Run everything:** `npm run typecheck`, `npm run lint`, `npm test` with `DATABASE_URL` set to the test database, `npm run build`, then the mashbill, configuration, field-guide and tournament e2e specs. For any failure, run the same spec on `origin/main` before calling it pre-existing.
- [ ] **Step 2: Mutation check.** Break each on purpose, see a test fail, and restore it: the 2-decimal rounding, the `/\bwheat\b/` match, the pick winning over the rule, and the popup's reset to Automatic.
- [ ] **Step 3: Upgrade rehearsal.** Migrate a second scratch database at `origin/main`, add a 75/21/4, a secret "X (Low Rye)" with no grains, and a renamed Generic. Migrate it with this branch and check they read Medium rye, Traditional rye (picked) and Unknown.
- [ ] **Step 4: Open the pull request** when the owner asks. State the test counts (CI skips the database-backed suites), the changed flight titles, and that the old `style` column is dropped in the next pull request.
