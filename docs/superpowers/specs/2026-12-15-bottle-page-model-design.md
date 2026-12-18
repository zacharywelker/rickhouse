# Bottle page model: label facts, bottle differences, journal, photos, comparison

Approved by the owner on 2026-12-15 as an interactive model (light mode, sample data): https://claude.ai/artifact/HVj22TuyPF8bDKT3DTq9Tr (private). This refines the merged field guide ([2026-12-12-bottle-field-guide-design.md](2026-12-12-bottle-field-guide-design.md), PRs #508 and #509). Where this document and that one disagree, this one wins.

## Rules for the whole page

- Headings are Title Case or ALL CAPS. Buttons and chips are sentence case. Say less: no hint lines, no explainer paragraphs.
- Missing facts show a dash. Words such as "Not recorded" or "Undisclosed" are used only where a person would say them: an unlinked distillery reads "Undisclosed" with its place.
- Existing tokens and components are the specification. New colors: none. The two non-token colors in the model (stamp ink `#5B7FA6`, stripe overlay `rgba(255,255,255,.36)`) are replaced by existing stamp styling and a token-based overlay.
- No schema migration. No new dependency.

## The page shows one bottle

- A fact is marked with a blue asterisk (`--info`, 15px) only when this bottle's value differs from the value it would inherit (vintage, then label). A fact that exists only on a bottle (pick name, picker, barrel, warehouse, rick or floor, bottled on, filled on, batch with no vintage) is always marked. The value carries the note ("Only this bottle. Other bottles of this label can differ."), opens on hover, keyboard focus or tap, and closes on Escape or a tap elsewhere.
- Selection type is one of Single Barrel (from the producer) or Private Selection (from a store or distributor), shown after the category: `Bourbon · Private Selection`. If both existing flags are true, Private Selection wins.
- Bottles of one label are named by what tells them apart, in this order: pick name; picker; "Barrel N" only when neither exists; batch; acquired date (current year dropped); then store, price, location, opened date, each only if it separates siblings. Identical names get "(n of m)". The switcher shows at most 3 bottles plus "+N"; the selected one is always visible; identical sealed bottles collapse to "Sealed × n".
- Top row, right side: Edit, Duplicate, Delete. Edit opens the bottle/label editor (out of scope here).

## Your Bottle

- Fill dial as shipped. Beneath it: level word left and opened-date tape right (both on the dial's edges), then Sealed | Open | Finished segments at the dial's width. Price is left-aligned with no "paid". From, Acquired, How, Lives: label over value, one hairline between fields. Notes and Groups are dotted chips "+ Note" and "+ Group" when empty.
- Changing status keeps today's confirmations. Sealing a partly used bottle asks first, because sealed means full.
- The tape opens the shipped calendar (Date unknown, Mark sealed).

## Journal pane

- Ratings read `8.7/10` over a flat bar. Flavors are round pills. A tasting shows Nose, Palate, Finish, Overall. The trend plots the latest 15 rated tastings. Only the latest 3 tastings are listed, with "See all N tastings in the Journal".
- A Single Barrel or Private Selection bottle has a Label | (its type) switch; default is this bottle's tastings. Other bottles follow the existing bottle, vintage, label scope.
- "Log a tasting" opens the Journal with this bottle already chosen. The inline tasting form leaves the page.

## Photos

- Reel under the main photo (arrows appear on hover or focus when there is more to scroll), full-size gallery on click. Buttons: Add photo, Manage photos.
- Add photo: file, drag and drop, or link. Paste (Ctrl or Cmd V) works only inside the Add dialog. After a file is accepted the dialog confirms with the success badge on the photo and asks Bottle or Label. Failures are the app's real ones: not an image, over the upload limit, upload did not finish, link unreachable, link is not a photo. HEIC is accepted.
- Manage photos: each photo says Label photo or Your bottle photo, can be dragged or moved with arrows, made main, hidden (label photos) or removed (own).
- A bottle-only photo never satisfies Housekeeping's missing label photo.

## Comparison

- Replaces "Similar bottles" and the per-row compare boxes. Chips ("N like this") select what to compare: one component, All components, Age, Finish group, one finish or maguey. Selection is shown in Composition with the same muted bar and named in the heading. Rows list what is alike and what differs; Details expands a full side-by-side table with mashbill bars.
- Close = same grains each within 3 points, or ages within 1 year. Unknown never counts as alike or different. Whole-blend matching is one-to-one between components. Exact only turns off "close".

## Inferred recipes

- A diagonal stripe on the bar and a hover or tap note. No colored text, no label.

## Not in scope

Edit workflow, schema unification of the two selection flags, dark mode, iOS.
