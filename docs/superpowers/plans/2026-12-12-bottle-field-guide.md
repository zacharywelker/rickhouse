# Bottle Field Guide Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement the approved bottle/label field guide on the website using real collection data.

**Architecture:** Keep authorization and effective bottle values in the existing server pages. Add a shared data loader for owned-shelf connections and scoped opinion, plus focused presentation components for photo selection, composition, connections and opinion. Reuse existing photo management, note editors and authenticated fill actions.

**Tech Stack:** Next.js App Router, React, TypeScript, Drizzle/Postgres, Tailwind, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-12-bottle-field-guide-design.md`

## Global Constraints

- No new dependencies or schema migrations.
- Only the current owner's shelf bottles are comparison candidates.
- No invented component ages, recipe names, ingredient shares or inferred producer guesses.
- Bottle > vintage > label rating scope; unrated reviews excluded only from numeric average.
- Preserve every spirit-specific fact and existing management workflow.

## Review Focus

- Cross-account labels and bottles must not appear in matches or opinion queries.
- Full/empty confirmation must not race a later fill write or report failed saves as success.
- Secret, partial and unattributed recipes must not become false exact matches.
- Empty photo lists, replaced hero photos and many photos must remain selectable without changing saved order.
- Multiple finish/recipe pairs must retain order, shares and unfinished portions.

### Task 1: Field-guide data and rules

Files: `src/lib/field-guide/{model,store}.ts`, corresponding model tests; enrich `src/lib/expressions/queries.ts` links with location and grain metadata.

- [x] Write and run failing tests for scope precedence, unrated summaries, shelf exclusion and recipe identity.
- [x] Implement pure scope/summary/matching helpers and owner-scoped batched queries.
- [x] Verify focused tests, including historical ratings and undisclosed recipe attribution.

### Task 2: Shared reading components and pages

Files: `src/components/field-guide/{gallery,connections,composition,opinion}.tsx`, shared stylesheet, bottle/label page layouts.

- [x] Build PhotoPlate gallery with full-size selection and small thumbnail controls; keep existing management behind disclosure.
- [x] Implement compact grain/ingredient/source and finish composition with local expansion and large-blend selection.
- [x] Wire both pages to the same presentation, preserve additional spirit facts and management.
- [x] Add render tests for empty/multiple photos, finish pairs, clickable matches and no fabricated recipe names.

### Task 3: Ownership behavior and verification

Files: existing `fill-control.tsx`, applicable fill tests, field-guide browser coverage.

- [x] Reuse date editing, style tape, add full-gauge sealing confirmation and compact ownership presentation.
- [x] Verify typecheck, lint, focused tests, full existing suite and production build.
- [x] Inspect desktop bottle/label pages and exercise thumbnails, connection expansion, scoped opinion and gauge/date behavior.
- [x] Review the complete diff and fix material findings before handing off the branch.

## Execution record

Implemented on `codex/bottle-field-guide`, based on current main (`c244ffa`) in an isolated worktree. The existing unfinished label-entry checkout was left untouched.

Validation (Node 22, matching deployment): 4,388 tests passed; 663 existing database-dependent unit tests skipped. Seven Chromium scenarios passed against a separately created, migrated and seeded disposable database. Typecheck, changed-file lint, production build and diff whitespace checks passed. Both light and dark layouts were inspected.

A separate read-only review found five material issues: full-gauge Keep open persistence, reversed label trend chronology, unqualified inferred producers, missing producer/place comparisons for components without recipes, and flavor ingredients presented as bases. Reproduction tests were added, all five were fixed, and the full suite rerun. The full-gauge browser test also exercises offline refusal and retry.

Implementation preserves authenticated server actions, photo-order management, note editing, groups, approvals, vintage tables and additional spirit facts. Proof and Bottled in Bond also expand the shared shelf list. Component ages stay explicitly unknown because the schema does not record them; no schema migration or new runtime dependency was introduced.

The browser-layout assertion is scoped to the redesigned page; the existing app navigation's narrow-window breakpoint behavior is outside this change. Node 24 caused an unrelated existing sign-in Request error; browser verification used deployment's Node 22 runtime.
