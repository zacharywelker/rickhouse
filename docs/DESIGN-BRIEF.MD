# Rickhouse — Design Brief

Rickhouse is a field guide to your shelf. Find the bottle you meant to open, remember what you poured, and see what you keep coming back to. The label is the product. The bottle is the one you brought home. A tasting belongs to the label and can point to the bottle you poured from.

Take the collection seriously. Don't take yourself seriously.

## What it looks like

Start with the bottle photo. Give it ivory paper, navy ink, and enough room to breathe. Use Inter for the work of reading and editing, and Source Serif 4 for headlines and the wordmark. Spirit colors help you spot a category. Keep the name alongside the color.

Let the shelf supply the jokes. “Kentucky leads, 17 to everybody else” earns its place because the count is real. Tape and handwriting belong where you'd actually write on a bottle, like an open date or who gave it to you. Rick the dog is retired. [Design system](../DESIGN.md) · [October design decision](superpowers/specs/2026-10-05-design-language-design.md)

The barrel-head logo and ivory light theme are live on the web. Web dark mode still uses charcoal, and iOS ships in light mode. The approved deep-navy palette is waiting to ship. [Light theme and header](https://github.com/zacharywelker/rickhouse/issues/483) · [Dark-mode design](superpowers/specs/2026-12-07-dark-mode-design.md) · [Design tokens](DESIGN-TOKENS.md)

## Where things live

On the web, you land in **Collection**. **Journal**, **Flights**, and **Numbers** sit beside it in the top bar. Groups stay with the shelf. Labels, Housekeeping, and Configuration are in the account menu. Press Command–K to search your own records. At narrow widths, Menu and search take over the bar. On iOS, the center Add tab opens a sheet and leaves you where you were. The two platforms' names are still up for discussion. [Navigation spec](superpowers/specs/2026-11-23-web-navigation-redesign-design.md) · [Shipped web navigation](https://github.com/zacharywelker/rickhouse/issues/392) · [Web and iOS alignment](https://github.com/zacharywelker/rickhouse/issues/477)

## One bottle or a whole shelf

**Add bottle** can start with a search on the web. The search-first option puts **The label** above **The bottle in your hand**. The data-sheet form keeps common facts in short rows and offers a small add control for optional ones. The two options have separate settings. The label's gallery has a hero photo. A bottle can show its own photos first, then its vintage and label photos. You can hide or reorder inherited photos for that bottle. [Add bottle and photo design](superpowers/specs/2026-11-23-add-bottle-redesign-design.md) · [Data-sheet forms](superpowers/specs/2026-11-25-data-sheet-forms-design.md)

Use **Bulk editor** for a shelf's worth of changes. It saves as you go, shows which edits are blocked, and asks before deleting. Brand and Label stay in view as you scroll. Pinning and column order are saved per view. Named views, grouping, import, undo, and bringing over Collection filters are still on the list. [Bulk editor](https://github.com/zacharywelker/rickhouse/issues/308) · [Column controls](https://github.com/zacharywelker/rickhouse/issues/359) · [Deferred work](https://github.com/zacharywelker/rickhouse/issues/479)

**Housekeeping** helps find duplicates and missing facts. **Configuration** has entity pages and edit popups for finishes, distilleries, and mashbills. More popups, places, and maps are open work. The Labels redesign would show how many bottles you own of each label. Its proposed Incomplete filter would look for the facts that matter to the spirit, like a tequila's class or a gin's style. [Housekeeping](https://github.com/zacharywelker/rickhouse/issues/343) · [Configuration](https://github.com/zacharywelker/rickhouse/issues/393) · [Labels](https://github.com/zacharywelker/rickhouse/issues/394) · [Missing details](https://github.com/zacharywelker/rickhouse/issues/485)

## Tonight's pour

Use **Journal** to write down a pour, add flavor tags and a rating, and find it later. Compare two pours or look through related tastings. Keep the rating number next to the color. **Numbers** links its findings back to the bottles behind them. **Flights** is where web tournaments happen. On iOS, **What to drink tonight** can pick a bottle for you. [Journal design](superpowers/specs/2026-12-04-journal-page-design.md) · [Tonight design](superpowers/specs/2026-10-08-tonight-design.md)

## 9. Containers and hierarchy

A rule, a clear heading, and a little space can do most of the work. Give a card to something that needs its own surface, like a photo, a popup, or a data sheet.

## Accessibility

Use WCAG 2.2 AA as the baseline. Name the controls, keep keyboard focus visible, and put errors by the field or action that failed. Pair color with a word, number, or icon. Respect text scaling and reduced motion.
