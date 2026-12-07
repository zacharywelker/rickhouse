# Journal page (web): design

Status: **APPROVED by the owner on 2026-12-05** (after the interactive mockup `journal-interactive-v18.html`). Where the
round records in §9 (Rounds 8 to 18) differ from §3 to §8, **§9's later rounds win**; §3.2, §4 and §7 below have been
brought in line with them. Decided in conversation on 2026-12-04. Replaces the "Coming soon" page at `/journal`
(`src/app/(app)/journal/page.tsx`). The navigation spec (`2026-11-23-web-navigation-redesign-design.md`) placed
Journal in the bar and left its content to this document. Built on branch claude/journal-page (tasks 0 to 13 of docs/superpowers/plans/2026-12-05-journal-page.md); not yet merged. Known gap: the source "Other" listed in §3.4 and the mock is not in the data model (the database allows only owned, bar, bottle share, sample, store pour), so the Journal offers those five.

## 1. Intent

The owner wants one page on the web where they write up the pour they are having now and look back over recent pours
to compare how they tasted. The tasting data is already complete (`tasting_notes`, see
`2026-10-06-tasting-log-design.md`) and the phone writes to it; the web has no screen that logs a tasting against a
label without a bottle, no history, no way to edit or delete a saved tasting, and no flavor picker.

## 2. Goals, non-goals, anti-goals

**Goals**
- Top of the page: an always-open area to write up tonight's pour.
- Below it: a paged, searchable history of past tastings, built for comparing how pours tasted.
- Edit and delete a past tasting from the history.
- Flavor descriptors from the family's flavor wheel, on the web (the wheel's owners' permission is cleared, per the
  owner, 2026-12-04).

**Non-goals**
- The bottle page's existing note dialog (`src/components/expressions/tasting-notes.tsx`) is left as it is.
- Tastings in the nav-bar search (⌘K) and a "Log tasting" action on label results. Later.
- Charts, averages, trends, "flavors you note". The page is a log, not an analysis (Numbers is the place for that).
- Changes to the phone app or to the tasting data model.
- Vodka, liqueur and other families have no wheel; they stay free-text only, as on the phone.

**Anti-goals** (would make it a failure even if it works)
- A history that reads like the phone's feed: score big, notes hidden. Here the notes and flavors are what you compare.
- A list of suggested bottles in the writing area (rejected by the owner, §3.1).
- Two different tasting forms (one for new, one for edit) that drift apart.
- Losing your place: paging and search state must survive Back and refresh.

## 3. The page

Look: the target design in `DESIGN.md` (ivory and ink, Inter, Source Serif 4 for the headline, 8px radius, capsule chips,
category-colored bottle frames). The approved design is the interactive mockup
`assets/journal-interactive-final.html` (open it in a browser; made-up data and drawn bottle shapes stand in for photos).
Where this document and the mockup differ on look or interaction, the mockup wins; on data rules this document wins.
The web app does not ship the target tokens yet, so building this page to this look is
tied to the web redesign (§9).

```
JOURNAL
Two pours this week. Bourbon leads, 7.8 on average.        (serif line from the user's data)
┌─────────────────────────────────────────────────┐
│ TONIGHT'S POUR                                  │
│ ( Search your bottles and labels            )   │
│ [photo] Weller 12  Bourbon 60% left  Opened Nov 2   Change │
│ Date [today]  Rating [ − 7.5 + ]                │
│ Nose [      ] Palate [      ] Finish [      ]  │
│ Overall [                                     ] │
│ Flavors: (caramel) (cinnamon)  Add or change flavors │
│                                      [ Save pour ] │
└─────────────────────────────────────────────────┘
( Search tastings… )                  Show [30 ▾] per page
 [photo] Bottle (link)  Notes + flavors     Date   Rating ▬▬  ⋯
December 2026 …
```

### 3.0 Density: the add-bottle "data sheet" (owner, 2026-12-04: the earlier mockups were too airy)
The page follows the data-sheet idiom of the add-bottle redesign (`2026-11-25-data-sheet-forms-design.md`,
`2026-11-23-add-bottle-redesign/screenshots/00-data-sheet-layout.png`): a serif section heading with a 2px ink rule and the
Save button pinned at its right; one row per concern with a small-caps label on the left and hairline rules between
rows; short facts as chips with the input inline ("Date 12/04/2026", "Rating − 7.5 +"); optional things as dashed "+"
chips ("+ Flavors", "+ Tasted at"); one framed bottle photo at the right of the rows (shown only once a bottle is chosen);
the writing area is its own **panel** (see §3.1), not a bare top part of the page. Built from the new look's tokens (the owner chose that look over today's tokens,
which the add-bottle forms use). The page uses the app's shared content width (owner, 2026-12-07); about 900px was the half-screen design target. Mockup: `assets/journal-interactive-final.html`.

### 3.1 Writing area ("Tonight's pour")
- **Time-of-day title** (owner, 2026-12-07): the heading is by the viewer's local time: 05:00-10:59 "This morning's pour", 11:00-16:59 "Today's pour", 17:00-20:59 "This evening's pour", 21:00-04:59 "Tonight's pour" (`pourTitle`, `src/lib/journal/pour-title.ts`). The server and first render show "Today's pour"; the real title follows after mount. The region's name is the heading.
- **A panel of its own** (owner, 2026-12-04: it must not read as just the top of the page, and the history's search box must not seem to belong to it): a darker paper tint (`rgba(14,33,61,.055)` over the page, not white: the owner disliked a white card), a hairline edge and an 8px radius, with its heading and pinned Save inside. Below it the history has **its own section heading, "History"** (serif, 2px rule, with the tasting count), and the search and page-size controls sit under that heading. Roughly 40px between the two. Alternative shown and not chosen yet: a 2px ink frame with no tint. The inline edit keeps its own 2px frame, so only one thing looks "being edited" at a time.
- Always open. Leads with **one search field** for the bottle or label (a combobox, `src/components/ui/command.tsx`,
  per `DESIGN.md` §12.3 web). There is **no list of suggested or open bottles**: the owner rejected it (2026-12-04)
  because "What to drink tonight" and Roulette already pick bottles, it takes space, and the rule for suggesting is
  unclear. Results are plain matches, in two groups: **Your bottles**, then **Labels you don't own**, with a final
  "Not here? Add '…' as a new label" row (the same rule as the nav search).
- Once a bottle or label is chosen, a compact row shows its framed thumbnail, name, category, fill chip and the
  open-date tape mark, with a **Change** link. The date, rating, notes and flavors follow it.
- Picking one of your own bottles sets the source to *owned* and sends `bottleId`. Picking a label with no bottle (a
  bar, a sample) shows **Source** (bar, bottle share, sample, store pour) and **Tasted at** (free text, optional),
  as on the phone.
- Rows, top to bottom (owner, 2026-12-04: flavors come before the notes): **Bottle, When, Flavors, then the notes**. The controls are in §3.4. Rating is optional and starts empty, so nothing is rated by accident.
- Flavors: see §3.4 and the wheel in §5. Only for families that have a wheel.
- Save writes the tasting (§6), clears the form, and the new tasting appears at the top of the history.
- If the user starts typing then navigates away, no draft is kept. *(My call: YAGNI; add if lost drafts become a
  complaint.)*

### 3.4 Controls (owner choices, 2026-12-04)
- **Date:** the add-bottle date chip and calendar, reused as they are (`src/components/sheet/date-chip.tsx`, `calendar.tsx`):
  type `MM-DD-YYYY` or open the 224px month grid (ruled cells, picked day inverted, today underlined, days after today
  disabled, "Today" and "Clear" links). Posts ISO `YYYY-MM-DD`.
- **Rating:** a **meter** (20 half-step segments, a visible drag handle) that you can **click, drag or slide**, and
  that also takes the arrow keys, Home and End (Delete clears). The **number beside it ("7.5 / 10") is clickable and
  becomes a text box**: Enter or leaving the box keeps it, Escape cancels; a typed value is rounded to the nearest .5 and
  held to 0 to 10, an empty box clears the rating. There is no separate input box and no + and − buttons. The meter
  is a `role="slider"` with `aria-valuenow` and a text value ("7.5 out of 10").
- **Notes** (owner, 2026-12-04: four empty lines took too much room): Nose, Palate, Finish and Overall are **dashed "+" chips in one "Notes" row** (the sheet's rule for unset optional things). Clicking a chip opens that field as a one-line row (label at the left, a line that grows as you type) and focuses it; a field with text stays open; an emptied field that loses focus returns to its chip. Open fields keep the order Nose, Palate, Finish, Overall. A new tasting therefore starts with one row, not four; an edited tasting opens the fields that have text.
- **Flavors:** the **dashed "+ Flavors" chip** (the sheet's own add chip). Clicking it turns into a find-as-you-type
  chip with the sheet's menu under it (square, ink border, flat shadow): matches across the whole wheel with the
  category shown small at the right; Enter or a click adds the first or chosen match and the chip stays open for the
  next; a last line "Open the flavor wheel ›" opens the wheel dialog (§5). Chosen flavors are capsules before the
  chip; clicking one removes it. Rejected: a wheel-shaped button and an always-visible search box (owner).
  **The wheel leads** (owner, 2026-12-04: encourage the wheel over typing): next to the dashed chip sits a small square
  **wheel icon button** (the 16-slice ring in the iOS hues, 25px, like the calendar icon on the date chip) that opens the wheel
  directly; the find chip carries the same icon at its right end; and the menu **opens with a "Browse the flavor wheel"
  row** (ring, "16 categories. Tap a slice to see its flavors.") above any typed matches, with "…or type a flavor above"
  when nothing is typed.
- **Rating colors (0 red to 10 green):** a second use of color beside category (`DESIGN.md` §1 and §3.3 say color has one
  job; this needs an exception written there). Used **only on the rating's own meter segments and the small bar in the
  history, never on text**, and the number is always printed. Recommended scale **D "Ember to leaf"**: stops
  `0 #6E1218, 2 #B5302A, 4 #E0662A, 6 #EDB233, 8 #B4D44A, 10 #7FE38D`, interpolated; lightness rises steadily, so 0 and
  10 stay clearly different under red-green color blindness (measured distance 47, where the traffic-light scale
  scores 7) and every step is distinct to normal vision. The owner liked "traffic light" for people with normal vision
  and "lightness-ordered" for color-blind users, then preferred lightness-ordered in the history; D is the proposal that
  serves both, so **no separate setting**. **Decided by the owner, 2026-12-04: D.**

### 3.2 History

**Final shape (owner, 2026-12-05): List + detail only. The Rows view is removed.** A list on the left with a framed thumbnail
per tasting, and a sticky detail pane on the right (see §9 rounds 12 to 18 for the pane, trend, compare and button rules).
The row details below are the starting point; where §9 differs, §9 wins.
- One row per tasting, newest first (`tastedOn` then `id`), grouped under month headings, as a dense table (the desktop
  default in `DESIGN.md` §6). Each row starts with a **framed bottle thumbnail** (owner liked this).
- A row shows: **bottle/label** (name, with its category printed beside the color swatch, and the bottle's provenance
  line, §3.3), **notes**, **flavors**, **date** and **rating** (with a small bar in the category color so pours compare
  at a glance). The source and place are shown only when not "owned" (small text).
- **Notes in the row** (compact: thumbnail 34px wide, one or two text lines, flavor capsules under the notes): `overall` clamped to two lines; when there is no overall, the nose, palate and finish joined
  as "Nose: … · Palate: … · Finish: …". A **Details** link (only when nose, palate or finish exist) opens a compact read-only block under the row in the same
  data-sheet idiom: small-caps labels (Nose, Palate, Finish, Overall, Flavors) at the left, the text at the right, only
  fields that have a value (`DESIGN.md` §12.1: a fact with no value is not drawn when reading), then an **Edit tasting**
  link. *(My call: the owner expects editing to be rare, so reading the four fields must not need the editor.)*
- **Flavors in the row** (owner, 2026-12-04): the tasting's flavor words from the wheel as small read-only capsules
  under the notes (first six, then "+N"). The history search already matches them.
- **Going to the bottle or label page** (owner, 2026-12-04: editing is the rarer need): the bottle's name is a link to
  the **bottle page** when the tasting has a bottle, otherwise to the **label page**. A **⋯ menu** at the row's right end
  holds **Open bottle page** (disabled, with the reason "No bottle: this was a pour of a label you don't own", when there is
  no bottle), **Open label page** and **Edit tasting**. Clicking elsewhere on the row does nothing.
- **Paging:** numbered pages with a per-page selector, reusing the Collection's pager
  (`src/components/bottles/grid-pagination.tsx`, `src/components/housekeeping/per-page-select.tsx`). Page and size
  live in the URL. Changing the search resets to page 1. Default size 30; the selector offers the sizes the existing
  per-page select offers (the API caps at 100, `pageParams` in `src/lib/api/v1.ts`).
- **Search** (owner asked for it): a field above the history filtering in place, case-insensitive, matching brand,
  label name, the notes texts, flavor words and "tasted at". Empty result shows a short "No tastings match" line. The
  term lives in the URL. *(My call on the matched fields.)* This reverses the line in the tasting-log design that left
  searching inside tasting text out; that was a scope cut, not an objection.
- Empty history (no tastings yet): one line pointing at the writing area.

### 3.3 Single barrels, private selections and vintages
- These are facts of the **bottle**, not the tasting: `is_single_barrel` and `is_single_barrel_pick` (independent flags),
  `barrel_number`, `pick_name`, `picked_by`, `batch`, `release_year`, and the bottle's vintage (`release_id`)
  (`src/db/schema.ts`; `2026-11-16-bulk-editor-one-value-design.md`). A tasting inherits them through its bottle.
- Display reuses `provenanceTags()` in `src/lib/provenance.ts`, the same phrases the label page and API use, in its order:
  Private selection, “pick name”, Picked by X, Single barrel, Barrel N, then the vintage name or "Batch N", then the year.
  Shown as one muted line of plain text joined with " · ": in the history row under the category, in the search results
  under the bottle (so two bottles of one label can be told apart), and under the name in the writing area's chosen-bottle
  row. A standard bottle shows nothing.
- `queryTastings` does not select these yet; it needs the bottle's fields and the vintage name joined in (the bottle and
  release joins are already there for the thumbnail).
- **Gap:** a pour with no bottle (a store pour of a private pick you don't own) carries no provenance, because the tasting
  has no columns for it. For now the user can say it in "Tasted at" or the notes. Deleting a bottle clears the link, so its
  tastings also lose these tags. Whether to copy provenance onto the tasting is **not decided**.

## 4. Editing and deleting

(Owner, 2026-12-05, final.) **Edit tasting** in the detail pane loads the tasting into **Tonight's pour**, the writing
area that is always on the page, and scrolls to it. There is no pop-up and no in-pane form. The writing area is one
component for both new and edited tastings, so they cannot drift.

- While editing: heading "Editing {label}" with the date; **Delete tasting**, **Cancel** and **Save changes** together at
  the right of the heading. Delete always asks first (`DESIGN.md` §12.4).
- The fill dial and the "Opened" tape stay visible and behave as on a new pour (owner). The label chip is locked
  (the PATCH route decides what is editable, §6); the bottle menu still works.
- If the writing area holds an unsaved draft, Edit asks once: keep the draft (the edit is dropped) or discard it and edit.
- Save updates the tasting in place and returns the writing area to an empty "Tonight's pour". Cancel does the same
  without saving.

## 5. The flavor wheel on the web

- The wheel library is `src/lib/tasting-wheels/` (bourbon, whisky, rum, agave, brandy, gin) with the family mapping
  in `src/lib/tasting-wheel-for.ts`; the server already exposes `GET /api/v1/tasting-wheels`. No web picker exists
  yet, so this page builds it.
- It opens as a popup (dialog) from "Choose flavors" or "Add or change flavors", in both the writing area and an inline edit.
- **The dialog keeps one size and never scrolls** (owner, 2026-12-04: it changed too much between categories, and the
  scrolling and blank space were disliked). Compact chips (26px, 13px text, same capsule look as the iOS chip) in one row
  per group, the group name in small caps at the left, so the biggest category (Fruity, nine groups) fits with no scroll in
  a 980px by about 520px dialog; the **Picked** list sits under the ring, not in the chip column. A test must walk every
  category of every wheel and fail if any needs scrolling. **Known cost:** a category with one or two flavors (Lactic,
  Dairy: cream, popcorn butter) leaves most of the chip column empty, because a fixed size sized for Fruity cannot also be
  full for Lactic. *(Alternative if that is disliked: let the dialog's height follow the category while the ring stays
  anchored; rejected for now because the owner found the size change jarring.)*
- **The web wheel's slices touch** (owner, 2026-12-07, overriding the line below for the web only): no angular gap and no 97% scaling, one shared 1px ink hairline between neighbours, the chosen slice keeps its 3px outline on top. iOS keeps its hair of gap.
- **The wheel must match the iOS app exactly** (owner, 2026-12-04). The reference is `FlavorWheelScreen` and
  `FlavorChip` in `ios/Rickhouse/FlavorPicker.swift`; the builder ports it, it does not redesign it:
  a ring of the wheel's categories (16 for bourbon) starting at the top and running clockwise, inner radius 42% of the
  outer, a 0.6° gap each side of a slice; slice colors cycle through eight fixed hues (`#F7EA48 #FC9350 #F4633A
  #9678D3 #48D597 #56B7E6 #EF426F #A6DD45`) that only tell neighbors apart; each slice has a 1px ink outline and sits at
  97% scale, and the chosen slice has a 3px outline at full size on top; the category name runs along the slice's
  middle in Inter 10 semibold, turned so it never reads upside down, up to two lines; the hole shows the chosen
  category's name (serif 18) and "none picked" or "N picked" (Inter 11 medium, muted). Tapping a slice chooses a
  category, never a flavor. Under the ring: "Tap a slice, then pick flavors."; the chosen category's groups follow, each
  with its name (Inter 13 semibold, muted) over capsule chips (Inter 15, 1px ink outline, filled ink with paper text and
  semibold when chosen); then a rule and "Picked" with the chosen names comma-joined (Inter 14 medium).
- Web adaptations only: the ring sits beside the chips instead of above them (the dialog is wide), the chips are the compact size above (iOS uses 44pt touch chips), and keyboard users get
  the category list as a menu, as iOS gives VoiceOver a picker. Chosen flavors in the form use the same chip.
- The iOS footer reads "From the \(credit)", and the credit string already begins "The Council…", so it prints "From the
  The Council…". The web copy drops the doubled word; iOS has the typo (noted, not part of this work).
- Pure web UI: it needs only the existing tag lists (`GET /api/v1/tasting-wheels`).
- **Housekeeping:** `CREDITS.md` still records the wheels' permission as not obtained; update it when this ships.

## 6. Server

Already there (verified in code, `src/app/api/v1/tastings/route.ts` and `src/lib/tastings.ts`):
- `GET /api/v1/tastings` pages with `page` and `size`, newest first, with label, bottle, source, place, tags and the
  four texts per row. `POST` creates (`createTasting`), `PATCH` and `DELETE` on `/api/v1/tastings/[id]`
  (`updateTasting`, `deleteTasting`).

New:
- A **search term** on the history query: `queryTastings` gains an optional `q`, applied to both the count and the
  page. A plain case-insensitive match over brand name, label name, the four texts, `tasted_at` and the tag words
  (the stored key's last segment). No full-text index at this scale (one person's pours); revisit if the log
  reaches tens of thousands of rows. Escape `%` and `_` in the term.
- A **bottle and label search** for the writing area's combobox (your bottles, then labels you don't own). The nav
  search (`src/lib/nav-search/`) already reaches both; reuse it if its results carry what the row needs (bottle id,
  label id, category, fill, open date), otherwise extend it. The owner rejected an open-bottles list (§3.1).
- Whether the web page calls these routes or goes through server actions (the web's existing pattern is
  `saveTastingNoteAction` in `src/app/(app)/bottles/actions.ts`) is the builder's call; the rule is **one write path**
  so validation (tags against the family's wheel, bottle belongs to the label) is not duplicated.

## 7. Approaches considered

For the edit surface: **A. inline edit in the row** (first chosen, then superseded), **B. a pop-up** (rejected: a popup
opening a popup for the wheel), **C. edit loaded into the top form** (**final choice, 2026-12-05**: the form already
exists and is always on the page; the worry that you lose your place is handled by keeping the history where it is and
only scrolling the page to the form). For the history's length: **"show more"** (rejected by the owner) versus
**numbered pages with a selectable page size** (chosen). For the history layout: Rows, Expandable, Entries and
List + detail were built; **List + detail** is final. For search: filtering in place on this page now; adding a
Tastings group to ⌘K later.

## 8. Left to the builder

- Layout details, spacing, the wheel's visual form, the exact quick-pick presentation for open bottles, within
  `DESIGN.md` and the shipped tokens.
- Server action versus route calls (§6), file layout, test plan (the CI does not run DB-backed suites; show counts
  against a scratch DB in the PR, per project practice).
- Date and rating input details beyond the rules cited above.

## 9. Open

- **Round 16 (owner, 2026-12-05 night). These decisions are final and supersede earlier wording.**
  - **Elsewhere is `[Elsewhere ▾][Bar ▾][Where?]`:** three joined parts, no "From", no "Source", no "At". The first is the bottle chip showing "Elsewhere" (its menu item is "Elsewhere", with "Bar, sample, bottle share or store pour" beneath); the second is the source menu (Bar, Bottle share, Sample, Store pour, Other), showing only its value; the third is a short text box whose placeholder is "Where?".
  - **Select-to-compare is one round tick badge**, used the same way in both places: on the corner of the photo in the history list, and at the left of each "Other pours" row (which has no photo). It shows on hover or keyboard focus, stays visible on every row once something is chosen, fills ink with a tick when chosen, and a chosen photo gets an outline. Rows are indented so the badge and the dark selection bar never touch (11px clear in the mockup; the bar is 4px). The square-tick and hover-only versions are dropped.
  - **Tonight's rating meter is the flat bar** (B): the same ink outline and paper track as the display bar, filling solid in the rating's color. **There is no visible rating message**: typing a number above 10 or below 0 clamps it and plays the shake and overshoot, with no "10 is the top" text. The messages ("10 is the top", "0 is the bottom", "Enter 0 to 10", "Rounded to 4.5") are still written to a visually hidden status region so screen readers hear them.
  - **Nothing special in the list for one-off labels:** no "First pour" tag and no "Next pour" placeholder rows (both dropped). The **"Your first pour" explanation in the detail panel stays** (the dot on a dashed line with faint dots ahead, the serif line about the trend, and "Compare with another bourbon" when other pours of that spirit exist). The headline line for a journal of one to three pours stays.
  - **The detail panel's three buttons are always the same and always in the same place:** stacked under the photo, in this order: "Open bottle page" (or "Open label page" for a pour from elsewhere), "Pour another", "Edit tasting". They no longer move with the size of the journal or the number of pours of a label, and the stack fills the space under the photo. The first-pour card holds only "Compare with another …".
  - **Rows view: removed** (owner, 2026-12-05).
  - **Design status:** every earlier open question is answered or decided. What remains is to review this document, then write the implementation plan.

- **Round 15 (owner, 2026-12-05 evening).**
  - **Decided:** the menu chip for the bottle and one-click Mark sealed (both confirmed). **Rating display is A, the number with a flat bar**, everywhere (list, pane, other pours, Compare). Dropped: row line (the number loses its context), spine, glass, and H (the mixed list, for consistency); ring, pips, tile, scale, barrel head and segmented meter are not used. **The Rows view stays in the mockup** (owner may yet decide against list-and-detail), now showing the same rating bar and a "Pour another" button. **"Pour another" is in** (pane, Rows, first-pour card).
  - **Elsewhere keeps its details in the Bottle row.** When "A pour from elsewhere" is chosen (or the label is not in the collection), **Source and At join the "From elsewhere" chip as one connected run** (shared borders): `[From elsewhere ▾][Source Bar ▾][At ______]`. **Source gains "Other"** (Bar, Bottle share, Sample, Store pour, Other; the Source chip uses the same menu as the bottle chip). The When row no longer carries them in the Tonight's pour sheet. (The inline editor for an old tasting has no bottle row, so it keeps Source and At in its When row, with "Other" added.)
  - **Tonight's rating meter should match the bar.** Three looks built: A the 20-segment meter (before); **B a flat bar** with the same ink outline and paper track as the display bar, filling solid in the rating's color as you drag, with the same handle; C a flat bar with the gradient. Recommendation: B. Drag stays instant; the arrow keys, typing, the 10-shine and the over-range shake still animate.
  - **Select-to-compare controls redesigned** (owner: the native checkboxes look ugly). Three looks built: A a **custom tick square** (rounded square, ink-filled with a tick when chosen) always visible; B the same tick that **appears on hover or focus**, and stays visible on every row once something is chosen; C a **round tick badge on the photo corner** (gallery style; the chosen photo gets an outline). "Other pours" rows have no photo, so in C they use the tick square. The floating tray ("N selected, Compare, Clear") is unchanged.
  - **The detail pane is the same box as Tonight's pour:** paper fill, 1px ink border, 8px radius, flat 3px offset shadow, and a serif heading with a 2px rule (the label name, its category and pour count, and "Label page ›").
  - **One-off labels and a nearly empty journal** (owner: the Journal starts like this and must stay engaging). Built and switchable ("Journal size": Established 50, Getting started 3, Brand new 1): a label with **one pour** gets a **"First pour" tag** on its row; its pane replaces the trend with **"Your first pour"**: the dot on a dashed line with faint empty dots ahead (the next one gently pulses), a line in the serif voice ("Weller 12 is just getting started. Pour it again and your ratings will start drawing a line here."), a **Pour another** button, and, when you have other pours of that spirit, **"Compare with another bourbon"** (filters the list to that spirit and ticks this pour). The headline line becomes "One pour so far. Pour the same bottle again to start a trend." (also for 2 and 3). While the journal has four pours or fewer, dashed **"Next pour" placeholder rows** sit under the list, and clicking one scrolls to Tonight's pour and focuses the search. All of it disappears as the journal grows.

- **Round 14 (owner, 2026-12-05). Supersedes parts of round 13.**
  - **Decided: the menu chip chooses the bottle** (B). The **label chip itself (spirit, name, ▾) is the control for changing the label**; there is no "Change label" button. Clicking it returns to the label search and keeps what has been typed.
  - **No explainer text on the fill dial.** "How much is left? Drag the dial" and "Sealed. Drag the dial to open it" are gone (the dial is learned by use; its tooltip and screen-reader text still carry the words). The change caption ("½ full → ¼ full" with Reset) still appears after a change, because it is feedback and the way to undo before Save.
  - **Marking a bottle sealed is one click** (no confirmation; supersedes round 13). It sets the level to Full, clears the opened date and shows the hatched dial; until Save, the caption's Reset undoes it, and afterwards moving the dial reopens the bottle at any level.
  - **Approved:** the detail pane order (label name, tasting, ratings by version, other pours) and Compare as it is.
  - **Rating display: A (number and flat bar) is the baseline** (owner: easy to read, adapts to every size). B (ring) works in the list but looks out of place elsewhere; C (pips) is out; D (tile) is clear in the list but not interesting; E (scale with your average) is out, because the trend line already shows the average. **New designs built for comparison, none chosen:** C the **barrel head** from the logo (five planks fill from the bottom, two points each; half-steps show as a quarter plank, so the printed number carries the precision); D the **segmented meter** (the same 20-segment meter used to enter a rating, so entering and reading look alike); E a **row line** (the number alone, with a thin line along the bottom of each row whose length is the rating, a scan-friendly rhythm); F a **spine** (a vertical gauge along the row edge, and beside the number in the pane); G a **whiskey glass** that fills to the rating (risk: a filling glass can be read as the bottle's fill level); H **a ring in the list and the bar everywhere else** (the owner liked B only in the list).

- **Round 13 (owner, 2026-12-05).**
  - **Choosing the bottle in the sheet stays, but "a row of chips" (round 12) is too basic and uses too much room. Four designs built, none chosen:** A the row of chips (362px panel); **B a menu chip** in the Bottle row ("Binny's pick · Barrel 12 ▾", the sheet's own chip-menu idiom; with several bottles the menu opens by itself and an unchosen state is a dashed "Which bottle? ▾"; the dial and tape sit in the same row; 272px, about 90px shorter than A); C a segmented control in the Bottle row (309px); **D a strip of small bottle photos under the big photo** (each outlined when chosen, plus a dashed "bar" tile; 275px; in the real app each thumbnail is that bottle's own photo, which tells private picks apart far better than the mockup's identical silhouettes). Recommendation: B, or D if bottle photos are reliably present. Every design keeps: a label with one bottle preselects it, several bottles preselect none and Save stays disabled, "A pour from elsewhere" is always offered, and a wrong choice is one click to fix.
  - **The tape reads just "Opened" when the date is unknown** (owner). **Marking a bottle sealed:** the tape's calendar now also has "Mark sealed". If the level is below Full it first says "Sealing sets the level back to Full" with "Mark sealed" and "Keep open"; sealing sets the level to Full, clears the opened date, shows the hatched dial, and is written on Save ("Marked sealed"). This is the way to fix a bottle marked opened by mistake.
  - **Detail pane order** (owner): the **label name** first (serif, with the category, the number of pours and a "Label page ›" link); then the selected tasting (variant, date, rating, notes, flavors, "Open bottle page", "Pour another", "Edit tasting"); then **"Ratings by version"** (average, best, the trend line, the variant chips); then "Other pours".
  - **Compare: the "Highest" badge is gone** (owner: users can read the numbers). The rating shows in whichever rating display is chosen.
  - **Rating displays: five designs built, none chosen**, used in the list, the pane, "Other pours" and Compare: A number and flat bar (as before); B a ring that fills to the rating; C ten pips, half-filled for .5; D a colored tile with the number (the quietest, the same idea as the history's score); E a 0 to 10 scale with a marker and a dashed tick at **your average for this label**, so one pour reads against your usual (the most informative; it also helps the Compare columns).
  - **Boundaries, confirmed by the owner:** the Journal pane is another place to see label information (it should share components with the label page, not duplicate or replace it); **Compare is a read-only side-by-side of notes already written; Flights is the blind head-to-head ranking** that tests bias and builds palate, and Compare must never become ranking; **no further label or bottle editing from the Journal** beyond the fill dial and the opened date.
  - **Still open:** whether to keep the "Pour another" button shown in the mockup; the owner did not answer these.

- **Round 12 (owner, 2026-12-05). This replaces the "search then pick the bottle in the menu" flow of round 11.**
  - **Label first, then choose the bottle in the sheet.** The search menu lists labels only. Choosing a label opens the sheet at once: **Bottle** (the label and "Change label"), **Which one** (a row of choices), **When**, **Flavors**, **Notes**. The choices are one chip per bottle you own, showing its dial, what sets it apart in short form (Standard, "Binny's pick · Barrel 12", 2024-01) and its level in words, plus **"A pour from elsewhere"**; the chosen one gets a heavy outline and a check, and choosing another is one click, so a wrong bottle of the right label is easy to fix (what you typed stays). With several bottles none is preselected and Save stays disabled ("Choose one to continue"); with exactly one bottle it is preselected (still changeable); a label you do not own has no Which-one row and shows Source and Tasted at.
  - **The Opened tape can be cleared but the bottle stays opened.** Its calendar has a "Date unknown" link; the tape then reads "Opened, date unknown" (hatched, italic) and is still clickable to add a date later. This is for bottles opened before Rickhouse or whose date was not remembered. It is written on Save like the fill level. A bottle with no known date shows the same tape. (The bottle page's "opened date cleared, is it still open?" question does not apply here, because "date unknown" says it is still open.)
  - **Trend: the original line, kept.** Dots are clickable (and keyboard reachable) and select that tasting; a dashed average, first and last dates; variants dim as before. The dots-by-bottle design (C) was dropped as too much data for this space. It scales to the pane (checked at 864px).
  - **Making a change of selection obvious** (owner: the move to the list row is easy to miss with 10 results). Choosing a different tasting, from the list, a dot, or "Other pours", now plays: a **dark bar that slides** from the old row to the new one in the list (the list also jumps to the right page and scrolls it into view, with a brief yellow flash); a **ring that travels along the trend line** from the old dot to the new one, with a ripple on arrival; and the detail pane **slides and fades in**, with the photo **popping in** when the bottle (label) changes. Screen readers hear "Showing Weller 12, Dec 3, Binny's pick". All motion is off under reduced motion, where the dark bar and tint remain as the static marker.
  - **Compare: no baseline.** Rating deltas are gone; the large rating, the bar and a "Highest" badge carry the comparison. Everything else in compare stays.
  - **Open question from the owner: do the list-and-detail features fit the Journal's purpose?** See the assessment in the conversation of 2026-12-05; the proposed boundary is "the Journal records pours and recalls and compares past tastings; it does not manage bottles or analyse a collection".

- **Round 11 (owner, 2026-12-05):**
  - **Search shows labels only, then asks which bottle** (owner). Step 1 lists one row per label (photo, name, category, "3 bottles in your collection" or "not in your collection"; labels you own first). Choosing a label you own opens step 2 in the same menu, with a "‹ All labels" link: one row per bottle (its dial in words, what sets it apart such as "Private selection · Picked by Binny's · Single barrel · Barrel 12" or a vintage, and when it was opened) plus **"A pour from elsewhere"** (bar, sample, bottle share, store pour), which shows Source and Tasted at. A label you do not own skips step 2 and goes straight to the elsewhere form. This replaces the earlier grouped-by-label list in section 3.1.
  - **The Opened tape is clickable** (owner). It is a button ("Opened Dec 1"), opens the same calendar as the Date chip, and changes the bottle's opened date. Like the fill level it is written on **Save**, and the save message says so ("Opened Nov 24"). A sealed bottle that is moved gets today's date. The date cannot be cleared here (the server asks what to do when an open bottle's date is cleared; that stays on the bottle page).
  - **Trend line: five designs built, none chosen yet.** A line of dots (as before); B one bar per pour with the average as a dashed line; C a dot plot with one line per bottle variant and a bar at each variant's average (best for comparing variants); D a full chart with axes, an average line, and a different marker shape per variant; E a row of numbered rating tiles, oldest first (color is never the only cue because the number is printed). In every design the marks are clickable and select that tasting, and the variant chips dim the other variants.
  - **Compare is expanded, not removed** (my recommendation; removing it is one switch): it now works **across labels**. Every list row and every "Other pour" has a checkbox (up to 4); a floating tray shows "N selected, Compare, Clear" and the selection survives paging, sorting and filtering. Compare opens **full width** in place of the list with one column per tasting: photo, label, variant, date and source; a rating with a bar and a **baseline** choice (every other column shows ▲ or ▼ from the baseline); an "Highest" badge; Nose, Palate, Finish, Overall in aligned rows; flavors marked filled (in every tasting), outlined (in some), or dashed (in only one); a line naming the flavors in all; a remove button on each column; and "Open bottle or label page" per column.
  - **Kept and approved:** sorting, the category and rating filters, and clicking any flavor chip to filter.

- **Round 10 (owner, 2026-12-05):**
  - **Decided: wheel button D** (the live ring); **fill indicator C** (the dial alone; the words are its tooltip and screen-reader text); **history view: List + detail** is the default and Rows stays as a toggle.
  - **The dial is interactive while writing a pour** (the fill-dial spec's "nudge", done in place). Drag or click the half-dial, or use the keys (arrow = one 5% tick, Shift = a quarter, Home = Empty, End = Full). Beside it: "How much is left? Drag the dial." until touched, then the change in words ("½ full → ¼ full") with a Reset link, and a dashed ring on the dial where it started. A sealed bottle shows the hatched dial ("Sealed. Drag the dial to open it."); moving it opens the bottle, as the server already does, and the tape reads "Opened today". At Empty a "Mark it finished" toggle appears (off by default). It only appears for a bottle you own, never for a pour from elsewhere, and **never when editing an old tasting** (the level is the bottle's state now, not a fact of that tasting). **The level is written when you press Save**, not as you drag, so abandoning the form leaves the bottle alone (recommended; the alternative is writing at once with Undo, as the bottle page does). Same server rules as `FillControl`: below full opens a sealed bottle; reaching 0 asks to mark it killed.
  - **Clicking an "Other pour" that is on another page now finds it in the list** (owner bug report): the list jumps to the page that holds it, highlights it and scrolls it into view; if the search or a filter hides it, they are cleared with a short message.
  - **Bottles, private selections and known releases** are now handled in two places. (1) *Choosing a bottle:* search results group by label, with one row per bottle showing what sets it apart (Standard, "Private selection · Picked by Binny's · Single barrel · Barrel 12", a vintage such as 2024-01), its fill dial in words, and when it was opened, plus "A pour from elsewhere" for bar, sample, share or store pours. (2) *Reading the history:* the pane groups a label's pours by variant (chips with a count and average: "Standard 5 · 7.0", "Binny's pick · Barrel 12 4 · 7.3", "Elsewhere 1 · 6.5"); picking a chip filters the other pours and dims the other points on the trend line. A pour with no bottle can only be "Elsewhere" (the data gap in §3.3 stands).
  - **Comparing tastings (owner: "something is missing", not yet pinned down).** My reading: History could only be read top to bottom by date, so comparing meant holding one tasting in your head while scrolling. Built, all in the mockup: a **trend** (small rating-over-time line with the label's average and best), **variants** (above), **side-by-side compare** (tick up to two other pours of the label; aligned Nose, Palate, Finish, Overall and flavors, shared flavors filled, a rating difference), **sort** (Newest, Highest rated, Lowest rated), **filters** (category, minimum rating), and **click any flavor chip to filter by it**. Open question: should compare also work across different labels (Weller against Booker's), not only within one?

- **Round 9 (owner, 2026-12-05 afternoon):**
  - **Panel: Raised chosen** (hairline edge, flat 3px offset shadow, paper fill). Tinted and framed are dropped.
  - **Wheel button: narrowed to D (a live ring that shows which categories are picked) or E (a filled "Pick from the wheel" button).** A, B and F are out (A and B "did not feel like the nature of the wheel", F costs height), C is out (a joined chip mixing dashed and solid outlines). Typing must keep the chosen look: in D and E the dashed chip turns into a find-as-you-type chip *without* a wheel icon inside it, and the menu has no wheel row because the ring or button stays next to it. Undecided between D and E.
  - **Rating motion toned down, and dragging fixed.** Dragging or clicking the meter is direct manipulation: no stagger, no pop, no rolling number, the handle follows the pointer at once. The animation plays for the arrow keys, typing and Home/End only, and is smaller: stagger 8ms per segment (was 14), pop 1.4x (was 1.7), number roll 0.22s (was 0.3), softer handle spring, shake 3px (was 5), overshoot 14px (was 26), shine and pulse lighter.
  - **History: Linked Row and List + detail both kept, as a toggle in the History heading ("Rows | List + detail"), default Rows.** Expandable and Entries are dropped. The list-and-detail pane is sticky, so it stays in view while a 30-row list scrolls, and it lists "Other pours of this label" so the space under it is useful for comparing; some empty space under a short pane remains and is accepted. Default page size 30 (options 10, 30, 50).
  - **The tilted "Opened" tape stays.**
  - **Fill indicator (the "% left" chip) must not show a percentage.** `2026-10-27-fill-dial-design.md` makes "a percentage, or 63%, shown anywhere as the headline" an anti-goal; the words are Full, ¾ full, ½ full, ¼ full, Almost gone, Empty, Sealed (`src/lib/bottles/fill-state.ts`). The earlier "85% left" chip and "open, 60% left" search lines were wrong and are now words. The gauge is the existing half-circle fuel dial (`src/components/bottles/fill-gauge.tsx`, small size: no ticks, hatched when sealed, red below 18%, sweep tinted with the category color). Options built: **A** small dial plus words in a chip, **B** the iOS thin ink capsule plus words, **C** dial only with the words as a tooltip and screen-reader text, **D** words only. Rejected up front: drawing the liquid level inside the bottle silhouette (that gauge was removed by the fill-dial design, and the real thing is a photo). Not chosen yet; recommendation A.

- **Round 8 feedback (owner, 2026-12-05), alternatives built in the mockup (`journal-interactive-v8`), not yet chosen:**
  1. *Panel shade:* the tinted panel was too dark against the page. Faint tint, 2px framed, and "raised" (hairline plus a flat 3px offset shadow, like the bottle frames) are switchable.
  2. *Wheel button:* the ring icon (A) is closer but not loved. Six options: A ring beside the chip, B labeled capsule "Flavor wheel", C joined chip "+ Flavors | Wheel", D larger ring that shows which categories are picked, E filled "Pick from the wheel" button with "or type a flavor", F a wheel slot under the bottle photo (costs about 100px of panel height).
  3. *Rating motion (decided in principle):* the meter animates with meaning: segments fill or empty in a quick staggered wave with the handle easing (a slight spring) to the new value and the number rolling over 0.3s; reaching 10 sweeps a shine across the meter and pulses the number; typing above 10 (or below 0) clamps, shakes the control, throws the handle at the end and says "10 is the top" or "0 is the bottom"; non-numbers shake and say "Enter 0 to 10"; a value like 4.3 says "Rounded to 4.5". All motion is under 0.5s, plays once, and is turned off under `prefers-reduced-motion`; messages are announced (`role="status"`). `DESIGN.md` says no animation for its own sake: each of these says something about the value.
  4. *History entries:* the name-only link, the ⋯ menu and "Details" are replaced. Four options, plus today's: 1 **Linked row** (photo 56px wide; the whole row, the photo and the name open the bottle page, a separate "Label page ›" link and a visible Edit button, all four notes shown on one line each); 2 **Expandable** (a chevron row that opens a sheet-style panel with all notes and "Open bottle page ›", "Open label page ›" and Edit tasting); 3 **Entries** (a date column, 76px photo, all notes in full, whole entry links to the bottle page); 4 **List and detail** (compact list at the left, a pane at the right with a 150px photo, all notes and three buttons). Clickable areas use the "stretched link" pattern (one real link, other controls above it) so keyboard and screen readers get a link, not a clickable row.

- **Look versus the shipped web.** The mockups use the target tokens in `DESIGN.md` (Inter, Source Serif 4, ivory and
  navy, 8px radius). The shipped web CSS (`src/app/globals.css`) still has the older values. Either this page waits for
  the web redesign's token migration, or it ships with the migrated tokens it needs. The owner has not chosen.
- The owner has not yet said whether the phone's feed should later get the same search; not needed here.
- Calls marked *(My call)* above were not the owner's words and are open to correction.

### Round 17 (2026-12-05): meter length, pane buttons, editing

Owner feedback: the rating display (number plus flat bar) feels too long; the three pane buttons leave blank space on
sparse tastings but look good on detailed ones; editing an existing tasting feels cramped. Built in
`journal-interactive-v17.html` as switchers, none chosen yet:

- **Meter length:** 170 / 130 / 100 / 76 px (chip 290 / 250 / 220 / 196 px wide; 8.3 px per half step at 170). Typing and
  arrow keys are unaffected by length.
- **Pane buttons:** A stacked under the photo, B one row below the detail card above the ratings divider, C under the notes,
  D a bar under the heading rule. Previewed against a detailed tasting and a sparse one.
- **Editing:** A pop-up (composer-style rows, photo slot right, Cancel/Save in the header, Delete at the foot), B full-width
  panel, C in-pane with Rating on its own row, D the old cramped layout kept for comparison.

### Round 18 (2026-12-05): owner picks

- **Meter length: 100 px** (chip about 220 px wide). Decided.
- **Pane buttons:** placement depends on how much the tasting says. Short notes: one row below the detail card, above the
  ratings divider (B). Long notes: stacked under the photo (A). *(My call)* "Long" means the notes and flavors would make the
  right column taller than the photo, so the stack fills the gap rather than leaving it blank; measured at render time,
  not by a character count.
- **Editing:** no pop-up, no in-pane form. Edit tasting loads the tasting into Tonight's pour, which is always on the page.
  The composer already has every field. *(My call)* While editing: the panel heading reads "Editing {label} · {date}",
  Save/Cancel replace the pour button, Delete tasting is a button beside Cancel and Save changes, the page scrolls to the top, the fill dial and
  "Opened" tape stay visible and work as on a new pour (owner: not hidden), and the label chip is locked. If the composer holds
  an unsaved draft, Edit asks once: keep the draft and cancel the edit, or discard it. Cancel/Save return the composer to
  an empty "Tonight's pour".

### Round 19 (2026-12-05): approval

Owner removed the Rows view and approved the spec. Next: implementation plan (`superpowers:writing-plans`). Housekeeping
for the plan: a DESIGN.md exception for the rating colors (palette D), `CREDITS.md` (wheel permission cleared), a `q`
search and bottle-field joins in `queryTastings`, and sharing components with the label page. A separate issue covers the
web's new page background, header logo and font.
