# Bulk editor: Status is Owned or Open, and Date killed goes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The editor's Status cell offers only Owned and Open, and the Date killed column is gone.

**Architecture:** Override the Status editor's option list; add `dateKilled` to the sheet's `NOT_HERE` list; update the tests that pinned the old behaviour.

**Tech Stack:** Next.js 16, React 19, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-02-bulk-editor-owned-open-design.md` (approved 2026-12-02).

## Global Constraints

- Only the sheet changes: no change to `status-rules.ts`, `opened-rules.ts`, `patchBottleRow` or the lifecycle schema.
- One branch `claude/bulk-editor-status-open-owned` from fresh `origin/main`, one PR, a commit per task. Browser tests run on a scratch database whose name contains `test`, on a free port, with the dev server kept up (it has been ended from outside before; a small restart-if-down loop worked); `node -p "require('zod/package.json').version"` must print 4.x (else `npm ci`). Playwright and the DB-backed suites do not run in CI; put the counts in the PR. Known failures on `main`: `bulk-editor.spec.ts` "lines pasted at the empty row", the Fields-picker tests at about lines 348 and 1049, `bulk-editor-full-page.spec.ts` "the page and the nav run edge to edge", and an order-dependent failure of "a pasted value that breaks a rule" that passes alone.

## Review Focus

1. Switching a bottle between Owned and Open still follows the same rules, including the refusal when an opened bottle is set to Owned (Task 1).
2. The Fields picker no longer lists Date Killed, and nothing else disappeared from it (Task 2).
3. A bottle saved as sold from another tab still leaves the sheet with its notice (unchanged; run the existing spec).

---

### Task 1: The Status cell offers Owned and Open only

**Files:** Modify `src/lib/bulk-editor/editors.ts` (the `status` entry, about line 105); Test `src/lib/bulk-editor/__tests__/editors.test.ts`, `e2e/bulk-editor.spec.ts` (the test "a level opens the bottle, a status the bottle contradicts is refused with the reason, and a sold bottle leaves with a notice", about line 1353).

**Interfaces:** the `status` editor's `spec` is the bottle form's status select with `options` filtered to the values `"owned"` and `"open"`, in that order.

- [ ] **Step 1: Write the failing tests.** Unit: the status editor's spec is a select whose option values are exactly `["owned", "open"]`. Browser: in that e2e test, replace the final "Sold is allowed ..." section: after the "refused with the reason" section, open the Status cell's select and assert its options are exactly "Owned" and "Open" (no Sold, Traded, Killed, Sampled or Wishlist); keep everything before it. Rename the test to drop "and a sold bottle leaves with a notice".
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the filtered options in `editors.ts` (a small helper next to the `status` entry), leaving `bottleSpec` itself and the form untouched.
- [ ] **Step 4: Run** the unit tests, the e2e test, `tsc` and `eslint`. Expected: PASS.
- [ ] **Step 5: Commit** `Bulk editor: the Status cell offers Owned and Open only`.

### Task 2: The Date killed column goes

**Files:** Modify `src/lib/bulk-editor/fields.ts` (`NOT_HERE`, about line 28); Test `src/lib/bulk-editor/__tests__/parity.test.ts`, `e2e/bulk-editor.spec.ts` (the test "Opened is ticked with Space, Favorite likewise, and a date killed before it was opened is refused", about line 1388).

- [ ] **Step 1: Write the failing tests.** Unit: `dateKilled` is a key of `NOT_HERE` with a reason, and no sheet column has the id `dateKilled`. Browser: the Fields picker does not list "Date Killed"; in the existing test remove the Date Killed steps and keep the Opened and Favorite ones; rename it to drop "and a date killed before it was opened is refused".
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the `NOT_HERE` entry ("Not in the sheet: it lists open and unopened bottles only, so a killed date has no row to sit on."). Check `parity.test.ts` still passes.
- [ ] **Step 4: Run** the unit tests (`npx vitest run src/lib/bulk-editor`), the e2e test, the Fields-picker tests that already pass on `main`, `tsc` and `eslint`. Expected: PASS.
- [ ] **Step 5: Commit** `Bulk editor: no Date killed column`.

### Task 3: Verify and open the PR

- [ ] **Step 1:** `npx tsc --noEmit`, `npx eslint src e2e`, `npx vitest run`, all seven bulk editor Playwright specs on the scratch database; a screenshot of the Status select.
- [ ] **Step 2:** Push and open one PR "Bulk editor: Status is Owned or Open, and Date killed goes (#359 item 8)" with what ran and what did not, and say the server rules were left alone on purpose.

## Self-review

Status options: Task 1. Date killed: Task 2. The server rules and the sold-notice are untouched by design (spec "Calls I made").
