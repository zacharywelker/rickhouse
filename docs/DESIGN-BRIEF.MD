# Rickhouse — Design Brief

Rickhouse is a field guide to a person's spirits collection. It helps a collector find any bottle, record what they poured, and see patterns in what they own and taste. The label holds product facts. The bottle holds the particulars of an individual purchase and its life on the shelf. The tasting belongs to the label, with an optional link to the bottle.

Use [DESIGN.md](../DESIGN.md) for the full design system and [Design Tokens](DESIGN-TOKENS.md) for values and component conventions. This brief describes the experience as of 2026-12-07. The [October design decision](superpowers/specs/2026-10-05-design-language-design.md) records the move away from the [Swiss field-guide direction](../archive/DESIGN-2026-09-swiss-field-guide.md).

## Visual identity

- Put the bottle and its real photograph first. Use ivory paper, navy ink, visible rules, and compact data. Reserve category color for spirit identity, with a text label alongside it. Use separate semantic colors for focus, feedback, and the Journal rating scale.
- Use Inter for controls, tables, compact uppercase page labels, and tabular figures. Reserve Source Serif 4 for headlines, short editorial lines, and the RICKHOUSE wordmark. The barrel-head mark has five planks with a bourbon-orange center. The web header and light palette shipped in [PR #486](https://github.com/zacharywelker/rickhouse/pull/486) and [PR #488](https://github.com/zacharywelker/rickhouse/pull/488), which address the visual choices in [issue #483](https://github.com/zacharywelker/rickhouse/issues/483).
- Let the owner's bottles and data supply the personality. Rick the dog is retired. Marks such as tape or handwriting are reserved for facts someone would write on a bottle, such as an open date, store pick, gift, or location. Keep the content readable without the mark.
- The approved dark palette uses deep navy, full ivory text, elevated ivory-tinted surfaces, stronger control edges, and higher-contrast variants. Web currently ships its earlier charcoal palette and a System / Light / Dark setting. iOS currently ships light mode. The approved iOS treatment follows system appearance. [Dark-mode design](superpowers/specs/2026-12-07-dark-mode-design.md)

## Navigation and collection

- Web opens on **Collection** and keeps **Collection**, **Journal**, **Flights**, and **Numbers** in its top bar. The four links fit at 864 px. Below 720 px, the Menu and search take over. Groups live in the Collection rail. Labels, Housekeeping and Configuration live under Library in the account menu.
- The web search groups results from the collector's own data. Use Command–K to open it. The slash shortcut prefers the Collection filter when present. The Journal also has a dedicated picker for the pour being logged and separate history search.
- iOS uses the native Collection, Labels, Add, Numbers and Account tabs. Add opens the action sheet and preserves the current tab. Platform naming and navigation alignment remain open. [Web navigation spec](superpowers/specs/2026-11-23-web-navigation-redesign-design.md) · [Closed issue #392](https://github.com/zacharywelker/rickhouse/issues/392) · [Open issue #477](https://github.com/zacharywelker/rickhouse/issues/477)

## Adding and maintaining records

- The web search-first Add bottle option puts **The label** before **The bottle in your hand**. Keep shared product fields and purchase-specific details in their respective sections. The compact data-sheet form uses labelled rows, inline value chips, dashed add controls for optional facts, and small tables for repeating facts. The search-first flow and the new form look have separate controls in the current build. [Add bottle design](superpowers/specs/2026-11-23-add-bottle-redesign-design.md) · [Data-sheet form design](superpowers/specs/2026-11-25-data-sheet-forms-design.md)
- The label gallery has a hero photo. Bottle photos, photos for its vintage, and label photos appear in that order by default. A bottle can hide inherited photos and save its own ordering. A cutout can use a category-colored plate. Photos with their original backgrounds use a plain frame. [Photo model](superpowers/specs/2026-11-23-add-bottle-redesign-design.md#11-photos) · [Cutout detection](superpowers/specs/2026-10-08-cutout-flag-design.md)
- The web Bulk editor is a dedicated keyboard-first sheet for finding, adding and editing labels and bottles. It saves as you go, shows blocked changes, and asks before deleting. Brand and Label stay frozen, and column pinning and drag order are saved for each view. Named views, row grouping, import, undo, and carrying Collection filters into the editor are deferred. [Closed issue #308](https://github.com/zacharywelker/rickhouse/issues/308) · [Closed issue #359](https://github.com/zacharywelker/rickhouse/issues/359) · [Open issue #479](https://github.com/zacharywelker/rickhouse/issues/479)
- Housekeeping handles duplicates and missing details. Configuration has shipped entity pages and edit mode for the finish, distillery and mashbill popups. The wider Configuration redesign still tracks new popup types and the places and maps work. The Labels redesign calls for a count of owned bottles per label, with bottle-level details in Collection. The proposed Incomplete filter and Housekeeping rules would also look for a spirit’s defining fact, such as class for tequila, designation for brandy, or style for gin. [Closed issue #343](https://github.com/zacharywelker/rickhouse/issues/343) · [Open issue #393](https://github.com/zacharywelker/rickhouse/issues/393) · [Open issue #394](https://github.com/zacharywelker/rickhouse/issues/394) · [Open issue #485](https://github.com/zacharywelker/rickhouse/issues/485)

## Tasting and discovery

The web **Journal** pairs a writing area with searchable tasting history. A collector can record a pour from an owned bottle or a label, pick flavor tags, keep free-text notes, rate it, edit or delete it, and compare tastings. Show the rating as a number alongside its color. The detail pane shows related pours and trends. [Journal design](superpowers/specs/2026-12-04-journal-page-design.md) · [Merged PR #489](https://github.com/zacharywelker/rickhouse/pull/489)

**Numbers** uses the collector's records to show findings and links back to the bottles behind them. **Flights** is the web name for tournaments. The native **What to drink tonight** flow uses the collection to suggest a pour and offers Roulette. [Tonight design](superpowers/specs/2026-10-08-tonight-design.md)

## 9. Containers and hierarchy

Use layout, type and rules to group ordinary content. A ruled section, a stat strip, or a single table often supplies enough structure. Reserve card surfaces for a distinct item or layer, such as a bottle image, a popup, or a data sheet.

## Accessibility

Use WCAG 2.2 AA as the baseline. Give controls clear names and keyboard focus, show errors near the field or action that failed, and pair color with text, an icon, or both. Respect text scaling and reduced motion. The approved contrast treatment distinguishes a hairline that organizes content from the edge needed to identify a control.
