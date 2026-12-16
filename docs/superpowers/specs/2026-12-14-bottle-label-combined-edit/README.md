# Combined bottle and label sheet: mockup

Throwaway mockup for [`../2026-12-14-bottle-label-combined-edit-design.md`](../2026-12-14-bottle-label-combined-edit-design.md). Plain HTML, no build step. **Not the app.**

`combined-sheet.html` is one clickable page. The "Page" control at the top switches between Edit a bottle (label collapsed), Edit the label
(label open, no bottle), Add a bottle of this label, and Add, search first. Try: Edit label details, change a proof (ABV follows), edit a share,
click another bottle tab; right-click a photo; Change label to move the bottle; type `pursuit double oak bourbon`, `bardstown`, or an unknown name in the search.

Fonts load from Google Fonts and fall back to system fonts. Values are examples; the search catalog is sample data.

The page was built afterwards; where the mockup differs from the app, see "As built" at the end of the design record. In short: the save is atomic (the mockup's "Make the label save fail" shows a partial save); edit saves navigate as the old page did; the collapsed label has no "Not filled in" line; while moving, hero/hide controls are disabled.

Stills: `screenshots/01` to `08`.
