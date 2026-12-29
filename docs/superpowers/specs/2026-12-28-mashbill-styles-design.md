# Mashbill families and styles

Status: draft for owner approval, 2026-12-28. Nothing is built.

Decisions marked **(call)** were made while writing and were not confirmed by the owner.

## Intent and why

Every mashbill gets a **family** (Wheated Bourbon) and, where the family has levels, a **style** (Medium wheat), worked out from its grains. The owner wants to group different mashbills for comparison in flights, Journal, Numbers and the leaderboard, and to filter by them in the collection and the labels list.

Today this half exists twice, and the halves disagree:

- `mashbills.style` is guessed from the end of the name (`src/lib/mashbill-style.ts`). A plain recipe has no name, so it never gets one.
- `mashbillClass` (`src/lib/tournaments/grains.ts`) reads the grains, for flight titles only. It names nothing between 13 and 19% rye, and never says High Wheat or Four Grain.

This replaces both.

## Goals

1. Each mashbill has exactly one family and at most one style.
2. One rule, used everywhere.
3. Reading a style costs nothing extra on Numbers, tournaments or filters: it is stored.
4. The owner can move the lines, rename, hide, reorder and add styles, for their own account only.
5. A label can mark its mashbill as inferred.

## Non-goals

- Anything the grains cannot show: Single Malt, Single Grain, Corn Whiskey as a legal type, Light Whiskey, Empire Rye and other regional ryes. The label's spirit type covers the first four.
- A mashbill, or an inferred mark, on a single bottle. The owner confirmed the label is enough.
- New iOS screens. The phone must keep working and must not lose data (see Inferred).
- What Numbers, Journal and the leaderboard show. See Order of work.

## Anti-goals

- A saved style that no longer matches its recipe or the account's rules.
- A mashbill counted twice in one comparison.
- An unknown recipe presented as a known style.

## The built-in list

Names are the owner's. The Traditional, Medium and High split follows quotes the owner supplied (understood to be from Fred Minnick, *Bourbon Curious*): Traditional is rye and barley near equal, Medium is rye 5 to 10 points above barley, High is 28 to 35% rye. The owner extended the same split to wheat.

Rules run in this order and the first match wins. "Rye" and "wheat" include their malted forms. "Barley" is malted plus unmalted.

| # | Family | Style | Rule |
|---|---|---|---|
| 1 | 100% Malt | | malted barley 99% or more (99 allows rounding) |
| 2 | Pot Still | | malted barley 30% or more and unmalted barley 30% or more |
| 3 | Malt Whiskey | | malted barley 51% or more |
| 4 | Rye Whiskey | Barely legal rye | rye 51% to under 60% |
| | | Standard rye | rye 60% to under 80% |
| | | High-rye | rye 80% or more |
| 5 | Wheat Whiskey | | wheat 51% or more |
| 6 | Other Grain Whiskey | | any other single grain 51% or more |
| 7 | Uncommon Grain Bourbon | | corn 51% or more, and a grain other than corn, rye, wheat or barley at 10% or more |
| 8 | Four Grain Bourbon | | corn 51% or more, rye and wheat both 10% or more |
| 9 | Wheated Bourbon | Traditional wheat | wheat less than 5 points above barley |
| | | Medium wheat | wheat 5 or more points above barley, under 28% |
| | | High wheat | wheat 28% or more |
| 10 | Rye-recipe Bourbon | Traditional rye | rye less than 5 points above barley |
| | | Medium rye | rye 5 or more points above barley, under 28% |
| | | High rye | rye 28% or more |
| 11 | Corn | | corn 51% or more with no rye or wheat |
| 12 | Other | | a known recipe that matches nothing above |
| | Unknown | | not enough recipe to tell; not a family the owner can pick |

- **Wheated or rye-recipe:** both need corn at 51% or more. Wheat 10% or more with rye under 10% is Wheated. Rye 10% or more with wheat under 10% is Rye-recipe. When both are under 10%, the larger one decides, and a tie is Rye-recipe **(call)**.
- Traditional has no lower limit, so rye well below barley is still Traditional. High has no upper limit. Rye 10 or more points above barley but under 28% is Medium. These fill holes in the quoted ranges; the owner has seen them.
- Rye Whiskey has three levels to mirror the bourbons, at the owner's request. It uses rye alone, because rye is always far above barley in a rye whiskey. The 60% and 80% lines are a **(call)**: they keep Empire Rye (at least 75%) in Standard and 80/20 Monongahela-style recipes in High-rye.
- "High-rye" (Rye Whiskey) and "High rye" (Rye-recipe Bourbon) are different styles. Wherever a style could be read without its family, such as filter chips and flight titles, the family is shown too.
- "Bourbon" in a family name also covers Tennessee and other mostly-corn whiskeys. The owner has seen this.
- Accepted results: Old Grand-Dad at 27% rye is Medium. Bottles sold as "High Rye" at 21% (TX Whiskey) are Medium.

**Bug to fix first:** `grainFamily` in `src/lib/tournaments/grains.ts` tests `includes("wheat")`, so Buckwheat, which the picker offers, counts as wheat. It must be its own grain.

## Partly known and unknown recipes

- **No grains:** Unknown until the owner picks.
- **Partial, missing more than 1 point:** work out the answer with the whole missing share given in turn to corn, rye, wheat, malted barley, unmalted barley and an uncommon grain. If every answer agrees, use it. If only the family agrees, use the family with no style. Otherwise Unknown. **(call)** This is a check of the extremes, not a proof for every possible mix, and that is good enough here.
- **Secret with a recipe:** worked out like any other.

## Choosing by hand

The mashbill popup and the All fields form get one **Style** field:

```
Kind    [✓ Secret] [ Generic ] [ Partial Disclosure ]
Style   [ Automatic: Medium rye              ▾ ]
```

- The list is grouped by family. A family can be picked on its own.
- Any mashbill with grains can stay on Automatic or be set by hand. When Automatic gives Unknown, the field says so and invites a pick; saving without one is allowed **(call)**.
- A Generic mashbill has no Automatic. A pick is expected, and without one it is Unknown.
- A hand pick stays through recipe and rule changes until set back to Automatic.
- The style is no longer read from the name.
- "Generic style" becomes **Generic** wherever the web app shows it.

## Customizing

A **Mashbill Styles** page in Configuration. This replaces the earlier note that a style is not a Configuration item.

- **Rename, hide, reorder** families and styles. Built-in ones cannot be deleted.
- **Move the lines.** Editable, with these defaults: points above barley for Medium (5), share for High (28), both set separately for rye and wheat; the two Rye Whiskey lines (60 and 80); and the smallest share that makes a second grain count (10). The 51%, 30% and 99% lines are fixed.
- **Add a style**, in an existing family or a new one, in one of two ways:
  - **By rule:** a list of grains, each "at least" or "at most" a percent. All must be true. Nothing more elaborate.
  - **By hand:** no rule; mashbills are assigned with the Style field.
- **Counts:** each row shows how many mashbills it holds. Before saving a changed line or rule, the page says how many mashbills would move. A rule that matches nothing says so but can be saved.
- **Reset to defaults** restores built-in names, order, visibility and lines after a confirmation. The owner's own styles and hand picks stay **(call)**.

Precedence: hand pick, then the owner's rules in their listed order, then the built-in rules.

Example, from the owner: "Oated Bourbon" in Uncommon Grain Bourbon, corn at least 51 and oats at least 10. It exists in that account only.

**(call)** Hiding a style leaves its mashbills in the family with no style. Hiding a family sends its mashbills to Other. Deleting an owner's style puts its hand-picked mashbills back on Automatic; Generic ones keep the family.

## Labels with several mashbills

- **Filters** match when any of the label's mashbills matches, as the mashbill filter does today (`src/lib/bottles/grid.ts`).
- **Comparisons** count the label once: the shared style, else the shared family, else **Blend**. If any of its mashbills is Unknown, the label is Unknown **(call)**.
- Comparisons leave Unknown out. Filters can find it.
- Comparisons group by family first and split into styles only when a style has at least 3 bottles **(call)**, matching the leaderboard mockup.

## Inferred mashbills

`expression_distilleries.is_inferred` already marks a distillery that was worked out rather than stated. `expression_mashbills` gets the same column.

- Secret, Generic and Partial describe what is public about the recipe. Inferred means the owner worked out that this label uses it. They are independent.
- The mark is a tick beside the mashbill on the label and combined bottle and label forms, like the distillery one. It applies to every bottle of the label.
- The bottle page stripe and note follow this mark. `isInferredRecipe` (`src/lib/field-guide/model.ts`), which today returns true for Secret, Generic or Partial, goes away.
- An inferred mashbill counts in filters and comparisons as usual.
- **Existing data:** links to Secret mashbills that have grains start as inferred, so those pages look the same. Generic, Partial and recipe-less Secret links lose the stripe.
- **Do not lose it:** saving a label deletes and re-inserts its mashbill links (`src/lib/expressions/save.ts`), and the phone sends mashbill rows without this field. A row sent without it must keep the saved value. Merging duplicate mashbills must carry it, as the distillery merge already does (`src/lib/housekeeping/merge-reference.ts`).
- Help text that calls a secret recipe "inferred" is reworded.

## Approaches considered

- **A. Work it out on every read.** Nothing to go stale, and best while the rule also depended on the label's type. Each page must load grains before grouping.
- **B. Store it on the mashbill (chosen).** Once Single Malt was dropped, the style depends only on the mashbill and the account's rules, which removes the main risk of B. Queries become plain joins. The owner's concern was load speed as Numbers and tournaments grow. No timing was measured.
- **C. A rule inside the database.** Always current, but flight titles are worked out in code and would need a second copy, and it is the hardest to test and tune.

## How it is kept correct

- The rule is one pure function: grains and the account's settings in, family and style out. No database access.
- A mashbill stores its family, its style, and whether it was picked by hand.
- One recalculation function writes those fields. It runs for one mashbill when its recipe or kind is saved, and for all of the account's non-hand-picked mashbills when the styles page is saved. It runs in the same transaction as the change, and the two must not interleave for one account.
- Every path that writes grains must call it. Two were found: the mashbill save in `src/lib/admin/registry.ts` and the shared 100% malted barley recipe in `src/lib/expressions/save.ts`.
- Families, styles and lines belong to an account. New accounts get the built-in list, however the account is made, as generic mashbills do today (`drizzle/0024_generic_mashbills.sql`).

## Moving existing data

- Every existing mashbill is calculated once as part of the upgrade.
- Built-in Generic mashbills are matched by name: High Rye, High Wheat and Four Grain to the same names; Low Rye to Traditional rye; Wheated to the Wheated Bourbon family with no style. Other Generic names become Unknown.
- A Secret mashbill with no grains but a saved text style keeps it as a hand pick, using the same mapping. With grains, it goes to Automatic.
- The old text `style` column and `mashbill-style.ts` go once nothing reads them.

## Flight titles and grouping

- Titles use the stored style, then the family: "High rye bourbons", "Wheated bourbons". `mashbillClass` is removed. High rye now starts at 28%, not 20%, so some titles change; the owner has seen this.
- **Watch out:** `mashbillInput` in `src/lib/tournaments/entrants.ts` turns any mashbill with a saved text style into a generic one with a typical share, and `mashbillKey` looks that share up by the old names. Closeness should use the real grains when there are any, and fall back to typical shares for the new names only when there are none.

## Order of work

1. The rule, storage, upgrade, the Style field, "Generic", and flight titles. The style shows on the mashbill list, mashbill page, bottle page and label page.
2. Inferred mark on labels.
3. Family and style filters in the collection and the labels list. Picking a family includes its styles.
4. The Mashbill Styles page. Its look is the owner's to decide, so it gets a mockup, built from the shipped Configuration components, before it is built.
5. Numbers and Journal, which do not use mashbills today. Each needs a short design of its own.
6. Flights grouping and the leaderboard use the stored style as part of their own redesigns. Those designs should replace their invented mashbill styles with this list.

Steps 1 to 4 are what this document covers. Each is its own pull request.

## Checks

The rule is tested against this table (corn/rye/wheat/barley). The recipes are commonly quoted or from producer announcements; they pin the rule, not the brands.

| Recipe | Expected |
|---|---|
| 78/10/0/12 | Traditional rye |
| 75/13/0/12 | Traditional rye |
| 77/13/0/10 | Traditional rye |
| 75/15/0/10 | Medium rye (exactly 5 above) |
| 72/18/0/10 | Medium rye |
| 75/21/0/4 | Medium rye |
| 63/27/0/10 | Medium rye |
| 60/35/0/5 | High rye |
| 70/0/16/14 | Traditional wheat |
| 65/0/20/15 | Medium wheat (exactly 5 above) |
| 68/0/20/12 | Medium wheat |
| 74/7/16/3 | Medium wheat |
| 52/0/35/13 | High wheat |
| 51/0/45/4 | High wheat |
| 70/10/10/10 | Four Grain Bourbon |
| 65/3/20/12 | Medium wheat |
| 39/52/0/9 | Barely legal rye |
| 56% rye, 33% corn, 11% malted barley | Barely legal rye |
| 75% rye, 25% other grains, each under 51% | Standard rye |
| 80% rye, 20% malted barley | High-rye |
| 0/95/0/5 | High-rye |
| 37/0/51/12 | Wheat Whiskey |
| 100% malted barley | 100% Malt |
| 80% malted barley, 20% quinoa | Malt Whiskey |
| 50% malted, 50% unmalted barley | Pot Still |
| 100% oats | Other Grain Whiskey |
| 51% corn, 49% millet | Uncommon Grain Bourbon |
| 99% corn, 1% malted barley | Corn |
| 60% corn, 20% buckwheat, 20% malted barley | Uncommon Grain Bourbon, not Wheated |

Also check that: a recipe edit and a moved line both update the stored style; a hand pick survives both; one account's changes never touch another's; and a phone edit of a label keeps its inferred marks. CI skips the database-backed suites, so run those against a scratch database and show the counts in the pull request.

## Left to the builder

- Table and column shapes, how account settings are stored, and how the one-time calculation runs during an upgrade.
- How the filter looks inside the existing filter bars.
- Wording of flight titles for rye whiskeys and families without styles.
