# The Labels list: a brand index you can sort, filter and fold

Status: design, awaiting the owner's approval. Date: 2026-12-08. Issue: #394 (the list half; the label page is a separate, later design).
Related: #485 (Housekeeping must count the same "key fact" gap), #483 (the target look: ivory page, barrel-head header), #308 (Bulk editor), #393 (Configuration page).

The interactive mockup is `2026-12-08-labels-list-design/labels-list-mockup.html` (open it in a browser; it generates 347 fixture labels, so everything is clickable and nothing is saved). Two screenshots sit beside it. Where this document and the mockup disagree about *behaviour*, this document wins. Where they disagree about *data*, the mockup's fixtures are illustrative only (section 7).

## 1. Intent and why

The Labels page (`/expressions`) is where the owner goes through the catalog of products (labels) and reads or fills in what is known about them. It is a reference page that feeds the Collection page, not an inventory page: it answers "what is this product, and what do we know about it?", not "what is on my shelf?" The longer-term idea is that it can become a source of truth for spirit information. That is **not** built here.

Why now: the add-bottle flow and the Journal page were redesigned in the target look, and the Labels list is the next page that still looks like the old app. The owner's real collection has **347 labels**, and a design that looked fine with 15 did not survive that size. The list also has to suit every spirit Rickhouse supports (whiskey, rum, agave, brandy, gin, vodka, amaro, liqueur, other), not only whiskey.

## 2. Goals, non-goals, anti-goals

Goals
- Scan 347 labels quickly, jump to any part of the list, and find a label by search or filters.
- Show, in the list itself, the facts that identify each product, per spirit (section 5.4).
- Make gaps findable (the Incomplete filter) and fillable.
- Look and behave like the add-bottle and Journal pages: ivory paper, Source Serif 4 and Inter, rounded pills, a heavy rule under group headings.

Non-goals (decided out of scope)
- The label page (`/expressions/[id]`) and editing in place. Separate design.
- Anything about individual bottles (ids, fill level, single-barrel details), and any per-vintage bottle information. A **count** of bottles per label is allowed (5.16).
- An ownership filter ("owned / not owned"). Tried, rejected.
- A column picker. The Bulk editor (#308) already does "any field as a column".
- A subtype filter beyond Category (open, 7.4), provenance ("confirmed vs your own") on fields, the iOS Labels tab.

Anti-goals (would make it a failure even if it works)
- Anything that makes the list feel like a spreadsheet or the Bulk editor.
- A layout that works for bourbon and looks wrong for tequila or amaro.
- Showing a dash for something that is simply not filled in (decided: blank, 5.6).
- Hiding essential information behind a side panel or a hover.

## 3. Constraints (each names the file it was read in)

- The list is already **server-paged**: `queryExpressions` in `src/lib/expressions/queries.ts:215` takes `LabelFilters`, counts, sorts `NULLS LAST` then brand then name (line 347) and applies `limit/offset` (lines 348-349). It computes a per-label bottle count with a sub-select (line 221).
- Filters, sorts and page sizes live in `src/lib/expressions/filters.ts`: sorts `brand, name, category, proof, age, msrp, bottles` (line 9); page sizes `25, 50, 100, 250`, default 50 (lines 12-13); the state is serialised to the URL so a sorted, filtered, paged view is a bookmark.
- The current page is `src/app/(app)/expressions/page.tsx` (`LabelTable`, `LabelFilterBar`, `LabelPagination`); the table picks columns from `src/lib/expressions/columns.ts` (`LABEL_COLUMN_GROUPS`, line 73).
- Search today goes through `matchingLabelIds(loadLabelDocs(ownerId), q)` (`queries.ts:252`).
- A vintage is `expressionReleases` (`src/db/schema.ts`, ~line 510): `name, releaseYear, proof, abv, ageYears, ageStatement, msrp, photoPath, notes, position`; blank fields **inherit from the label**. Single-barrel, barrel number, batch and pick name live on the **bottle**, not the label (`schema.ts`, ~lines 709-730).
- What "incomplete" means for labels is already defined for Housekeeping in `src/lib/housekeeping/missing-rules.ts` (`msrp, proof, age, mashbill, distillery`), `missing-label-rules.ts` (`labelLacksAge`) and `missing-link-rules.ts` (`labelNeedsDistillery`, `labelNeedsMashbill`).
- The category tree is in `drizzle/0047_spirit_category_tree.sql` and `drizzle/0055_category_tree.sql` (section 7.2).
- The target look is in `DESIGN.md` (sections 3 and 4). The shipped CSS still has the older values; moving to the target look is issue #483, so this list must be built on whichever tokens ship when it is built.

## 4. Approaches

A. **Evolve `/expressions` in place** (my pick). Keep `queryExpressions`, the URL-state filters and the pager; replace the table, the filter bar and the group/rail logic. Least duplication, and the URL, back-button and bookmark behaviour already exists.

B. A new route beside the old one, migrate later. Safer to experiment, but two label lists to keep working and a redirect to get right. Not worth it for one list.

C. Load all labels and filter, sort and group in the browser (what the mockup does). Simple, and fine at 347, but the collection can grow, the current page is server-paged on purpose, and the rail and the Proof/MSRP ticks need server-side counts anyway. Rejected.

The owner described outcomes, not an implementation, so A is my call, not something agreed.

## 5. The design

### 5.1 Anatomy

Header (title "Labels", a one-line count "347 labels.", **New Label**). A filter row: Search, **Category**, **Brand**, **Incomplete**, then at the right a **Group** control (Brand · Category · None) and a Collapse All / Expand All link when grouped. Then the table, the jump rail down its right edge, and the pager beneath. Defaults: grouped by **Brand**, sorted by label name, **50 per page**.

### 5.2 Columns

Label (Brand · Label) · Category · Details · Proof · MSRP · Own. Every column is sortable. When grouped by Brand the first column is just "Label" (the heading carries the brand); otherwise it reads "Brand · Label" with Brand and Label as two separate sort buttons. When grouped by Category the Category column is dropped (the heading carries it). Columns are fixed-width; text that does not fit is clipped with an ellipsis and a hover title.

### 5.3 Category column

Broad category with the subtype in Details for **Scotch and Irish whiskey**. The **specific category** is shown for: American whiskey (Bourbon, Rye, Tennessee, American Single Malt, Corn Whiskey and the rest of that branch), Brandy (Cognac, Armagnac, Calvados, Pisco, Apple Brandy, Eau de Vie), Rum (Rum, Rhum Agricole, Cachaça, Flavored / Spiced Rum) and Agave (Tequila, Mezcal). The subtype is not repeated in Details when the category already says it. Each category carries its `DESIGN.md` colour as a small square beside the name.

### 5.4 Details, per spirit (all confirmed by the owner)

The Details cell is a single line: the spirit's defining facts in words, then the origin in a dimmer colour. Anything not filled in is simply absent (5.6). "Origin" comes from the label's distillery.

| Spirit | Details lists, in order | Origin |
|---|---|---|
| Bourbon, Rye, Tennessee, American Single Malt, Corn and other American | Bottled-in-Bond · Cask Strength · Single Barrel · age (N yr or NAS). Never "Straight". American Single Malt is never Peated. | State |
| Scotch | subtype (Single Malt, Blended Malt, Blended, Single Grain) · Peated · Cask Strength · age | Region |
| Irish Whiskey | subtype (Single Pot Still, Single Malt, Blended, Single Grain) · Cask Strength · age. Never Peated. | Country |
| Canadian Whisky | main mashbill ingredient · Cask Strength · Single Barrel · age | Country |
| Japanese and International | main mashbill ingredient · Cask Strength · age (no Single Barrel, no Peated) | Country |
| Flavored Whisky | flavor · age | Country |
| Rum, Rhum Agricole, Cachaça | base (Molasses or Cane Juice; fixed to Cane Juice for Agricole and Cachaça) · age **only if aged** · Navy Strength or Overproof. No Solera. | Country |
| Flavored / Spiced Rum | base · flavors, or just "Spiced" if none are listed | Country |
| Tequila | class (Blanco … Cristalino). **No location** (the owner: it has to be Jalisco; see 7.6). | none |
| Mezcal | production (Artesanal, Ancestral) · class · maguey | State |
| Cognac, Armagnac | designation (Armagnac Millésime adds its year) | Region |
| Calvados | appellation · designation | Region |
| Pisco | Puro or Acholado (Peru); class by ABV (Chile) | Country |
| Apple Brandy, Eau de Vie | Eau de Vie: fruit. Apple Brandy: nothing | Country |
| Gin | style · Aged if aged. Genever: class (Jonge, Oude, Korenwijn) | Country |
| Vodka, Flavored Vodka | base; flavored shows the flavor (Citron shows Citrus) | Country |
| Amaro | style | Country or region |
| Liqueur | flavor, plus Cream if it is a cream liqueur | Country |
| Absinthe, Akvavit | botanicals | Country |
| Shochu | base | Prefecture |

### 5.5 Title Case

Values and controls are Title Case ("Cask Strength", "American Single Malt", "Not Owned", "9 Vintages"); running sentences (the count line, the Incomplete explanation, the footer) stay sentence case. Small words stay lowercase (en, de, in, of, and, the); acronyms, numbers, "yr" and words that already carry capitals (VSOP, Bottled-in-Bond, d'Auge) are left alone. The mockup does this at display time with one function, so the stored spelling is untouched; the builder may do it in a shared helper.

### 5.6 Blank, never a dash

A missing proof, MSRP, origin, class or count is an empty cell. There is no "—" anywhere in the table.

### 5.7 Proof and MSRP when vintages differ

If a label's vintages (releases) have different values, the cell shows the range ("121.4–129.0", "$89.99–$99.99"); otherwise a single value. Proof shows one decimal throughout a range if any member has one. Sorting uses the **top** of the range when descending and the **bottom** when ascending; labels with no value sort last.

### 5.8 Sorting

Click a header to sort, click again to reverse. Brand grouping sorts the labels **inside** each brand (brands stay A–Z); No grouping sorts the whole list. Sorting resets to page 1.

### 5.9 Grouping and folding

Group: **Brand** (default), **Category** (in family order: Whiskey, Rum, Agave, Brandy, Gin, Vodka, Amaro, Liqueur, Other, not A–Z), or **None**. Each group has a heading with its label count. A group that runs onto the next page repeats its heading marked "continued". **Headings are buttons that fold their group** (▾ open, ▸ folded; `aria-expanded`); a Collapse All / Expand All link sits beside the Group control and is hidden when there are no headings. Folding is client-side and does **not** change paging (a page still holds 50 labels; folded ones show only their heading); the folded state carries across pages and is not saved in the URL. Folding a group also hides any open vintage panel inside it.

### 5.10 Paging

Server-paged, 50 per page by default, with 25 / 50 / 100 / 250, a numbered pager (first, last, current ±1) and "Showing 1–50 of 347 labels". This matches the rest of the app.

### 5.11 The jump rail

A vertical rail on the right edge, with a small caption naming what it jumps by. Letters when the list is in text order; value ticks when it is in number order; each jumps to the page where that place begins and briefly highlights the row (and unfolds the group if it was folded).

- Shown for: Brand grouping (always, A–Z by brand); no grouping sorted by Brand, Label, Proof or MSRP.
- **Never** for Details, Category, Own, or Category grouping.
- Letters follow the sort direction (Z–A when descending); a "#" covers names that start with a digit.
- Proof ticks run the whole range of the data in steps of 10; MSRP ticks use a fixed ladder (10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300, 400, 500). A tick means "the list reaches this value here"; ticks that match no row are dropped. This was checked in both directions.

### 5.12 Filters

Three chips, each opening a small checklist with counts: **Category** (grouped by family), **Brand** (with a find box, selected brands first) and **Incomplete**. A chip with a selection reads "Category · Scotch" or "Category · 2"; each list has Clear, closes on Esc or an outside click, and returns focus to its chip. Filters combine with each other and with search.

### 5.13 Incomplete

Incomplete is a filter like the others; the table keeps the **same columns** in both modes. Its list offers "Any Missing Detail" or specific kinds (Photo, MSRP, Proof, Age, Mashbill, Distillery, Key Fact), each with a count, plus a short explanation of what counts. While it is on, a label with gaps gets a **"Missing N ▾"** pill next to its name that unfolds a line: "Missing: Photo, Mashbill · Add Them". The pill never shows when Incomplete is off.

What counts is Housekeeping's existing rule set (section 3), plus **the spirit's key fact**: tequila and mezcal class, brandy designation or appellation, gin and genever style or class, amaro style, liqueur flavor, vodka base or flavor, rum base (and age if aged), botanicals, shochu base. A blank key fact is a gap. Anything marked "Leave blank" in Housekeeping does not count. Housekeeping must adopt the key-fact rule too (#485); ideally one shared definition serves both.

### 5.14 Vintages

A label with vintages shows a pill "N Vintages ▾" beside its name. It unfolds a single warm panel (cream `#F5EBD2`, halfway between the earlier cool and warm tints; the mockup's check requires ink on it to clear 7:1 and secondary text 4.5:1) holding: a header "VINTAGES · N" with "Open Label Page ›"; up to **four** vintages, each a small framed photo (its own, in the category colour), its name, its note, a **full Details line like a label row** (the label's facts with *that vintage's* age), then Proof and MSRP; and "N More Vintages · Open the Label Page" when there are more. A value a vintage overrides is shown in ink, an inherited one dimmer. No bottle information of any kind appears here.

### 5.15 Search

A single pill-shaped box. The mockup matches brand, label, category and the Details text; the real behaviour is left to the builder (7.3).

### 5.16 Own

One column, "×N" in regular weight (not bold), blank when you own none, sortable, no rail. It is a count of bottles of that label and nothing more.

### 5.17 Accessibility

Sortable headers expose `aria-sort`; group headings and pills expose `aria-expanded`; popovers are dialogs that trap nothing, close on Esc and return focus; every control reachable by keyboard; text on the cream panel meets 4.5:1; reduced motion removes the row highlight animation. Colour is never the only cue (the category name is always printed beside its swatch, per `DESIGN.md` section 3.3).

## 6. What the mockup fakes (the server work)

- **Group totals and "continued".** The mockup counts in memory. Server-side, each page needs the label totals for the brands (or categories) it touches, plus whether the first group began on the previous page.
- **Rail positions.** Letter-to-page needs per-letter cumulative counts under the current filters (one grouped count query). Proof and MSRP ticks need "how many rows come before this value", which depends on the range rule in 5.7.
- **Ranges and the sort key.** Min and max of proof and MSRP across a label's vintages (a blank vintage value inherits the label's) must be computed in SQL or materialised, because sorting uses them.
- **Details strings.** Built from category kind, flags, the age rule, ingredients (main mashbill ingredient, flavors, base) and the distillery's place. Sorting by Details needs a defined sort key (7.5).
- **Incomplete.** Needs the shared rule set evaluated per label, with counts per kind under the current filters.
- **Vintage rows.** Loaded when a pill is opened or sent with the page; four shown, a count for the rest.

## 7. Left to the builder, and things I could not verify

1. **Fixture data is illustrative.** Brand and label names, proofs, notes ("Rickhouse K", "Small Batch") and origins in the mockup are invented.
2. **Category names and the tree.** The shipped tree differs from the mockup's wording: "Canadian Whisky", "Japanese Whisky", "Other International Whisky", "Flavored / Spiced Rum" (mockup: "Spiced / Flavored Rum"), "Tennessee" (mockup: "Tennessee Whiskey"), and it includes **Wheat Whiskey and Light Whiskey** (not mocked) and Scotch and Irish subcategories (`drizzle/0047`, `0055`). Use the stored names; renaming a category is out of scope. Colours: the shipped helper (`src/lib/bottles/category-color.ts`) keys off the field group, while the `DESIGN.md` palette is per category (Bourbon and Rye have their own, other American whiskey shares one); the per-category mapping is new work.
3. **Search scope.** Does `loadLabelDocs` already index the Details facts? Not read (`label-search-docs.ts`, `label-search.ts`). Default: match today's search; add Details text only if it is cheap.
4. **A subtype filter** (for example Single Malt, or just Cognac inside Brandy) is not designed. Category is the only taxonomy filter.
5. **Details sort.** No semantics were decided. My default: sort by category, then by the displayed text.
6. **Tequila origin.** The owner wants none shown. The tequila appellation also covers parts of Guanajuato, Michoacán, Nayarit and Tamaulipas (my knowledge, unverified here), so check the data before relying on "always Jalisco".
7. **Phone layout.** Only a ~1280px desktop layout was designed. The current table keeps a phone column set (`PHONE_COLUMNS` in `label-table-body.tsx`); the builder should keep an equivalent.
8. **Order of vintages and what "note" is.** The mockup shows newest first with a short note. The real vintage record has `notes`; which text appears, and the ordering (`position`), are not decided. The shipped `src/db/schema.ts` comment says each vintage may carry its own proof, age and MSRP.
9. **Row actions.** Clicking a label name opens the label page. Whether the whole row is a target, and where "Add Them" and "Open Label Page" lead, are not specified.
10. **The count line** under the title is just "N labels." (the owner removed the "you own…" sentence).

## 8. Verification

Behaviour that must be proven, not assumed: the rail jumps to the right row in both sort directions; ranges sort by their top or bottom; paging, filters and group folding combine without losing state; "continued" headings appear exactly when a group spans pages; Incomplete and Housekeeping agree on what is missing; title casing never changes the stored value; no cell is clipped for the longest Category and Details strings. The mockup was run against browser checks for all of these on fixture data; the real build needs the same against the database.

## 9. Decision log (what was rejected, so it is not reopened by accident)

Rejected: the sortable table with a column picker; the photo grid; the split view with a side panel; a Vintages column; dashed "missing" tags in normal view; an always-visible missing chip; a Columns menu; an Owned / Not Owned filter; bottle chips, owned counts and "difference from the label" numbers inside vintage rows; the Comfortable (thumbnail) row layout; comfortable/compact toggle (compact only); a "Straight" label on American whiskey; a "Solera" label on rum; a broad "American whiskey" / "Brandy" / "Agave" category column.
Decided: Brand as the default grouping; paging at 50; folding groups; the vintage panel colour; blank instead of a dash; Title Case.
