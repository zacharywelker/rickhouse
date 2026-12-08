# Entity Popups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Company, brand, store, cooperage and ingredient get data-sheet popups with add and edit, and every add/edit entry point for the eight popup resources opens one `EntityDialog`.

**Architecture:** A new `EntityDialog` replaces `CreateWithDetailsDialog` and routes each resource to its popup (add mode, or edit mode with a `PopupEdit`), falling back to the generic form for categories and tags. The five new popups share a `usePopupSave` hook, `PopupChip` and `PlaceFields`. Edit sends the whole row (`editFormData`) and tidies a name only when changed (`tidyName`), as in slice 2.

**Tech Stack:** Next.js 16.4 server actions, React client components, vitest (node, no component runner), Playwright e2e on a scratch DB.

**Spec:** `docs/superpowers/specs/2026-12-07-entity-popups-design.md` (parent `2026-12-04-configuration-data-sheet-design.md`; slice 2 `2026-12-06-popup-edit-mode-design.md`)

## Global Constraints

- Add mode of the three slice 2 popups keeps its behaviour. `categories` and `tags` keep the generic form.
- Edit sends every field of the row; a cleared field is sent as `""`; a stored name is not re-cased unless changed (`tidyName`); slug: kept while the name is unchanged, none when it changes (companies, brands, stores, cooperages; ingredients have no slug).
- **Rename redirect only from an entity page.** `saveEntityEditAction` redirects when the slug changes; from the list pencil or a picker that would throw the user off their page. So `PopupEdit` gains `follow: boolean` (true only from the entity-page Edit button); when false, edit saves with `saveResourceAction(resource, id, IDLE_RESULT, form)`. The three slice 2 popups are changed for this and nothing else.
- `onCreated(option)` also fires after an edit that came from a picker (the label form's pencil relies on it); `EntityDialog` does that with `createdOptionAction` for resources in `DETAILED_RESOURCES`.
- Cooperage popup has no place fields (columns arrive in slice 4a). Ingredients are not in `DETAILED_RESOURCES` and get no picker route and no `createdOptionAction`.
- Host: run `tsc` alone with `NODE_OPTIONS=--max-old-space-size=2500` and the memory gate in the same command; no tsc with a dev server up; browser runs against the scratch DB (`rickhouse_cfg393_test`, `/tmp/cfg393/env-t2.sh`) when memory allows; stop servers by PID.

## Review Focus

- Rename from the list pencil or a picker does not navigate away; rename from the entity page does. Test: e2e on a store, both ways.
- Edit from a picker's pencil still returns the refreshed option to the label form. Test: existing label-form e2e plus one brand edit from the pencil.
- Ingredient locked row (Fixed/Built-in) shows its reason, not a form; Family is read-only when labels use it; Kind never changes. Test: e2e on a built-in ingredient.
- Unchanged save keeps every unshown field per resource (company website/notes/country, store url/notes/place, brand notes). Test: e2e per resource.
- A brand's nested "Add details…" company popup returns the new company to the brand's picker, and cancelling it leaves the brand popup intact. Test: e2e.
- Store with Online switched on keeps its stored place unchanged. Test: e2e.

---

### Task 1: `EntityDialog`, entry points, and the `follow` flag

**Files:**
- Create: `src/components/admin/entity-dialog.tsx`
- Delete: `src/components/admin/create-with-details-dialog.tsx`
- Modify: `src/components/admin/popups/popup-shell.tsx` (add `follow` to `PopupEdit`), the three slice 2 popups (use `edit.follow`), `src/components/entities/edit-entity-button.tsx`, `src/components/admin/resource-view.tsx`, `src/components/admin/reference-combobox.tsx`, `src/components/expressions/ordered-picker.tsx`
- Test: `e2e/configuration-entity-popups.spec.ts` (new); fix stale selectors in `e2e/admin.spec.ts`, `entities.spec.ts`, `ingredients.spec.ts`, `privacy.spec.ts`, `configuration-entities.spec.ts`, `configuration-popup-edit.spec.ts` as needed

**Interfaces:**
- Produces: `export type PopupResource = DetailedResource | "ingredients"`;
  `export function EntityDialog(props: { resource: PopupResource; open: boolean; onOpenChange: (open: boolean) => void; initialName?: string; defaultCountry?: string; defaultCompanyId?: number; noun?: string; kind?: CategoryKind; category?: string; onCreated?: (option: Option) => void; recordId?: number; row?: AdminRow; follow?: boolean; onSaved?: () => void }): JSX.Element | null`.
  `PopupEdit` becomes `{ id; initial: AdminRow; follow: boolean; onSaved: () => void; onAllFields: () => void }`.
  Later tasks plug their popup into a `POPUPS` map inside `entity-dialog.tsx`: `Record<PopupResource, ComponentType<PopupProps> | undefined>`, where `type PopupProps = { open: boolean; onOpenChange: (o: boolean) => void; initialName?: string; onCreated?: (o: Option) => void; edit?: PopupEdit } & Record<string, unknown>`; a resource absent from the map renders the generic form.

- [ ] **Step 1: Write the failing e2e** in `configuration-entity-popups.spec.ts` (same scaffold as `configuration-popup-edit.spec.ts`: serial, `resetDatabase`, `signIn`). Tests: (a) `/admin/finishes` "Add finish" opens the popup headed "Add finish" (not the generic form); (b) the list pencil on a finish opens "Edit finish / cask type" filled, with "All fields"; a type change saves and the list row shows it; (c) renaming a finish from the list pencil keeps the URL at `/admin/finishes` (no navigation) while the same rename from its entity page navigates (the `follow` flag); (d) "All fields" opens the generic form.
- [ ] **Step 2: Run** `npx playwright test e2e/configuration-entity-popups.spec.ts --trace off` (scratch server up). Expected: FAIL on (a) and (b).
- [ ] **Step 3: Implement** `EntityDialog` per the interface: add mode renders `POPUPS[resource]` (the three slice 2 popups registered now, with their existing add props) or the generic form dialog (move that code from `create-with-details-dialog.tsx` unchanged); edit mode uses `row` or loads with `adminEditSpecAction`, shows loading/error/lock reason, then the popup with `edit = { id, initial, follow: follow ?? false, onSaved, onAllFields }`; `onSaved` closes, calls `props.onSaved`, and when `onCreated` is given and the resource is in `DETAILED_RESOURCES` loads `createdOptionAction(resource, id)` and calls `onCreated(option)`. "All fields" swaps to the generic edit form in the same dialog. In the three slice 2 popups replace the direct `saveEntityEditAction(...)` call with `edit.follow ? saveEntityEditAction(...) : saveResourceAction(resource, edit.id, IDLE_RESULT, form)`.
- [ ] **Step 4: Migrate the entry points:** `EditEntityButton` renders a button and `<EntityDialog … recordId={id} follow />` (delete its private dialogs and `POPUP_RESOURCES`); `resource-view.tsx` replaces its `Dialog`+`ResourceForm` with `<EntityDialog resource={…} open onOpenChange … {recordId, row}/>` for resources in `PopupResource` and keeps the generic dialog for categories/tags; `reference-combobox.tsx` and the two `ordered-picker.tsx` sites swap the component name and keep their props. Delete `create-with-details-dialog.tsx`; `grep -rn create-with-details src e2e` must return nothing.
- [ ] **Step 5: Run** `tsc` (gated, alone), then the new spec, then every spec listed under Files; update selectors that expected the generic form for distilleries, finishes and mashbills (labels and button names change to the popup's: "Save distillery", "Save finish", "Save mashbill", "Save changes"). `privacy.spec.ts` fails on a clean `origin/main` already: confirm that with the baseline, do not chase it. Expected: new spec passes; no other spec newly fails.
- [ ] **Step 6: Mutation-check:** make `follow` always true and confirm test (c) fails; make the list pencil pass `follow`-less rename through `saveEntityEditAction` and see the same; restore.
- [ ] **Step 7: Commit** `refactor: one EntityDialog for every add and edit entry point (#393)`.

---

### Task 2: Shared pieces and the cooperage popup

**Files:**
- Create: `src/components/admin/popups/use-popup-save.ts`, `src/components/admin/popups/place-fields.tsx`, `src/components/admin/popups/cooperage-dialog.tsx`
- Modify: `src/components/admin/popups/popup-shell.tsx` (export `PopupChip`), `src/components/admin/entity-dialog.tsx` (register)
- Test: `e2e/configuration-entity-popups.spec.ts`

**Interfaces:**
- Produces:
  `usePopupSave(args: { resource: PopupResource; edit?: PopupEdit; onCreated?: (option: Option) => void; onOpenChange: (open: boolean) => void }): { saving: boolean; serverError: string | null; clearError: () => void; save: (form: FormData) => Promise<void> }` — add: `saveResourceAction(resource, null, IDLE_RESULT, form)`, then for `DETAILED_RESOURCES` members `createdOptionAction` and `onCreated`; edit: `edit.follow ? saveEntityEditAction(resource, edit.id, …) : saveResourceAction(resource, edit.id, …)`, then `edit.onSaved()`; always closes on success; failure sets `serverError` (a thrown error: "Could not reach the server. Try again."); results are ignored once unmounted.
  `PopupChip(props: { label: string; on: boolean; onToggle: () => void }): JSX.Element` (the markup of `mashbill-dialog.tsx`'s `Toggle`).
  `PlaceFields(props: { value: { city: string; state: string; country: string }; onChange: (next: { city: string; state: string; country: string }) => void }): JSX.Element` — three inputs labelled City, State, Country; state and country normalised on blur with `normalizeState(state, normalizeCountry(country))` and `normalizeCountry`.
  `CooperageDialog(props: PopupProps)`.

- [ ] **Step 1: Write the failing e2e:** add a cooperage from `/admin/cooperages` ("Add cooperage" popup: name, More → Notes), open its page, Edit: popup headed "Edit cooperage" filled; clear Notes and save, reopen, Notes empty; unchanged save keeps the slug; rename from the page lands on the new URL; the stored lower-case name is not re-cased by an unchanged save; a duplicate name in add mode shows "already in your collection" with "Use it" only when opened from a picker (skip the picker half here).
- [ ] **Step 2: Run** the spec. Expected: FAIL (generic form still opens).
- [ ] **Step 3: Implement** the three shared pieces and `CooperageDialog` (Name row `htmlFor="cooperage-name"`, Notes under a "More" row as in the finish popup; save form `editFormData(initial.values, { name, notes })` in edit, `name`/`notes` in add); register it in `POPUPS`.
- [ ] **Step 4: Run** `tsc` (gated) and the spec. Expected: PASS. Mutation-check: send `notes` from `initial` instead of state, confirm the clear-notes assertion fails; restore.
- [ ] **Step 5: Commit** `feat: cooperage popup, with the shared save hook and place fields (#393)`.

---

### Task 3: Company popup

**Files:** Create `src/components/admin/popups/company-dialog.tsx`; modify `entity-dialog.tsx`; test `e2e/configuration-entity-popups.spec.ts`.

**Interfaces:** Consumes Task 2's hook, `PopupChip`, `PlaceFields`. Produces `CompanyDialog(props: PopupProps)`.

- [ ] **Step 1: Write the failing e2e:** add a company from the list (Name, Parent company picker, More → City/State/Country/Website/Notes); open its page; Edit shows the values; change nothing and save, then read every field back through "All fields" (website, notes, country, parent unchanged); clear Website and save, it clears; setting its parent to itself is not offered, and a two-company loop is refused with a notice and the popup stays open; the Parent picker's "Add details…" opens the company popup nested and returns the new company.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `CompanyDialog`: Name row (`htmlFor="company-name"`); Parent company via `ReferenceCombobox resource="companies"` with `excludeIds` = the row's own id, options from `resourceFormSpecAction("companies")` `options.parentId`; More rows reveal City/State/Country (`PlaceFields`), Website, Notes, opened when the loaded row has a value; payload keys `name, parentId, city, state, country, website, notes`; duplicate-name check through `referenceOptionsAction("companies")` excluding the row, "Use it" in add mode with `onCreated` only. Register in `POPUPS`.
- [ ] **Step 4: Run** `tsc` and the spec. Expected: PASS. Mutation-check: drop `website` from the shown payload and a loaded value from `initial`, confirm the unchanged/cleared assertions fail the right way; restore.
- [ ] **Step 5: Commit** `feat: company popup (#393)`.

---

### Task 4: Brand popup

**Files:** Create `src/components/admin/popups/brand-dialog.tsx`; modify `entity-dialog.tsx`; test the spec.

**Interfaces:** Consumes Task 2 and 3. `BrandDialog(props: PopupProps & { defaultCompanyId?: number })`.

- [ ] **Step 1: Write the failing e2e:** add a brand from the list (Name, Company picker, "Non-distiller producer" chip, More → Notes); entity page Edit shows them; unchanged save keeps notes; toggling the chip off saves `isNdp` false; the Company picker's "Add details…" opens the company popup, saving it returns the company to the brand's picker, and cancelling it leaves the brand popup open with its text intact; edit via the label form's pencil (existing label-form spec path) still returns the option.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `BrandDialog`: Name (`htmlFor="brand-name"`), Company picker (`resource="companies"`, options `options.companyId`, `defaultCompanyId` pre-selects in add mode), `PopupChip` for `isNdp`, Notes under More; payload `name, companyId, isNdp, notes`; duplicate check via `referenceOptionsAction("brands")`. Register.
- [ ] **Step 4: Run** `tsc` and the spec. Expected: PASS. Mutation-check: always send `isNdp` true, confirm the toggle-off assertion fails; restore.
- [ ] **Step 5: Commit** `feat: brand popup (#393)`.

---

### Task 5: Store popup

**Files:** Create `src/components/admin/popups/store-dialog.tsx`; modify `entity-dialog.tsx`; test the spec.

**Interfaces:** `StoreDialog(props: PopupProps)`.

- [ ] **Step 1: Write the failing e2e:** add a store from the list (Name, Online chip, Place, Website, More → Notes); entity page Edit; unchanged save keeps url, notes and place; switching Online on hides the place inputs and an unchanged-place save keeps the stored place (read back through "All fields"); rename from the list pencil stays on `/admin/stores`, rename from the entity page navigates (the `follow` flag, on a store).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `StoreDialog`: Name (`htmlFor="store-name"`), `PopupChip` "Online", `PlaceFields` hidden while Online, Website (`url`), Notes under More; payload `name, city, state, country, isOnline, url, notes`; duplicates rely on the server's error shown as a notice (a store's identity is name plus place). Register.
- [ ] **Step 4: Run** `tsc` and the spec. Expected: PASS. Mutation-check: omit the carried place when Online is on, confirm the place read-back assertion fails; restore.
- [ ] **Step 5: Commit** `feat: store popup (#393)`.

---

### Task 6: Ingredient popup

**Files:** Create `src/components/admin/popups/ingredient-dialog.tsx`; modify `entity-dialog.tsx` (ingredients have no `createdOptionAction`: the edit path already skips it); test the spec and `e2e/ingredients.spec.ts` fixes.

**Interfaces:** `IngredientDialog(props: PopupProps)`. Consumes `INGREDIENT_KINDS`, `INGREDIENT_KIND_LABELS`, `FAMILIES`, `lockFor`'s reason (via the edit loader's `row.locked`).

- [ ] **Step 1: Write the failing e2e:** add an ingredient from `/admin/ingredients` (Name, Kind chosen from the kinds, Family shown for the distillate kind); Edit shows Kind read-only; a built-in or fixed ingredient shows its lock reason and no form; Family is read-only with the server's reason when labels use the ingredient (use a seeded one with `cells.uses > 0`, find it by querying the scratch DB); a duplicate name shows the server's "Already exists." as a notice and the popup stays open; update `ingredients.spec.ts` selectors for the new add/edit popups.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `IngredientDialog`: Name (`htmlFor="ingredient-name"`), Kind as chips or a select in add mode and read-only text in edit mode, Family (select, "Not set" default) only when Kind is distillate, read-only when `edit.initial.cells.uses > 0`; payload `name, kind, family` with the stored `kind` and `family` sent unchanged in edit; no duplicate pre-check. Register.
- [ ] **Step 4: Run** `tsc` and both specs. Expected: PASS. Mutation-check: let Family stay editable when used and confirm the read-only assertion fails; restore.
- [ ] **Step 5: Commit** `feat: ingredient popup (#393)`.

---

### Task 7: Whole-slice checks and docs

**Files:** Modify `docs/superpowers/specs/2026-12-04-configuration-data-sheet-design.md` (mark slice 3 built, one line).

- [ ] **Step 1:** Gated `tsc`; `npx vitest run src/lib`; `npx eslint` on changed paths; every e2e spec in Task 1's list plus `configuration-entity-popups.spec.ts`; confirm `grep -rn create-with-details src e2e` is empty. Expected: no new failures (the pre-existing `privacy` failure is not yours).
- [ ] **Step 2:** Add the doc line; commit `docs: slice 3 built (#393)`.
- [ ] **Step 3:** Hand the branch to a fresh reviewer (Sonnet or Codex), range from `origin/main`.
