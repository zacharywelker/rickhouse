# Edit Mode in the Distillery, Mashbill and Finish Popups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Edit button on a distillery, mashbill or finish page opens the data-sheet popup filled with the row, with an "All fields" link to the old generic form.

**Architecture:** The three existing popups gain an optional `edit` prop (loaded row + callbacks). Edit mode saves through `saveEntityEditAction` (slice 1, handles the slug redirect). Because the server `save` overwrites every column, a pure helper `editFormData` builds the payload from the loaded row plus the popup's own fields, so unshown fields are carried through. `EditEntityButton` chooses popup or generic form.

**Tech Stack:** Next.js 16.4 server actions, React client components, vitest (node env, no component tests), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-06-popup-edit-mode-design.md` (parent: `2026-12-04-configuration-data-sheet-design.md`)

## Global Constraints

- Create mode of every popup is unchanged: same props, same payload, same behaviour (`create-with-details-dialog.tsx` is not edited).
- Edit never sends `disclosure` (distillery), so an undisclosed distillery stays undisclosed.
- Slug: name unchanged → send the current slug; name changed → send no slug (server regenerates; slice 1's redirect follows).
- Duplicate checks exclude the row being edited; the "Use it" action is create-only.
- Mashbill footer shows "Used by N bottle(s)" when N > 0 and never blocks the save.
- Titles `Edit <noun>`, save button `Save changes`, description `Changes apply everywhere this is linked.`
- A locked row (`row.locked`) shows its reason instead of any form, in popup and generic mode alike.
- Typed routes need `as Route`; run `tsc` alone, never with a dev server up (host guard).

## Review Focus

- Clearing a field in edit (notes, other names, founded, company) clears it; it is not restored from the loaded row. Test: helper unit test, e2e clear-notes.
- Saving with nothing changed leaves every column identical, including unshown ones (custom slug, other names, company, region, founded). Test: payload test per resource, e2e on a seeded distillery.
- Rename → slug changes → lands on the new URL, no 404 (the slice 1 failure). Test: e2e rename.
- Opening and saving an unchanged finish/distillery does not trip its own duplicate warning. Test: e2e.
- Mashbill: grains round-trip as the same recipe; switching secret ↔ recipe keeps a valid payload; a recipe already used by another mashbill is refused by the server and shown as a notice. Test: e2e.
- "All fields" discards unsaved popup input (accepted; no confirm). Test: e2e opens it after typing and sees the saved values.

---

### Task 1: `editFormData` helper

**Files:**
- Create: `src/lib/admin/popup-edit.ts`
- Test: `src/lib/admin/__tests__/popup-edit.test.ts`

**Interfaces:**
- Produces: `export function editFormData(initial: Record<string, CellValue>, shown: Record<string, string | boolean | null>, omit?: readonly string[]): FormData` (`CellValue` from `@/lib/admin/types`).

- [ ] **Step 1: Write the failing tests** in `popup-edit.test.ts` (use `Object.fromEntries(form.entries())` to assert):
  - carries unshown values: `initial {name:"A", notes:"n", founded:1870}`, `shown {name:"A"}` → `notes:"n"`, `founded:"1870"`.
  - shown overrides: `shown {notes:"x"}` → `notes:"x"`.
  - shown `""` is sent as `""` (so a cleared field clears): `shown {notes:""}` → `notes:""`.
  - shown `null` or `false` removes the key even if initial had it (`isDefunct:true` initial, shown `false` → no `isDefunct`).
  - `true` → `"on"`; initial `true` carried as `"on"`; initial `false`/`null`/`undefined` omitted.
  - `omit: ["disclosure"]` drops it from initial.
  - slug: name unchanged → slug kept; `shown.name` different from `initial.name` → no `slug` key; no `slug` in initial → none added.
- [ ] **Step 2: Run** `npx vitest run src/lib/admin/__tests__/popup-edit.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `editFormData` in `src/lib/admin/popup-edit.ts` exactly to those rules: start from initial (serialising numbers/strings, `true`→`"on"`, dropping null/false/undefined and `omit`), overlay `shown`, then apply the slug rule.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Mutation-check:** change the slug rule to always keep the slug, run, confirm the rename test fails; restore. Do the same for "shown null removes".
- [ ] **Step 6: Commit** `feat: payload helper for editing in a popup (#393)`.

---

### Task 2: `EditEntityButton` routing + finish popup edit mode

**Files:**
- Modify: `src/components/entities/edit-entity-button.tsx`, `src/components/admin/popups/finish-dialog.tsx`, `src/components/admin/popups/popup-shell.tsx`
- Test: `e2e/configuration-popup-edit.spec.ts` (new)

**Interfaces:**
- Produces, used by Tasks 3 and 4:
  - Type `PopupEdit = { id: number; initial: AdminRow; onSaved: () => void; onAllFields: () => void }`, exported from `src/components/admin/popups/popup-shell.tsx`.
  - `PopupShell` gains optional `footerLeft?: React.ReactNode`, rendered at the start of the footer before the problems list.
  - Each popup's props gain `edit?: PopupEdit`; `onCreated` becomes optional (create mode still passes it).
  - `EditEntityButton` unchanged externally. Internally: `POPUP_RESOURCES = ["distilleries","mashbills","finishes"]`; a hook `useEditSpec(resource: string, id: number): ResourceFormSpec | null` extracted from `EditDialog`; state `"closed" | "popup" | "generic"`. For popup resources the button opens `"popup"`; the popup loader renders a bare `Dialog` showing Loading / error / locked reason (same text as `EditDialog`) until a row is available, then the matching popup with `edit`. `onAllFields` sets `"generic"` (existing `EditDialog`). Other resources go straight to `"generic"`.
- Consumes: `saveEntityEditAction.bind(null, resource, id)` has signature `(prev: ActionResult, formData: FormData) => Promise<ActionResult>`; call it with `IDLE_RESULT`.

- [ ] **Step 1: Write the failing e2e** (pattern of `e2e/configuration-entities.spec.ts`: `resetDatabase`, `signIn`, serial). Create a finish with a stamped name on `/admin/finishes`, open its page, press Edit: expect a dialog titled `Edit finish / cask type` (the `spec.singular` lowercased) with the name filled and a footer link "All fields"; change type, Save changes, expect the page to show the new type; reopen Edit and Save changes with nothing changed: no duplicate warning appears and the dialog closes; "All fields" shows the generic form.
- [ ] **Step 2: Run** `npx playwright test e2e/configuration-popup-edit.spec.ts --trace off` (production-like server per memory recipe `e2e-suite-recipe-and-baseline`). Expected: FAIL.
- [ ] **Step 3: Implement** the shell prop, the button routing, and `FinishDialog` edit mode: initial state from `edit.initial.values` (`name`, `finishType` as `picked`, `notes`, `showNotes` when notes exist); duplicate check skips `option.value === edit.id`; save builds `editFormData(initial.values, { name: tidy, finishType: type, notes })` and calls `saveEntityEditAction`; on `ok` call `edit.onSaved()`; texts per Global Constraints; `footerLeft` is an `All fields` text button calling `edit.onAllFields`.
- [ ] **Step 4: Browser-verify the rename redirect before accepting:** rename the finish in the popup, expect the URL to change to the new slug and the page to render (no 404). A server-action `redirect()` called from an async handler (not a form action) may behave differently from slice 1's `useActionState` path; if it does not navigate, fall back to `router.push(result.redirectTo)` is NOT available (the action throws), so instead pass the action through a hidden `<form action>` as `ResourceForm` does and note the deviation in the PR.
- [ ] **Step 5: Run** the e2e again. Expected: PASS. Mutation-check: remove the self-exclusion from the duplicate check, confirm the unchanged-save assertion fails; restore.
- [ ] **Step 6: Commit** `feat: edit a finish in its popup, with a link to the full form (#393)`.

---

### Task 3: Distillery popup edit mode

**Files:**
- Modify: `src/components/admin/popups/distillery-dialog.tsx`
- Test: `e2e/configuration-popup-edit.spec.ts`

**Interfaces:**
- Consumes: Task 2's `PopupEdit`, `footerLeft`, `editFormData`.

- [ ] **Step 1: Write the failing e2e** on the seeded `Bardstown Bourbon Company` distillery page: Edit shows the popup with its company, place and DSP filled; Save changes with no edits leaves founded, notes, other names, slug and company as they were (read them back through "All fields", the generic form); clearing Notes then saving clears it; renaming redirects to the new slug and renders; the row's own name never raises the duplicate warning.
- [ ] **Step 2: Run** it; Expected: FAIL.
- [ ] **Step 3: Implement** edit mode: state initialised from `initial.values` (`companyId`, `city`, `state`, `country`, the three identifiers into `identifiers`, `founded` as string, `isDefunct`, `otherNames`, `notes`); `more` starts with `founded` if founded or defunct, `names` if other names, `notes` if notes; duplicate check excludes `edit.id`; save sends `editFormData(initial.values, shown, ["disclosure"])` where `shown` has every state-backed key (including `otherNames` and `notes` as strings so clearing works, `companyId` as `String(id)` or `null`, `isDefunct` as boolean); the company reference list still loads from `resourceFormSpecAction("distilleries")`.
- [ ] **Step 4: Run** the e2e. Expected: PASS. Mutation-check: drop `otherNames` from `shown`, confirm the carry-through assertion for other names is what fails (or, if other names are cleared by omission, the clear test); restore.
- [ ] **Step 5: Commit** `feat: edit a distillery in its popup (#393)`.

---

### Task 4: Mashbill popup edit mode

**Files:**
- Modify: `src/components/admin/popups/mashbill-dialog.tsx`
- Test: `e2e/configuration-popup-edit.spec.ts`

**Interfaces:**
- Consumes: Task 2's pieces. `initial.values.grains` is a JSON string of `{grain, percent}` rows (`GrainRow`); `initial.cells.uses` is the number of labels using it.

- [ ] **Step 1: Write the failing e2e:** create a recipe mashbill (e.g. Corn 70 / Rye 30) and a secret one; Edit the recipe in the popup, change a percentage, Save changes, expect the page to show the new recipe; footer shows `Used by N bottle(s)` for a mashbill that has labels (use a seeded one) and the save still works; editing a recipe into the same recipe as another mashbill shows the server's refusal as a notice and keeps the popup open; unchanged save keeps the recipe.
- [ ] **Step 2: Run** it; Expected: FAIL.
- [ ] **Step 3: Implement** edit mode: state from `initial.values` (`isSecret`, `isGeneric`, `isPartial`, `name`, `notes`, `grains` parsed with `JSON.parse` into rows, at least one empty row if none); save sends `editFormData(initial.values, { isSecret, isGeneric, isPartial, name: named ? titleCase(name) : "", notes, grains: JSON.stringify(grains) })` where `grains` is `[]` for a generic style; show the used-by line as an extra `problems` entry with `notice: true`-style non-blocking text only when `uses > 0`.
- [ ] **Step 4: Run** the e2e. Expected: PASS. Mutation-check: send `grains` from `initial` instead of state, confirm the changed-percentage assertion fails; restore.
- [ ] **Step 5: Commit** `feat: edit a mashbill in its popup (#393)`.

---

### Task 5: Whole-slice checks and docs

**Files:**
- Modify: `docs/superpowers/specs/2026-12-04-configuration-data-sheet-design.md` (mark slice 2 built, one line)

- [ ] **Step 1:** Run, one at a time and never with a dev server up for `tsc`: `npx tsc --noEmit`, `npx vitest run`, `npx eslint src e2e`; then the full `e2e/configuration-entities.spec.ts` and `e2e/configuration-popup-edit.spec.ts` on a production build. Expected: no new failures; the pre-existing `privacy` e2e failure is not yours.
- [ ] **Step 2:** Add the doc line; commit `docs: slice 2 built (#393)`.
- [ ] **Step 3:** Hand the branch to a reviewer that did not write the code (Sonnet or Codex, per the routing rules), reviewing from `origin/main`.
