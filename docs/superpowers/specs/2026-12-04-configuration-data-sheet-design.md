# Configuration in the data-sheet style, with entity pages and maps (#393)

**Status:** approved by the owner on 2026-12-05 (decisions taken in the 2026-12-04 brainstorm). **Slice 1 is built** (plan: `docs/superpowers/plans/2026-12-05-configuration-entity-pages-slice-1.md`, branch `claude/configuration-entity-pages`; one design change: the post-edit redirect runs on the server, see the plan's notes). **Slice 2 is built** ([popup edit design](2026-12-06-popup-edit-mode-design.md), [PR #487](https://github.com/zacharywelker/rickhouse/pull/487)). **Slice 3 is built** (plan: `docs/superpowers/plans/2026-12-07-entity-popups.md`, spec: `docs/superpowers/specs/2026-12-07-entity-popups-design.md`; one `EntityDialog` for every add and edit entry point). **Slice 4a-1 is built** (pins and maps; plan: `docs/superpowers/plans/2026-12-08-maps-and-pins.md`, spec: `docs/superpowers/specs/2026-12-08-maps-and-pins-design.md`; the owner split 4a on 2026-12-08). **Slice 4a-2 is built** ([region shading and the place-precision filter](2026-12-09-region-shading-design.md), branch `claude/configuration-region-shading`). Slice 4b (map-link import) has no implementation yet.
**Issue:** #393. **Builds on:** `2026-11-23-add-bottle-redesign-design.md` (section 16, the popups) and `2026-11-25-data-sheet-forms-design.md` (governing rules: today's tokens, no rule or save changes).

## Intent

Configuration (`/admin` and `/admin/<resource>`) is where reference data is looked after: brands, companies, distilleries, mashbills, finishes, ingredients, stores and cooperages. Today it is one generic table and one generic two-column dialog for every resource. It does two jobs badly:

1. **Getting to a record and fixing or enriching it** looks and behaves differently from the add-bottle popups that edit the same records.
2. **It is a dead end.** From "MGP" in the list there is no way to see the bottles made there, even though a page that does exactly that already exists.

The owner wants Configuration to be a launching space: open any listing, see what it is and which bottles are tied to it, edit it in the same data-sheet popup used elsewhere, and, for places, see where it is.

## Goals, non-goals, anti-goals

**Goals**
- Every one of the eight resources has an entity page: details on top, its bottles below.
- A list row's name opens that page; the row also keeps a quick-edit pencil.
- One edit popup per resource, used from the list pencil and from the page's Edit button.
- Brands link a company through the popup; companies get a popup and a page.
- Stores, cooperages and distilleries (and companies, my call 3) have a place, a map of it on their page, and a map of all of them at the top of their list.
- Paste a Google, Apple or Bing Maps link and the app fills in name, place and pin.
- Ingredients show, group and filter by their existing Kind.
- Listings with only a state (or province) or only a country, with no city, are shown as shaded shapes on the map, worldwide: Scotland, Jalisco and Ontario must work, not only US states.

**Non-goals** (separate issues)
- "What is around me" (browser location, map that follows the viewport).
- Corn, rye and malted barley as ingredients linked to mashbills (mashbill grains are free text in `mashbill_grains`, `src/db/schema.ts`; making them ingredients changes the mashbill save path).
- Google Places API import, kept for a hosted paid version.
- Pages for categories and tags (nothing meaningful hangs off them; they stay plain lists).
- The iOS app; a move to DESIGN.md's palette; restyling the "Distillery not disclosed" tick-box flow (already open in spec section 16).

**Anti-goals**
- Losing a field the app can record today. Every field the generic form edits must be reachable in the new popup (rare ones under More).
- A map the page cannot work without. It is supplementary; a page with no WebGL or no tiles must still be complete.
- A count in the list that disagrees with the page it links to.

## Constraints (from the issue, carried over)

- Warnings live in the popup footer, left of Cancel, in one amber style; names are unique per owner and a duplicate offers "Use it"; nothing is shown as "Unknown".
- Today's tokens only (`src/app/globals.css`, `src/components/ui`); no new look.
- Nothing is built until this design is approved.

## The look: the shipped data sheet

The list pages, entity pages and popups use the language the Add bottle page ships with (`src/components/sheet/chip-styles.ts`, `sheet-row.tsx`, `src/components/admin/popups/popup-shell.tsx`), not a new one: 25px chips with a 1px ink border and a dotted underline under a typed value; dashed ink "+" chips for what is unset; capsule toggles; small-caps 10px row labels with a hairline under each row; tables that are ruled, not boxed (small-caps headers over an ink line); section headings in Georgia with a 2px ink rule; popups with a Georgia title over a 2px rule, an 88px label column and footer warnings in the amber style. An entity page's details are sheet rows with the map in the slot where the Add bottle page has its photo. Tokens are today's (`src/app/globals.css`). The mockups in `2026-12-04-configuration-data-sheet/` follow this; they were restyled on 2026-12-05 after first being drawn with lighter borders and boxed tables.

## Decisions (owner, 2026-12-04)

1. A list row's name goes to the entity page; the pencil stays as a quick edit.
2. All eight resources get pages (companies and cooperages are new; the other six exist).
3. Brands get a popup that links a company; companies get a popup.
4. Stores get a popup with location and website; their page shows a map. Cooperages get a location and a map. Distilleries get a location and a map.
5. Ingredients: option 1, the existing Kind is shown, grouped and filterable. Grains as ingredients is a separate issue.
6. Map at the top of each list page (pins open the entity page, below it the list), and a map on each entity page. The map is supplementary.
7. Paste a Google, Apple or Bing link to fill in the details. Website is typed by hand. Google Places is a back-pocket item for a hosted version.
8. Apple share-button links are supported by reading Apple's page, with a clear message if that fails.
9. State-only and country-only listings are shaded as regions on the map (not hidden, not given a made-up pin), with international coverage from the start. This replaces my earlier proposal of "no pin" for them.

## My calls (the owner has not decided these; change any of them)

1. **Map library: MapLibre GL JS** with OpenStreetMap raster tiles at first. Reason: built-in clustering (wanted for distilleries) and a later move to vector tiles or a hosted tile provider. Cost, measured 2026-12-04: MapLibre 6.21.0 is about 450 KB gzipped (main 300 KB plus worker 150 KB) against Leaflet 1.9.4 at about 42 KB; WebGL renders in headless Chromium here (software renderer); canvas pins cannot be clicked by selector in Playwright.
2. **The pasted link is not stored.** Share links carry tracking parameters; only name, place and coordinates are kept.
3. **Companies get coordinates and a map too**, because they already have city, state and country and it is the same component. Drop it if unwanted.
4. **A company's bottles** are those whose label's brand belongs to the company, or whose label has a distillery owned by it (direct links only, not subsidiaries). The query needs checking by the builder.
5. **Import fills only empty fields**; a field already typed is left alone.
6. **The tile address is one setting** (environment variable) so a hosted version can swap it.
7. **Every field the generic form edits today goes under the popup's "More" line** if it is not a headline field. This answers the issue's question about "How Known" and retired label fields.

8. **Slices ship as separate, independently mergeable PRs** in order 1, 2, 3, 4a, 4b. Slice 1 works with today's generic dialog. Slice 4 is split: **4a** the migration, place fields, map component and the two map placements; **4b** link import. 4a is useful without 4b (place typed by hand, see the open question below), and 4b carries the SSRF-sensitive fetching on its own.
9. **"Bottles" means whatever the entity page's Bottles figure counts** (`summariseBottles` with the page's preset). The list count and the page count come from one shared predicate; a company's count uses an "exists" test, so a bottle with both a brand and a distillery under the company counts once. The builder reads `queryBottles` and `summariseBottles` to see which statuses that includes and states it in the PR.
10. **Coordinates are `double precision` with range checks** (latitude -90 to 90, longitude -180 to 180), all new columns nullable, no backfill; one hand-written migration with a journal entry.
11. **Website:** stores keep `stores.url` and companies keep `companies.website`; distilleries and cooperages get no website column (a distillery's company carries it). No new website columns in this issue.
12. **The link field is the first field in the popup**, above Name, so a pasted link fills a new record before anything is typed. Name, like every other field, is only filled when empty. The redirect guard in `src/lib/remote-image.ts` (a custom DNS `lookup` that blocks private addresses, `MAX_REDIRECTS = 4`, per the builder check's read) is extracted into a shared helper rather than copied.
13. **Cooperage place** is city, state and country like a store's, with no Online flag. On a store, ticking Online hides the place fields and the store gets no pin. **Public OpenStreetMap tiles and Nominatim are acceptable** for a single-user or small self-hosted install, with the tile address and a clearly identifying request header as settings, and the usage limits (no heavy use, caching, one request a second) honoured. A heavier or hosted install must change the tile setting. Ingredients and mashbills are addressed by id and the other six by slug, as they are today.

14. **Automatic pin from the typed place (owner, 2026-12-04, with my guards).** When a store, cooperage, distillery or company is saved from its popup with a city (a country alone gives no pin), the server looks the place up with Nominatim and stores the point. The pin is recomputed whenever city, state or country changes, unless the same save carries a pasted link, whose pin wins. The lookup is best-effort: it never delays or fails the save, and a miss leaves the pin empty. It does not run from the bulk editor, CSV import or the API. A small "Pin N places without one" button on the list page fills in the existing records and anything those paths skipped, at one request a second. Both the automatic lookup and that button are my guards on the owner's choice and can be dropped.

15. **Boundary source: Natural Earth.** Its detailed state and province file (1:10m, 40.7 MB raw) covers 253 countries and 4,596 regions and contains Jalisco, Ontario and Kentucky; its medium file (1:50m) covers only 9 countries and is unusable (both measured 2026-12-04). Natural Earth is public domain (my belief, not verified here). GADM is avoided: I believe its licence forbids commercial use, which would block a hosted paid version.
16. **A one-time build script, not runtime work.** It simplifies the shapes, keeps only the name, country, ISO 3166-2 code and nation, merges the UK's 232 council areas into England, Scotland, Wales and Northern Ireland using the `geonunit` field (Natural Earth has no Scotland shape of its own, measured), and writes one static file that loads only on map pages. **Size is unmeasured:** the owner expects it to be small, but the simplification test was not run (blocked by permissions). The script prints its output size and the plan sets a budget (suggested: 2 MB gzipped). If it is exceeded, the fallback is the server sending only the regions the records actually use.
17. **Matching.** Country first (through `normalizeCountry`, `src/lib/places.ts`, not re-read for this design), then the state by ISO 3166-2 code, name, then alternate and local names, always within that country (so Georgia the US state and Georgia the country are not confused). A state that does not match is not shaded and the table says "Couldn't match 'X'". Whisky regions such as Speyside and Islay are not boundaries and get no shape.
18. **Pin or shape, never both.** A record with a city gets a pin; a shape is drawn only for a record with a state but no city, or a country but no state. A shaded region shows how many records it holds; clicking it opens a card listing them with links to their pages.
19. **"State" is whatever Natural Earth uses for that country** (US states, Mexican states, Canadian provinces, French départements, the four UK nations). A finer place than that needs a city.

## Approaches considered

- **Navigation.** (a) Row opens the entity page, pencil is a quick edit (chosen). (b) Row opens the popup with a "See N bottles" link. Rejected: a popup is for changing, a page is for looking, and goal 2 is looking.
- **Scope of popups.** (a) Do all eight (chosen by the owner). (b) Only the three that have popups (distilleries, mashbills, finishes) and leave the rest on the generic dialog. I had recommended (b); the owner chose (a). The slices below still land the three first, so the loop works before the new popups exist.
- **Ingredient category.** (a) Show the existing Kind better (chosen). (b) Add Grain as a Kind and make mashbill grains ingredient records. Deferred to its own issue because it changes the mashbill save path.
- **Map library.** MapLibre (chosen, my call 1); Leaflet with react-leaflet (smaller, pins are DOM elements and easy to test, clustering needs a plugin); no tiles at all (pins on an outline, nothing external loads, crude). Leaflet is the better answer if the hosted version and distillery clustering are dropped.
- **Link import.** (a) Read coordinates and name out of the URL, reverse-geocode with Nominatim when there is no address (chosen). (b) Google Places API: richer, but needs a key and billing and limits what may be stored. Parked.

## Design

### Slice 1: entity pages and the list

**Pages.** Existing: `src/app/(app)/{distilleries,brands,finishes,stores}/[slug]/page.tsx`, `mashbills/[id]`, `ingredients/[id]`, all built on `EntityPage` (`src/components/entities/entity-page.tsx`), which runs the collection grid's `queryBottles` with a preset filter. New: `companies/[slug]` and `cooperages/[slug]`, same shape.

**New filter keys.** `BottleFilters` (`src/lib/bottles/filters.ts`) has `brandIds`, `distilleryIds`, `mashbillIds`, `finishIds`, `ingredientIds`, `storeIds`, `tagIds`, `categoryIds` but no company or cooperage key (read 2026-12-04). Add `companyIds` and `cooperageIds`, each with its URL parameter, its query clause and its entry in the active-filter count. A label's cooperage is `expressions.cooperageId` (`src/db/schema.ts`).

**The list** (`src/components/admin/resource-view.tsx`, `src/lib/admin/registry.ts`):
- The Name cell links to the entity page; the pencil stays; the trash stays.
- A search box over the rows (client-side; the lists are small).
- A **Bottles** count per row. Today the "Labels" column (`uses`) counts labels for categories, brands, distilleries, mashbills, finishes, ingredients and cooperages, and bottles for stores and tags; only brands also have a "Collection" count (owned and open bottles). Replace with one Bottles count that uses the same predicate as the entity page's `summariseBottles`, written once and used by both, with a test that a list count equals the page's count for the same record. Keep "Labels" where it is the useful number for a reference list.
- Cooperages are added to `ADMIN_NAV` (`src/lib/admin/nav.ts`; they are in `RESOURCE_KEYS` but not in the tabs, read 2026-12-04).

**The page** gets an Edit button that opens the same dialog as the list pencil. In slice 1 that dialog is today's generic one.

**Duplicates and missing details (#343)** stay on `/housekeeping`; nothing moves.

**The look** ("The look: the shipped data sheet", above) lands in this slice: entity-page details become sheet rows under a ruled Georgia heading, and the list table becomes ruled instead of boxed. The map slot waits for slice 4a. (Added 2026-12-05 when the plan was written; the design had not assigned it to a slice.)

### Slice 2: edit mode in the existing popups

The distillery, mashbill and finish popups (`src/components/admin/popups/*-dialog.tsx`, section 16 of the add-bottle spec) are create-only today; editing still uses `ResourceForm`. Add an edit mode to each, opened from the list pencil and the page's Edit button. Every field `ResourceForm` edits must be reachable: headline fields where they are in the popup, the rest under More. Saves go through the same `saveResourceAction` and schema as the generic form, so rules and validation do not change. The mashbill popup's grain editor and the distillery's identifier-follows-country rule (`placeIdentifier`, `src/lib/admin/distillery-defaults.ts`) are reused as they are.

### Slice 3: the new popups

Built on `PopupShell` (`src/components/admin/popups/popup-shell.tsx`).

| Resource | Headline | Under More |
|---|---|---|
| Company | Name, Parent company (picker) | City, State, Country, Website, Notes |
| Brand | Name, Company (picker, "Add details…" opens the company popup) | Non-distiller producer, Notes |
| Store | Name, Place (city, state, country) or Online, Website | Notes |
| Cooperage | Name, Place | Notes |
| Ingredient | Name, Kind (fixed once created, as today), Family when Kind is distillate | none |

Ingredients keep their locks (`lockFor`, `src/lib/expressions/ingredient-rules.ts`): a "Fixed" or "Built-in" row cannot be renamed or deleted. The ingredients list is grouped by Kind with a Kind filter. Categories and tags keep the generic dialog.

### Slice 4: places, maps and link import

**Data.** Latitude and longitude (nullable numeric) on stores, cooperages, distilleries and companies. Cooperages gain city, state and country (they have only name and notes today). The migration is written by hand with a journal entry.

**Map component.** One client-only component (dynamic import, no server render) over MapLibre, a raster source whose tile URL comes from one setting, with the OpenStreetMap attribution. One map per page (browsers cap WebGL contexts). If the map cannot start, the page shows a short line and nothing else changes.
- **List page:** map at the top, clustered pins for rows that have coordinates, click a pin to open its entity page, and a line "N of M have a location". The table below is the full interface.
- **Entity page:** a small map of that one place, hidden when there are no coordinates.

**Link import.** A "Paste a maps link" field at the top of the store, cooperage, distillery and company popups. A server action:

| Link | Takes | Notes |
|---|---|---|
| Google (full or `maps.app.goo.gl`) | Name from the path; pin from `!3d…!4d…`, else `@lat,lng` | `@` is the view center, about 200 m off the pin in the test link. A short link is one 302 to the full URL. |
| Apple, address bar (`maps.apple.com/place?…`) | `name`, `address`, `coordinate` | Richest; no geocoder needed. |
| Apple, share button (`maps.apple/p/…`) | After one 301 to a bare `place-id` URL, the name, coordinates and address text from the page's markup (`og:title`, coordinates, JSON-LD) | If the page cannot be read: "Couldn't read this Apple link. Paste the one from your address bar instead." |
| Bing (`bing.com/maps?…`) | `q` as a suggested name (title-cased, editable); `cp` as the pin | `q` is the user's search text and `cp` the map's view center; the popup says "from the map centre, check the pin". Short `binged.it` links are untested. |

Rules: only fetch hosts on an allowlist (the Google, Apple and Bing maps domains and their short-link hosts), follow at most a few redirects and check each hop against the allowlist; reuse or extend the guarded fetch in `src/lib/remote-image.ts` (not read: unverified). With no address in the link, reverse-geocode with Nominatim (OpenStreetMap) to fill city, state and country, using a generic client name in the request and at most one request a second; if it fails, leave the place fields empty and keep the pin. Fill only empty fields (my call 5).

**Region shading (decision 9, calls 15 to 19).** A second map layer fills the shapes for state-only and country-only records, in the rust "inferred" token already used for "Undisclosed", with a count. The list gets a place-precision filter (All, City, State only, Country only, No place) so the same records can be reviewed in the table.

**Pins without a link.** Call 14: the place typed in a popup is looked up on save, and the list page has a "Pin N places without one" button. Pins from this lookup are city-level, so they are approximate; a pin from a link is exact until the place text changes.

**Privacy.** Only a coordinate or place name goes to Nominatim (on a link import, and on every popup save that changes a place). The browser loads tiles from the tile host, which therefore sees the area viewed and the visitor's IP.

## Testing

- **Unit:** the link parsers against the five real Kings County Distillery links the owner supplied (fixtures); the shared bottle-count predicate; `companyIds` and `cooperageIds` filters; the region matching table ("KY", "USA", Scotland, Jalisco, Ontario, Indiana, a Georgia that is a state and one that is a country, an unmatched "Speyside"); the build script's size budget; the field-parity check (every `ResourceForm` field of each resource is reachable in its popup, walked from `registry.ts`, in the style of the data-sheet spec's layout-parity test).
- **Playwright against a throwaway database** (CI does not run these): list name to page, pencil and Edit both open the same popup, a save round-trips, a list count equals its page, ingredients group by Kind; the map is checked through a test hook on the map object because canvas pins cannot be clicked by selector.
- A test written to pin a guard is protection only after a mutation check: remove the guard and see it fail.

## Left to the builder

Exact column sets and widths per list; the search box's look; pin and cluster colours (today's tokens); the number of redirects allowed; the Nominatim User-Agent string; the exact company-bottles query (my call 4).

## Verification status of claims about existing code

Read on 2026-12-04: `resource-view.tsx`, `resource-form.tsx`, `admin/page.tsx`, `admin/[resource]/page.tsx`, `admin-nav.tsx`, `nav.ts`, `entity-page.tsx`, `entities/queries.ts` (distillery, brand), `distilleries/[slug]/page.tsx`, `filters.ts` (keys only), `registry.ts` (columns, `uses`/`collection` for brands and distilleries, ingredient config), `ingredient-rules.ts`, `schema.ts` (stores, cooperages, ingredients, companies), the add-bottle spec section 16 and the data-sheet spec. **Not read, unverified:** `normalizeCountry` and the rest of `src/lib/places.ts`, `src/lib/remote-image.ts`, the pages for brands, mashbills, finishes, ingredients and stores (assumed to match the distillery page), `queryBottles` and `summariseBottles` internals, the cooperage and store registry configs beyond their columns, whether `companies` could be filtered through both brands and distilleries in one query.
