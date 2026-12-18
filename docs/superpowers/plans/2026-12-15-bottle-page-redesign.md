# Bottle Page Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the bottle page (`/bottles/[id]`) to the approved model: per-bottle difference marks, bottle switcher, centered fill cluster, Journal pane, photo flows, and a Comparison section.

**Architecture:** Decisions live in pure, tested functions under `src/lib/field-guide/` (differences, selection, bottle names, comparison, journal pane). Data comes from two extended queries in `src/lib/field-guide/store.ts`. UI changes are small components in `src/components/field-guide/` wired into the existing `page.tsx`; shipped components (`FillControl`, `OpenedTape`, `BottleStamps`, `GuideGallery`, photo routes) are reused, not redrawn.

**Tech Stack:** Next.js App Router, TypeScript, Drizzle on Postgres, Vitest, Playwright, existing CSS in `field-guide.css`.

**Spec:** `docs/superpowers/specs/2026-12-15-bottle-page-model-design.md` (refines `2026-12-12-bottle-field-guide-design.md`). Interactive model: https://claude.ai/artifact/HVj22TuyPF8bDKT3DTq9Tr

## Global Constraints

- Headings Title Case or ALL CAPS; buttons and chips sentence case; no hint or explainer lines.
- Asterisk is `--info`, 15px; success badge is `--success`; no new colors, no new dependency, no migration.
- Selection type is one value: "Single Barrel" or "Private Selection"; if both flags are set, "Private Selection".
- Asterisk baseline is the value the bottle would inherit (vintage, then label).
- Close comparison: each grain within 3 points, or ages within 12 months. Unknown is never alike or different.
- Switcher shows at most 3 bottles plus "+N". Trend plots at most 15 rated tastings. The pane lists at most 3 tastings.
- Upload limit is `MAX_UPLOAD_BYTES` from `src/lib/images.ts`; HEIC and HEIF are accepted by the app.
- Sealing a partly used bottle keeps the existing confirmation (sealed means full; see `status-rules.ts`).
- Only the signed-in owner's bottles appear in any comparison or sibling list.

## Review Focus

1. Resealing a partly used bottle from the Sealed segment must ask, never set the level to full silently. (Task 8)
2. A label with 12 bottles and with identical sealed twins: switcher stays one row, selection survives opening one of a twin group. (Tasks 2, 7)
3. A bottle whose proof equals its vintage's but not its label's: no asterisk; equal-looking numbers like `112.0` and `112` are equal. (Task 1)
4. A mixed upload (one good file, one bad) and a failed second request after a successful first: no half-attributed photo, no lost file. (Task 12)
5. A Private Selection bottle with no tastings while its label has several; a rated-null tasting in the trend. (Tasks 4, 9)

## Decisions Needed Before Starting

- Keep `FillNudge` (the existing "reached empty" and "back to full" prompts) beside the new segments? Default in this plan: keep it, since the model removed only the hint text. Task 8 depends on this.
- Pursuit-style labels have both an inferred distillery (`expression_distilleries.is_inferred`) and flagged mashbills. Which flags mean "inferred recipe" for the stripe? Default: `isSecret` or `isGeneric` or `isPartial` (the set `mashbillHoverKey` already treats as non-comparable). Task 11 depends on this.

---

### Task 1: Difference and selection rules

**Files:**
- Create: `src/lib/field-guide/overrides.ts`, `src/lib/field-guide/selection.ts`
- Test: `src/lib/field-guide/__tests__/overrides.test.ts`, `src/lib/field-guide/__tests__/selection.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type OverrideFact = "proof"|"size"|"age"|"batch"|"barrel"|"pick"|"picker"|"bottledOn"|"filledOn"|"warehouse"|"rickFloor";
  export type FactPair = { bottle: string | number | null; inherited: string | number | null };
  export function differsFromInherited(pair: FactPair): boolean;
  export function overriddenFacts(facts: Partial<Record<OverrideFact, FactPair>>): Set<OverrideFact>;
  export type SelectionKind = "Single Barrel" | "Private Selection";
  export function bottleSelection(bottle: { isSingleBarrel: boolean; isSingleBarrelPick: boolean }, label: { alwaysSingleBarrel: boolean }): SelectionKind | null;
  ```

- [ ] **Step 1: Write failing tests** (`overrides.test.ts`): `bottle null → false`; `{bottle:"112.0",inherited:"112"} → false`; `{bottle:112.3,inherited:110.9} → true`; `{bottle:"4417",inherited:null} → true`; `{bottle:" Binny's ",inherited:"binny's"} → false`; `overriddenFacts({proof:{bottle:112,inherited:110.9},size:{bottle:750,inherited:750}})` equals `new Set(["proof"])`. (`selection.test.ts`): both flags → `"Private Selection"`; pick only → `"Private Selection"`; single only → `"Single Barrel"`; `alwaysSingleBarrel` only → `"Single Barrel"`; neither → `null`.
- [ ] **Step 2:** Run `npx vitest run src/lib/field-guide/__tests__/overrides.test.ts src/lib/field-guide/__tests__/selection.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement both modules.** Numbers compare with `Number()`, strings trimmed and lower-cased; inherited `null` with a present bottle value is a difference.
- [ ] **Step 4:** Re-run the command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: difference and selection rules for the bottle page`.

### Task 2: Bottle names and switcher grouping

**Files:**
- Create: `src/lib/field-guide/bottle-names.ts`
- Test: `src/lib/field-guide/__tests__/bottle-names.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type SiblingBottle = { id:number; state:"sealed"|"open"|"finished"; fillPct:number; pickName:string|null; pickedBy:string|null; barrelNumber:string|null; batch:string|null; dateAcquired:string|null; storeName:string|null; pricePaid:number|null; location:string|null; dateOpened:string|null };
  export type BottleLabel = { id:number; base:string; main:string; status:string; groupKey:string|null };
  export function bottleLabels(siblings: SiblingBottle[], today: string): BottleLabel[];
  export type SwitcherItem = { ids:number[]; label:BottleLabel; count:number };
  export function switcherItems(labels: BottleLabel[], selectedId: number, maxVisible?: number): { visible: SwitcherItem[]; more: SwitcherItem[] };
  ```

- [ ] **Step 1: Write failing tests.** Pick name leads and drops the barrel (`"Fall Staff Pick"`, `"Total Wine"`); barrel only when no name (`"Barrel 4417"`); same picker twice → `"Binny's · Barrel 1"`, `"Binny's · Barrel 2"`; no names: acquired `2026-11-07` with `today` in 2026 → `"Nov 7"`; two bottles with the same date and different state → labels still differ through `status`; two identical sealed → `"Bottle (1 of 2)"` and `"Bottle (2 of 2)"` with one `groupKey`; `switcherItems` with 12 distinct bottles and `maxVisible` default `3` → `visible.length === 3`, `more.length === 9`; selected id in the overflow still appears in `visible`; four identical sealed → one item with `count === 4`.
- [ ] **Step 2:** Run `npx vitest run src/lib/field-guide/__tests__/bottle-names.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Order of preference is fixed by the spec; extra separators (store, price, location, opened) are added one at a time and kept only if they raise the count of distinct `main + status` pairs. `status` text: `"Sealed"`, `"Open · {fillPct}%"` (`"Open · Full"` at 100), `"Finished"`.
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: name sibling bottles by what tells them apart`.

### Task 3: Comparison engine

**Files:**
- Create: `src/lib/field-guide/compare.ts`
- Test: `src/lib/field-guide/__tests__/compare.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const CLOSE_MASHBILL_POINTS = 3; export const CLOSE_AGE_MONTHS = 12;
  export type CompareComponent = { distilleryId:number|null; grains:{ grain:string; percent:number }[]|null };
  export type CompareBottle = { id:number; components:CompareComponent[]; ageMonths:{ min:number; max:number }|null; finishIds:number[]; proof:number|null; pricePaid:number|null; rating:number|null };
  export type CompareTarget = { kind:"all" } | { kind:"component"; index:number };
  export type Verdict = "same"|"close"|"part"|"different"|"unknown";
  export type Comparison = { score:number; mashbill:{ verdict:Verdict; matched:number; of:number }; distillery:{ verdict:Verdict; shared:number; of:number }; age:{ verdict:Verdict }; finish:{ verdict:Verdict; shared:number[] }; proofDelta:number|null; priceDelta:number|null };
  export function compareBottles(focus: CompareBottle, other: CompareBottle, target: CompareTarget, exact: boolean): Comparison;
  ```
- Consumes: nothing.

- [ ] **Step 1: Write failing tests.** `70/16/14` vs `70/16/14` → mashbill `"same"`; vs `71/17/12` → `"close"`; vs `68/20/12` (wheat off by 4) → `"different"`; vs different grain set → `"different"`; vs `grains:null` → `"unknown"` and `score` unchanged by it. Whole blend (3 components vs 2 sharing two, one-to-one): `{ verdict:"part", matched:2, of:3 }`; with `exact === true` → `"different"`. Distillery ids unknown on either side → `"unknown"`. Age `5–19 yrs` vs `15 yrs` → `"close"`; `exact` → `"different"`. Finish `[1,2,3]` vs `[1,3,9]` → `"part"`, `shared:[1,3]`. A candidate component can match only one focus component (test with two identical focus components against one candidate component → `matched:1`).
- [ ] **Step 2:** Run `npx vitest run src/lib/field-guide/__tests__/compare.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Greedy one-to-one pairing sorted by verdict strength. Score weights: mashbill same 4, close or part `1 + 2·matched/of`; distillery same 2, part 1; age same 1.5, close 1; finish same 1.5, part 1.
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: comparison engine with close and whole-blend matching`.

### Task 4: Journal pane model

**Files:**
- Create: `src/lib/field-guide/pane.ts`
- Test: `src/lib/field-guide/__tests__/pane.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type PaneTasting = { id:number; bottleId:number|null; tastedOn:string; rating:number|null; nose:string|null; palate:string|null; finish:string|null; overall:string|null; tags:string[] };
  export type PaneScope = "bottle" | "label";
  export function defaultPaneScope(selection: SelectionKind | null): PaneScope;
  export function paneModel(all: PaneTasting[], bottleId: number, scope: PaneScope): { list: PaneTasting[]; latestThree: PaneTasting[]; trend: PaneTasting[]; average: number|null; best: number|null; flavors: string[] };
  ```
- Consumes: `SelectionKind` from Task 1.

- [ ] **Step 1: Write failing tests.** `defaultPaneScope("Private Selection") === "bottle"`, `defaultPaneScope(null) === "label"`. 20 rated tastings → `trend.length === 15` and they are the latest 15 by date; `average` and `best` use all 20. `scope:"bottle"` keeps only that bottle's tastings. A tasting with `rating:null` is in `list` and `latestThree` but not `trend` and not in `average`. A bottle with none while the label has several: `paneModel(all, id, "bottle").list` is empty, `"label"` is not.
- [ ] **Step 2:** Run `npx vitest run src/lib/field-guide/__tests__/pane.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Sorting by `tastedOn` then `id`; the 15 and 3 limits are exported constants (`TREND_LIMIT`, `LIST_LIMIT`).
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: journal pane model with scope, trend window and latest three`.

### Task 5: Shelf, sibling and opinion queries

**Files:**
- Modify: `src/lib/field-guide/model.ts` (`ShelfBottle`, `OpinionNote`), `src/lib/field-guide/store.ts`
- Test: `src/lib/field-guide/__tests__/store.integration.test.ts` (opt-in DB suite, like the other `*.integration.test.ts`)

**Interfaces:**
- Produces:
  ```ts
  // ShelfBottle gains:
  components: CompareComponent[]; finishIds: number[]; ageMonths: { min:number; max:number }|null; pricePaid: number|null;
  // OpinionNote gains: nose: string|null; palate: string|null; finish: string|null;
  export async function siblingBottles(ownerId: number, expressionId: number): Promise<SiblingBottle[]>;
  ```
- Consumes: `CompareComponent` (Task 3), `SiblingBottle` (Task 2).

- [ ] **Step 1: Write failing integration test.** Seed one owner with a label, two bottles, a three-grain mashbill, two finishes: `fieldGuideShelf(ownerId)` returns `components[0].grains` as numbers summing 100, `finishIds` length 2; another owner's bottle never appears; `siblingBottles` returns both bottles with `pickName` and `barrelNumber`; `fieldGuideOpinion` notes carry `nose`, `palate`, `finish`.
- [ ] **Step 2:** Run against the scratch database (see Verification). Expected: FAIL.
- [ ] **Step 3: Extend the queries.** Grains and finishes come from the existing `expression_mashbills` and finish join tables as arrays in the same select (no per-bottle queries). Read `GrainRecipe` in `composition.tsx` for the grain and percent column names.
- [ ] **Step 4:** Re-run. Expected: PASS. Then time `fieldGuideShelf` on a seeded 500-bottle owner and record the number in the PR.
- [ ] **Step 5: Commit** `feat: shelf components, finishes and sibling bottles for the field guide`.

### Task 6: Page chrome, asterisk and selection line

**Files:**
- Create: `src/components/field-guide/tap-note.tsx`
- Modify: `src/app/(app)/bottles/[id]/page.tsx`, `src/components/field-guide/field-guide.css`
- Test: `src/components/field-guide/__tests__/guide.test.tsx`, `e2e/field-guide.spec.ts`

**Interfaces:**
- Produces:
  ```tsx
  export function TapNote(props: { note: string; children: ReactNode; mark?: boolean }): JSX.Element;
  ```
  Renders `children` as a focusable (`tabIndex=0`) element with `data-note`; shows the note on hover, focus or tap; closes on Escape and outside tap; `mark` adds the asterisk.
- Consumes: `overriddenFacts`, `bottleSelection` (Task 1).

- [ ] **Step 1: Write failing tests.** `renderToStaticMarkup(<TapNote note="x">112.3</TapNote>)` contains `tabindex="0"` and `data-note="x"`. E2E (`field-guide.spec.ts`): on a seeded bottle whose proof differs from its label, the Proof value has the asterisk and, after a click, the note text is visible; Escape hides it; a bottle with equal proof has no asterisk; the category line reads `Bourbon · Private Selection` for a pick and never contains both types.
- [ ] **Step 2:** Run the unit test, then the e2e spec. Expected: FAIL.
- [ ] **Step 3: Implement.** In `page.tsx`: compute `overriddenFacts` (baseline = release value, else label value, from the variables the page already derives), wrap Proof, ABV, Size, Age and the identity details in `TapNote`, replace the category line with `bottleSelection(...)`, top row buttons `Edit`, `Duplicate`, `Delete`, heading `Details` (was "Label and bottle details"), delete the "Specs belong to the label" paragraph, replace the hero spec spans with the stat strip (Proof, ABV, Size, Your rating).
- [ ] **Step 3b:** Dotted chips `+ Note` (when `row.bottle.notes` is empty) and `+ Group` (beside the existing `BottleGroups` list) per spec.
- [ ] **Step 4:** Re-run both. Expected: PASS. Run `npm run typecheck`.
- [ ] **Step 5: Commit** `feat: difference marks, selection line and page copy pass`.

### Task 7: Bottle switcher

**Files:**
- Create: `src/components/field-guide/bottle-switcher.tsx`
- Modify: `page.tsx`, `field-guide.css`
- Test: `e2e/field-guide.spec.ts`

**Interfaces:**
- Produces: `export function BottleSwitcher(props: { items: SwitcherItem[]; more: SwitcherItem[]; selectedId: number }): JSX.Element` — links to `/bottles/{id}`; "+N" opens a menu closed by Escape or outside click.
- Consumes: `siblingBottles` (Task 5), `bottleLabels`, `switcherItems` (Task 2).

- [ ] **Step 1: Write failing e2e.** Label with 5 seeded bottles: at most 3 buttons and a "+2" button; the current bottle is `aria-pressed`; choosing one in the menu navigates and keeps one visible; the top row stays one line (height ≤ 36px at 1100px wide); a label with one bottle renders no switcher.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement.** Render nothing when there is one bottle. Use real links so navigation, back button and deep links work.
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: bottle switcher with overflow menu`.

### Task 8: Your Bottle cluster

**Files:**
- Create: `src/components/bottles/status-segments.tsx`
- Modify: `src/components/bottles/fill-control.tsx` (compact variant), `page.tsx`, `field-guide.css`
- Test: `e2e/fill.spec.ts`, `e2e/fill-nudge.spec.ts`

**Interfaces:**
- Produces: `export function StatusSegments(props: { state:"sealed"|"open"|"finished"; onSeal:()=>void; onOpen:()=>void; onFinish:()=>void; busy?:boolean }): JSX.Element` — three `aria-pressed` buttons the width of the dial.
- Consumes: the existing flows inside `FillControl` (`askSeal`, `askOpened`, `askKill`, `setBottleOpenAction`, `killBottleAction`); `OpenedTape` from `src/components/journal/opened-tape.tsx` for the date.

- [ ] **Step 1: Write failing e2e.** (a) On a bottle at 60% open, click Sealed: the existing seal confirmation appears and the level is unchanged until confirmed (Review Focus 1). (b) Open on a sealed bottle stamps today's date and shows the tape. (c) Finished uses the existing kill confirmation. (d) The dial's top edge and the price's top edge are identical before and after each change (measure bounding boxes). (e) Tape click opens the calendar inside the column.
- [ ] **Step 2:** Run `npx playwright test e2e/fill.spec.ts --trace off` against the scratch database. Expected: new cases FAIL.
- [ ] **Step 3: Implement.** Replace the compact variant's toggle and kill buttons with `StatusSegments`, mapped onto the flows listed above, untouched. Layout: dial centered; one row of width equal to the dial with the level word left and tape right; segments below; price left-aligned (no "paid"); facts as label over value with one hairline between fields. Honor the Decision on `FillNudge`.
- [ ] **Step 4:** Re-run both fill specs. Expected: PASS.
- [ ] **Step 5: Commit** `feat: centered fill cluster with status segments`.

### Task 9: Journal pane and the Log a tasting link

**Files:**
- Create: `src/components/field-guide/journal-pane.tsx`
- Modify: `src/lib/journal/url.ts` (`JournalUrl.pour: number | null`), the Journal page and composer (`src/components/journal/composer.tsx`, prop `initialTarget?: PourTarget`), `page.tsx`; delete `src/components/field-guide/opinion.tsx` and the `TastingNotes` use from the page
- Test: `src/lib/journal/__tests__/url.test.ts`, `e2e/journal-composer.spec.ts`, `e2e/field-guide.spec.ts`

**Interfaces:**
- Produces: `export function JournalPane(props: { bottleId:number; label:string; selection:SelectionKind|null; tastings:PaneTasting[]; logHref:string }): JSX.Element`; `journalHref({ pour: bottleId })` → `/journal?pour={id}`.
- Consumes: `paneModel`, `defaultPaneScope` (Task 4); `RatingBar`, `Trend` patterns from `src/components/journal` (read `detail-pane.tsx` for the markup to copy).

- [ ] **Step 1: Write failing tests.** `parseJournalUrl(new URLSearchParams("pour=7")).pour === 7`; `journalHref({ pour: 7 })` round-trips; a non-numeric `pour` parses to `null`. E2E: "Log a tasting" lands on `/journal?pour={id}` with that bottle selected in the writing area; the pane shows `8.7/10`, round flavor pills, Nose, Palate, Finish, Overall; a Private Selection bottle shows a Label | Private Selection switch defaulting to this bottle, and switching changes the average; at most 3 tastings are listed and a "See all N" link appears past 3.
- [ ] **Step 2:** Run the unit test and the two specs. Expected: FAIL.
- [ ] **Step 3: Implement.** Pane client component holds the scope state; trend dots select a tasting. Composer reads `initialTarget` once on mount and calls its existing `pourAnother`.
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: journal pane and the log-a-tasting shortcut`.

### Task 10: Comparison section and Composition selection

**Files:**
- Create: `src/components/field-guide/comparison.tsx`
- Modify: `src/components/field-guide/composition.tsx` (chips, selection, remove inline `GuideConnections` and `GuidePinnedConnections`), `connections.tsx` (delete after use), `page.tsx`, `field-guide.css`
- Test: `src/components/field-guide/__tests__/guide.test.tsx`, `e2e/field-guide.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export type SelectionPick = { kind: "finish" | "ingredient"; id: number } | { kind: "age" | "finish-group" };
  export function GuideComparison(props: { focus: CompareBottle; shelf: ShelfBottle[]; target: CompareTarget; pick: SelectionPick | null; exact: boolean }): JSX.Element;
  ```
  `GuideSelectionProvider` state becomes `{ target: CompareTarget; pick: SelectionPick | null; exact: boolean }`; choosing a pick clears the component target and the reverse.
- Consumes: `compareBottles` (Task 3), `ShelfBottle` (Task 5), existing `shelfMatches` for the on-shelf rule (status owned or open, level above 0).

- [ ] **Step 1: Write failing tests.** Component: a selected component renders the muted-bar class and the heading text "matching component 2"; All components is the default for blends; selecting a finish clears a component selection. E2E: "N like this" counts equal the list lengths; Exact only removes close rows; Details expands a table whose mashbill row contains bars (not text); a finish click opens its link strip and selects it; no per-row compare boxes remain; no sidebar pinned list remains.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** Rows list Alike and Differs with ✓ ≈ ≠ ▲ ▼ and unknown omitted; full table caption "Full comparison", column headers are the two bottle names; the Rating row has no verdict; blank verdict where unknown. Keep the owner and on-shelf filtering in the shelf query, not the client.
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: comparison section and unified composition selection`.

### Task 11: Inferred recipes

**Files:**
- Modify: `src/components/field-guide/composition.tsx` (`GrainRecipe`), `field-guide.css`
- Test: `src/components/field-guide/__tests__/guide.test.tsx`

**Interfaces:**
- Produces: `export function isInferredRecipe(m: { isSecret?: boolean; isGeneric?: boolean; isPartial?: boolean }): boolean` in `src/lib/field-guide/model.ts`.
- Consumes: `TapNote` (Task 6), the existing `Inferred` primitive in `src/components/ui/inferred.tsx` (read it first; reuse its note wording if it has one).

- [ ] **Step 1: Write failing test.** A flagged mashbill renders the `fg-inferred` bar class and a `TapNote`; an unflagged one renders neither; no text "inferred" appears in the visible markup outside the note.
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3: Implement.** Diagonal stripe via a repeating gradient overlay built from `color-mix` on an existing token; the note is attached to the whole component block and focusable (so single-recipe labels work from the keyboard).
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: striped bars and a quiet note for inferred recipes`.

### Task 12: Photos

**Files:**
- Create: `src/components/field-guide/add-photo-dialog.tsx`, `src/lib/field-guide/photo-errors.ts`
- Modify: `src/components/field-guide/gallery.tsx` (reel, hover arrows, edge fade), `photo-manager.tsx` and its children (badges, drag), `page.tsx`
- Test: `src/lib/field-guide/__tests__/photo-errors.test.ts`, `e2e/photo-slot.spec.ts`, `e2e/bottle-photo-layout.spec.ts`, `e2e/photo-staged.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export type PhotoFailure = "not-an-image" | "too-big" | "did-not-finish" | "link-unreachable" | "link-not-a-photo";
  export function checkFile(file: { name:string; type:string; size:number }): PhotoFailure | null;
  export function failureMessage(failure: PhotoFailure): string;
  export function AddPhotoDialog(props: { bottleId:number; expressionId:number; trigger: ReactNode }): JSX.Element;
  ```
- Consumes: `MAX_UPLOAD_BYTES` and `extensionForType` from `src/lib/images.ts`; routes `POST /api/bottles/[id]/images` (`images`, `staged`, `bottleOnly=1`), `POST /api/expressions/[id]/photo` (`photo`, `staged`, `hero=0`), `POST /api/photos/stage` (link → token); `saveBottlePhotoLayout`.

- [ ] **Step 1: Write failing tests.** `checkFile({name:"a.heic",type:"image/heic",size:1000}) === null`; `type:"text/plain"` → `"not-an-image"`; `size: MAX_UPLOAD_BYTES + 1` → `"too-big"`. E2E: choosing a file shows the success badge on the preview, then Bottle or Label; Bottle posts to the bottle route with `bottleOnly=1`, Label to the label route with `hero=0`; a server error response shows "Upload Failed" with Try again and keeps nothing attached; a mixed batch attaches only the good file and says how many were skipped; pressing paste on the page does nothing, while paste inside the dialog stages an image; the reel arrows are hidden until hover or focus and only in a scrollable direction; Manage shows Label photo or Your bottle photo on each tile and drag reorder persists after reload.
- [ ] **Step 2:** Run the unit test and the specs. Expected: FAIL.
- [ ] **Step 3: Implement.** Hold the chosen files in component state until the person picks Bottle or Label; only then send the request. Link: stage first (`/api/photos/stage`), preview from `previewUrl`, then attach by token. Reuse the existing drag library the bulk editor uses (read `src/components/bulk-editor` imports before choosing).
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5: Commit** `feat: photo reel, attribution step and real upload failures`.

### Task 13: Housekeeping, stamps, copy audit and full verification

**Files:**
- Modify: `src/lib/housekeeping/` photo queries if the test shows a gap; `e2e/field-guide.spec.ts`
- Test: `src/lib/housekeeping/__tests__/photo-queries.integration.test.ts`, `e2e/housekeeping-photos.spec.ts`, `e2e/field-guide.spec.ts`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write failing tests.** Integration: a label whose only photo is a bottle photo is still listed as missing a label photo. E2E: at viewport widths 864, 1001, 1100, 1440 and 1728 the stamp block is visible and its bounding box overlaps neither the stat strip nor the title; a script collects every `h1, h2, h3` and dialog title on the page and asserts Title Case or all caps (small words `a`, `an`, `and`, `of`, `the`, `to` lowercase).
- [ ] **Step 2:** Run both. Expected: the Housekeeping case may already pass; if it does, keep the test as the pin and do a mutation check (break the query, see it fail, restore).
- [ ] **Step 3:** Fix any gap found. Keep `BottleStamps` and `stamp-placement.ts` as they are; only reposition if the overlap test fails.
- [ ] **Step 4:** Run `npm run typecheck`, `npm run lint`, `npx vitest run`, and the full Playwright suite on the scratch database.
- [ ] **Step 5: Commit** `test: housekeeping pin, stamp placement and heading audit`.

## Verification

- Unit: `npx vitest run <path>`; full: `npx vitest run`, `npm run typecheck`, `npm run lint`.
- Integration and e2e are not run in CI. Run them against a throwaway database: assert the database name is not `rickhouse` before any reset, set `UPLOAD_DIR` to a temp folder and `COLA_LOOKUP=false`, start the dev server on `localhost` (not `127.0.0.1`), and run Playwright with `--trace off`. Show the pass counts in each PR.
- Migrations: none expected. If one becomes necessary, `drizzle-kit generate` fails in this repo: hand-write the SQL as `0065_*.sql` and its journal entry.
- Ship as a stack: PR 1 Tasks 1 to 4, PR 2 Tasks 5 and 6, PR 3 Tasks 7 and 8, PR 4 Task 9, PR 5 Tasks 10 and 11, PR 6 Task 12, PR 7 Task 13.
