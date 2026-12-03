# Bulk editor: Status is just Owned or Open, and Date killed goes (#359 item 8)

**Status: approved by the owner, 2026-12-02.**

## Why

The editor is for open and unopened bottles only (#359 item 8, agreed by the owner). It already loads only bottles whose status is `owned` or `open`, so a bottle the owner sets to Killed, Sold, Traded or Sampled leaves the sheet, with a notice. The owner does not want that to be a thing the sheet offers: the Status cell lists **Owned and Open only**. Finishing a bottle happens where it already does (the bottle page and the phone's fill control and Kill button), not here.

## The changes (the owner's)

1. **The Status cell offers Owned and Open only.** Every other rule about moving between them is unchanged (Open stamps today's date; Owned means sealed and refuses a bottle that has been opened, with the reason).
2. **The Date killed column goes.** With no finished bottles in the sheet, a killed date has no row to sit on. It is listed in `NOT_HERE` (the editor's list of form fields the sheet deliberately does not have), with the reason.

## Calls I made

- **The server-side rules stay for now.** `patchBottleRow` and `statusUpdate` still understand the finished statuses and the killed date; nothing in the sheet can send them any more. Deleting them is a separate cleanup with its own risk, and the owner has not asked for it.
- **The "is now sold, so it is no longer listed here" notice stays.** A bottle can still leave the sheet if it is changed elsewhere; the notice is about that row set, not only about the Status cell.
- **A bottle's current Status still shows its real value** (owned or open, which are the only ones in the sheet).

## Goals, non-goals, anti-goals

- **Goals:** the two changes above, with the tests that pinned the old behaviour updated.
- **Non-goals:** the bottle page, the phone and the server's rules; removing the finished-status code; the Opened and Favorite columns.
- **Anti-goals:** the sheet offering a choice that makes a row vanish; changing how Owned and Open behave.

## Where it lives

`src/lib/bulk-editor/editors.ts` (the Status editor's options), `src/lib/bulk-editor/fields.ts` (`NOT_HERE`), and the tests: `editors.test.ts`, `parity.test.ts` and the two browser tests in `e2e/bulk-editor.spec.ts` that choose Sold and set a killed date.
