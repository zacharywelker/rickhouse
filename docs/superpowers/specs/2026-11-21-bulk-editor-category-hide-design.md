# Bulk editor: Category can be hidden while one category is filtered

**Status: approved by the owner, 2026-11-21.**

Follows #359 and PR #385 (which made Age hideable). Only Brand and Label are meant to be always shown; Category stays shown today because a new row cannot be saved without one.

## Why

The owner does not want a column forced on the sheet when it carries no information. With exactly one category filtered, every row is in that category, so the column says the same thing on every row, and a new label can only mean that category.

## The rule (the owner's)

- **Exactly one category filter on:** Category can be hidden in the Fields picker, and **every new label takes that category**.
- **Zero, or two or more:** Category is always shown. A hidden choice is remembered but ignored until exactly one filter is on again.

## Calls made with the owner

1. **The default applies whether Category is shown or hidden** (confirmed). With one filter on, a new label's category is pre-filled and, when the column is shown, still editable.
2. **An existing label keeps its own category.** Only a new label gets the filter's category.
3. **Derived, not stored.** The default is worked out from the filter when drafts are read. A draft started with no category takes the filter's category when exactly one is on, and needs one again if a second filter is added. A category the person typed always wins.

## Goals, non-goals, anti-goals

- **Goals:** the rule above; the Fields picker says why Category is locked when it is.
- **Non-goals:** other columns; changing the category filter itself; the iOS app.
- **Anti-goals:** a new row that cannot be saved with no visible way to fix it (this is why Category cannot hide with zero or many filters); a default that overwrites a typed or existing category.

## Approaches

1. **Derive the default when drafts are read (chosen).** One pure helper applied where the sheet builds its drafts, so display, save and the "needs a category" check all agree, and nothing stored goes stale when the filter changes.
2. **Write the default into each draft when it is created or when the filter changes.** Needs keeping every draft in step with the filter, and a stale category stays after the filter changes. Rejected.

## Where it lives

`SheetColumn` gets a flag in place of Category's `always`; `columnsFor` takes whether exactly one category is filtered; a pure `withDefaultCategory` in `drafts.ts`; the sheet derives `oneCategoryId` from `find.categoryIds` and passes it to `columnsFor`, the Fields picker and the drafts it builds. Pasted rows use the same drafts, so they get the default too (checked, with a fix if the paste notice still counts them as waiting).

## Left to the builder

The picker's wording for the locked state (it should say one category filter is needed); the exact test keystrokes (the existing "a new label under a new brand takes its category" spec shows them).
