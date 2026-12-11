# Region Shading and the Place-Precision Filter Implementation Plan (slice 4a-2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rows with a state or a country but no city are shaded on the four maps (counts, a click lists the rows, unmatched places named), a place-precision filter reviews them in the table, and a state's country is recognised automatically.

**Architecture:** A committed, simplified Natural Earth admin-1 file (`geodata/regions/admin1.json.gz`, built by our own script) is loaded once per server process; a pure matcher resolves each row's place to a region (recognising the country from the state when none is given); the server sends the page only the regions in use; the 4a-1 map component draws them as a fill layer with a click card. Nothing about stored places changes.

**Tech Stack:** Node `fs`/`zlib` (no new dependency), MapLibre 6 (already installed), Next 16 server components, vitest, Playwright with the 4a-1 stub server.

**Spec:** `docs/superpowers/specs/2026-12-09-region-shading-design.md` (builds on `2026-12-08-maps-and-pins-design.md`, PR #500)

## Global Constraints

- No new npm dependency. The shapes are public domain (Natural Earth); no credit needed. The data file is committed, at most 2 MB gzipped (the build script fails above that); the Dockerfile copies `geodata/` into the image and the server reads `path.join(process.cwd(), "geodata/regions/admin1.json.gz")`.
- Matching never crosses countries once a country is given (`Ontario` under `USA` is unmatched). With no country, the state is looked up across all countries: one country has it, that is the country; several, the United States wins if it is one of them, otherwise ambiguous and unmatched. The stored country is never rewritten.
- A row is shaded only if it has no city and has a state or a country (precision State only or Country only); an online store and a row with no place are never shaded; a distillery whose only place is "USA" counts as No place.
- Everything shown on the page comes from the server per request, owner-scoped; the file is never sent whole to the browser.
- The map still fails soft; the table, the count line and the filter must work with the map unable to start.
- Host rules as in 4a-1: gated `tsc` with `NODE_OPTIONS=--max-old-space-size=2500`, `kill` the dev server in its own call first; scratch DB via `/tmp/cfg393/env-t2.sh` (recreate if gone: it exports `GEOCODER_URL`/`MAP_TILE_URL` pointing at the stub on 127.0.0.1:1971); restore mutated files from a saved copy, never `git checkout`. This branch is based on `main` (PR #500, which this builds on, merged on 2026-12-10).

## Review Focus

- A state with no country is recognised to the right country, and an ambiguous or unknown one is never shaded somewhere wrong. Test: matcher unit tests with a fixture and the real file (Kentucky, Ontario, Jalisco, Georgia, an ambiguous code).
- Georgia the US state and Georgia the country are never confused, with and without a country given. Test: matcher.
- "United Kingdom", "Scotland" and a council ("Moray" under Scotland) each shade the right thing; the councils merge into the four nations. Test: matcher with the real file; build script on hand-made rings.
- A distillery with only "USA", a row with a city, an online store, and a row with nothing are never shaded; the filter classes agree with that. Test: `placePrecision`, the server query, e2e.
- With the map unable to start, the filter, the count line and the unmatched line still work. Test: e2e with WebGL blocked.
- The committed file really is what the script builds and stays under the size limit; the image has it. Test: data-file test; Dockerfile line checked by reading the built stage list (a `docker build` is out of reach on this host: say so).

---

### Task 1: The build script and the data file

**Files:**
- Create: `scripts/regions/shapefile.ts`, `scripts/regions/simplify.ts`, `scripts/regions/assemble.ts`, `scripts/build-regions.ts`, `geodata/regions/admin1.json.gz`, `geodata/regions/README.md`
- Modify: `package.json` (script `regions:build`)
- Test: `scripts/regions/__tests__/shapefile.test.ts`, `simplify.test.ts`, `assemble.test.ts`, `src/lib/map/__tests__/regions-data.test.ts`

**Interfaces:**
- Produces (file format, version 1): gunzipped JSON `{ "version": 1, "countries": [{ "code": "USA", "name": "United States of America", "regions": [{ "code": "US-KY", "name": "Kentucky", "nameEn": "Kentucky", "alt": ["…"], "postal": "KY", "nation": null, "polygons": [[[lng, lat], …]] }] }] }`. `nation` is the Great Britain nation ("England", "Scotland", "Wales", "Northern Ireland") for council rows and null elsewhere; `polygons` holds outer rings only (shapefile clockwise rings), coordinates rounded to two decimals.
  `readDbf(buffer: Buffer): Array<Record<string, string>>` (NUL padding stripped), `readShp(buffer: Buffer): number[][][][]` (per record, an array of rings of `[x, y]`), `simplifyRing(ring: number[][], tolerance: number): number[][]` (Douglas-Peucker, ring stays closed), `isOuterRing(ring: number[][]): boolean` (clockwise), `buildRegionFile(rows: Array<Record<string, string>>, shapes: number[][][][], tolerance: number): RegionFile`, type `RegionFile` as above.

- [ ] **Step 1: Write the failing tests.** `shapefile.test.ts`: build a tiny DBF buffer and a tiny SHP buffer in the test (two records, one with two rings) and assert the parsed rows (NUL-padded text trimmed) and rings. `simplify.test.ts`: a ring with a nearly collinear point loses it at a tolerance above the offset and keeps it below; a tiny ring (area under the tolerance squared) is dropped by `buildRegionFile` but a region's largest ring is always kept; `isOuterRing` is true for a clockwise square and false for the reverse. `assemble.test.ts`: rows for two US states and three Great Britain councils (`geonunit` Scotland, Scotland, England) give two US regions with `nation: null` and three GBR regions with the right `nation`; `alt` splits `name_alt` on `|`; coordinates are rounded to two decimals; a hole ring (counter-clockwise) is left out.
- [ ] **Step 2: Run** `npx vitest run scripts/regions`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the three modules and `scripts/build-regions.ts` (arguments: the directory holding `ne_10m_admin_1_states_provinces.shp` and `.dbf`; tolerance 0.03; writes `geodata/regions/admin1.json.gz`; prints record count, point count and gzipped size; exits non-zero above 2 MB gzipped). Port the reading and Douglas-Peucker logic measured on 2026-12-09 (shapefile record layout: 8-byte record header, then shape type, bbox, part count, point count, parts, points; DBF header gives record count, header length and record length, then field descriptors to 0x0D). Add `"regions:build": "tsx scripts/build-regions.ts"`.
- [ ] **Step 4: Run** the unit tests. Expected: PASS.
- [ ] **Step 5: Build the real file.** In a new empty directory outside the repo: `curl -L -o ne.zip https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_1_states_provinces.zip`, `unzip` it into a subdirectory, then `npm run regions:build -- <that subdirectory>`. Expected: 4,596 records, about 175,000 points, a gzipped size near 0.85 MB (the output also holds names, so allow up to about 1.2 MB). Add `geodata/regions/README.md` (source, licence "public domain, naturalearthdata.com/about/terms-of-use", the command, tolerance).
- [ ] **Step 6: Write `regions-data.test.ts`** against the committed file: it gunzips and parses, `version` is 1, it is under 2 MB gzipped, it holds Kentucky (`US-KY`), Jalisco (`MX-JAL`), Ontario (`CA-ON`), Georgia the US state and the country Georgia's regions under different country codes, and 232 Great Britain regions with nations England 152 / Scotland 32 / Wales 22 / Northern Ireland 26. Run it. Expected: PASS. Mutation-check: drop the nation merge in `assemble.ts`, confirm the nation test fails; restore.
- [ ] **Step 7: Commit** `feat: Natural Earth admin-1 regions and the script that builds them (#393)`.

---

### Task 2: The matcher

**Files:**
- Create: `src/lib/map/regions.ts`
- Test: `src/lib/map/__tests__/regions.test.ts`, `src/lib/map/__tests__/regions-real.test.ts`

**Interfaces:**
- Consumes: the Task 1 file format; `normalizeCountry` (`src/lib/places.ts`).
- Produces: `export type RegionData`, `export function parseRegionData(buffer: Buffer): RegionData`, `export function getRegionData(): RegionData` (reads and caches `geodata/regions/admin1.json.gz`), `export type RegionHit = { key: string; label: string; polygons: number[][][] }`, `export type Match = { ok: true; hit: RegionHit } | { ok: false; reason: "unknown-country" | "unknown-state" | "ambiguous"; detail: string }`, `export function matchPlace(place: { state: string | null; country: string | null }, data: RegionData): Match`. Keys: `country:<code>` (the whole country; for "United Kingdom" the four nations together, key `country:GBR`), `nation:<England|Scotland|Wales|Northern Ireland>`, `region:<ISO 3166-2 code>`. `detail` names what could not be matched, or for ambiguous the countries it could be.

- [ ] **Step 1: Write the failing tests.** `regions.test.ts` with a small hand-made `RegionData` (two countries each with a "Georgia"-like pair, a code-only match, a postal match, an alternate-name match, a Great Britain with two councils per nation): the folded name, code ("US-KY" and "KY"), postal and alternate name each match; explicit country restricts ("Ontario" under USA is unmatched `unknown-state`); no country and a state in one country resolves to it; no country and a state in two countries resolves to the United States, and with neither being the United States is `ambiguous` with both countries named; an unknown country is `unknown-country`; no state gives the whole country; "United Kingdom" gives `country:GBR`, "Scotland" gives `nation:Scotland`, "Scotland" with state "Moray" gives that council, "United Kingdom" with state "Scotland" gives the nation; accents and case fold ("MÉXICO", "jalisco"). `regions-real.test.ts` against `getRegionData()`: Kentucky with no country is `US`, with `USA` the same hit, with `Canada` unmatched; Ontario with no country is Canada; Jalisco with no country or `Mexico`; "Georgia" with no country is the US state (`region:US-GA`), with country "Georgia" is the whole country Georgia; country "Scotland" alone is `nation:Scotland` with 32 councils' polygons; "Speyside" under Scotland is unmatched.
- [ ] **Step 2: Run** the two files. Expected: FAIL.
- [ ] **Step 3: Implement** `regions.ts`: fold = NFD, strip accents, remove dots, lower-case, single spaces. Build indexes on parse (country by folded `name` plus a short alias map for names where the app's canonical differs from Natural Earth: "usa" to USA, "czech republic" to Czechia; state keys per country from code, the part after the dash, postal, name, nameEn, each alt). `matchPlace` follows the spec's four steps; polygons for a country or nation are the concatenation of its regions' polygons, built lazily and cached.
- [ ] **Step 4: Run** the tests. Expected: PASS. Mutation-check: let an explicit country fall back to the cross-country search, confirm "Ontario under USA" fails; make the US-preference ignore the United States, confirm the Georgia/ambiguous cases fail; restore.
- [ ] **Step 5: Commit** `feat: match a place to a region, recognising the country from the state (#393)`.

---

### Task 3: Place precision and the filter

**Files:**
- Create: `src/lib/map/precision.ts`, `src/components/admin/place-filter.tsx`
- Modify: `src/components/admin/resource-view.tsx`
- Test: `src/lib/map/__tests__/precision.test.ts`, `e2e/configuration-regions.spec.ts` (new)

**Interfaces:**
- Produces: `export type Precision = "city" | "state" | "country" | "none"`, `export function placePrecision(place: { city: string | null; state: string | null; country: string | null }, options: { resource: string; online?: boolean }): Precision`; `PlaceFilter(props: { value: Precision | "all"; counts: Record<Precision | "all", number>; onChange: (next: Precision | "all") => void }): JSX.Element` (a group of buttons "All", "City", "State only", "Country only", "No place", each with its count, `aria-pressed`).

- [ ] **Step 1: Write the failing tests.** `placePrecision`: a city gives "city" whatever else is set; no city with a state gives "state" even with no country; no city or state with a country gives "country"; a distillery whose only place is "USA" (any case/alias, via `normalizeCountry`) gives "none" while a store's "USA" gives "country"; an online store gives "none" even with a place; nothing gives "none"; whitespace-only values count as empty. e2e (`configuration-regions.spec.ts`, serial, `resetDatabase`, `assertThrowawayDatabase`, starts the stub like `configuration-maps.spec.ts`): seed stores through SQL (one with a city, one with only a state, one with only a country, one with nothing, one online with a place); `/admin/stores` shows the filter with counts read from the database; clicking "State only" leaves exactly that row; "No place" leaves the empty one and the online one; "All" restores; the search box still narrows within a chosen class.
- [ ] **Step 2: Run** the unit test. Expected: FAIL.
- [ ] **Step 3: Implement** `precision.ts` and `PlaceFilter`; in `resource-view.tsx` add the filter for the four pinnable resources (`isPinnable(resourceKey)`), classifying each row from `row.values` (`city`, `state`, `country`, `isOnline`); apply it with the search the same way (rows are first filtered by class, then by the query); keep the filter state in the component, like the search box.
- [ ] **Step 4: Run** the unit test and the e2e (start the scratch server). Expected: PASS. Mutation-check: classify an online store by its place, confirm the "No place" count assertion fails; restore.
- [ ] **Step 5: Commit** `feat: filter the four lists by how precise a place is (#393)`.

---

### Task 4: Regions for a page: the query, the label point and the line

**Files:**
- Create: `src/lib/map/place-regions.ts`, `src/lib/map/label-point.ts`
- Modify: `src/lib/map/points.ts` (`placeCounts` gains the shaded count), `src/components/map/place-map-section.tsx`
- Test: `src/lib/map/__tests__/label-point.test.ts`, `src/lib/map/__tests__/place-regions.test.ts`, `src/lib/map/__tests__/place-regions.integration.test.ts`, `src/components/map/__tests__/place-map-section.test.ts`

**Interfaces:**
- Consumes: `matchPlace`, `getRegionData`, `placePrecision`, `PinnableResource`.
- Produces: `export function labelPoint(polygons: number[][][]): [number, number]` (a point inside the largest polygon: the middle of the widest interior stretch along the latitude through the bounding box's centre; never outside). `export type RegionShape = { key: string; label: string; count: number; polygons: number[][][]; labelPoint: [number, number]; records: Array<{ id: number; name: string; href: string }> }`, `export type Unmatched = { id: number; name: string; href: string; place: string; reason: string }`, `export function groupRegions(rows: PlaceRow[], resource: PinnableResource, data: RegionData): { regions: RegionShape[]; unmatched: Unmatched[]; shadedRows: number }` (pure; `PlaceRow = { id: number; name: string; slug: string; city: string | null; state: string | null; country: string | null; isOnline?: boolean }`), `export async function getPlaceRegions(resource: PinnableResource, ownerId: number): Promise<{ regions: RegionShape[]; unmatched: Unmatched[]; shadedRows: number }>` (owner-scoped, reads rows with no city, runs `groupRegions` with `getRegionData()`), and `placeCounts` returns `{ total, pinned, pinnable, shaded }`.

- [ ] **Step 1: Write the failing tests.** `label-point`: a C-shaped polygon whose bounding-box centre lies outside it gets a point inside (checked by an even-odd test in the test); a square gets near its centre; a multi-polygon uses its largest part. `groupRegions` with a fixture: two rows in "Kentucky" give one region with count 2 and both records; a country-only row gives `country:` region; "Scotland" and "United Kingdom" rows give two separate regions with their own counts; a row with a city, an online store, a row with nothing and a distillery with only "USA" are skipped; an unknown state is listed as unmatched with a readable reason ("Couldn't match "Speyside"", "could be Canada or Australia: add the country"). Integration: `getPlaceRegions("stores", owner)` against seeded rows returns the same and never another account's rows. Section unit test: with regions the map is rendered even with no pins; the line says `${pinned + shadedRows} of ${total} have a location`; the unmatched line lists names as links; neither when empty.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the pure grouping first, then the query (a `SELECT id, name, slug, city, state, country` plus `is_online` for stores, owner-scoped, `WHERE city IS NULL`), `labelPoint`, the `placeCounts` addition (shaded = rows with no city that `placePrecision` classes as state or country, counted in the query by the same rule: do it in TypeScript over the same rows rather than in SQL, so the rule exists once), and the section changes (pass `regions` to the map component in Task 5; here render the unmatched line and the new count).
- [ ] **Step 4: Run** the tests. Expected: PASS. Mutation-check: skip the distillery "USA" rule and confirm the skip test fails; let `groupRegions` merge "Scotland" into the United Kingdom's count and confirm the overlap test fails; restore.
- [ ] **Step 5: Commit** `feat: the regions a list page shades, and the places it could not match (#393)`.

---

### Task 5: Drawing regions, the card, and the entity page

**Files:**
- Modify: `src/components/map/place-map.tsx`, `src/components/map/place-map-lazy.tsx` (props pass through), `src/components/map/place-map-section.tsx`, `src/components/map/entity-place-map.tsx`
- Create: `src/components/map/region-card.tsx`
- Test: `e2e/configuration-regions.spec.ts`, `src/components/map/__tests__/entity-place-map.test.ts`

**Interfaces:**
- Consumes: `RegionShape`, `getPlaceRegions`, the 4a-1 `PlaceMap`.
- Produces: `PlaceMap` gains `regions?: RegionShape[]`; `window.__placeMap` becomes `{ ready, pins, regions, failed }`; the container has `data-region-count`. `RegionCard(props: { region: RegionShape; onClose: () => void }): JSX.Element` (heading, count, links to the records, a close button, Escape closes). `EntityPlaceMap` shows the row's pin if it has one, else its matched region (one shape), else nothing.

- [ ] **Step 1: Write the failing tests.** e2e (same spec file, stub started in `beforeAll`; seed stores through SQL): one store with state "Kentucky" and no country, one "ontario", one with country "Scotland" only, one with state "Speyside" and country "Scotland", two stores in Kentucky, an online store, a store with a city; `/admin/stores` has the map container with `data-region-count` equal to the distinct regions (Kentucky, Ontario, Scotland: 3), `window.__placeMap.regions` equal to it, the line `${pinned + shaded} of ${total} have a location`, the unmatched line naming the Speyside store; the Kentucky region's card (opened through the test hook `window.__placeMap.openRegion("region:US-KY")`, since canvas shapes cannot be clicked by selector) lists both Kentucky stores as links and closes with Escape; an entity page of a Kentucky-only store shows a map with `data-region-count="1"`, and a store with nothing shows none; with WebGL blocked the filter, the count line and the unmatched line are still present and the fallback line shows. Unit: `EntityPlaceMap` prefers a pin over a region and renders nothing for an unmatched place.
- [ ] **Step 2: Run** the e2e (scratch server up). Expected: FAIL.
- [ ] **Step 3: Implement.** In `place-map.tsx`, add a GeoJSON `regions` source (MultiPolygon features with `key`, from each shape's polygons as `[ring]` pairs) and two layers under the pins: a fill in `#b0410f` at 0.35 opacity and a line in the same colour; one count marker per region at its `labelPoint` (same HTML-marker approach as clusters, text from `textContent`); extend `fitBounds` over regions and pins together; clicking the fill sets the selected region key, which `PlaceMap` renders as a `RegionCard` below the map; expose `window.__placeMap.openRegion(key)` for tests. The section passes `regions`; `EntityPlaceMap` fetches the pin first and the single region second (`getPlaceRegions` for one row: reuse `groupRegions` on that row).
- [ ] **Step 4: Browser-check the real map before accepting:** run the e2e on the lean Chromium; confirm regions draw (a screenshot of a shaded Kentucky and Scotland, reviewed by eye) and that `window.__placeMap.ready` becomes true. If WebGL is unavailable there, rerun that one spec with the full Chromium. Expected: PASS.
- [ ] **Step 5: Mutation-check:** stop passing `regions` to the map, confirm the region-count assertions fail; make the card list every region's rows, confirm the card test fails; restore. Gated `tsc` and eslint.
- [ ] **Step 6: Commit** `feat: shade the regions on the lists and entity pages (#393)`.

---

### Task 6: The image, whole-slice checks and docs

**Files:** Modify `Dockerfile`, `docs/superpowers/specs/2026-12-04-configuration-data-sheet-design.md` (mark 4a-2 built).

- [ ] **Step 1: Dockerfile.** Add `COPY --from=builder /app/geodata ./geodata` beside the `drizzle` copy (the runner stage's working directory is `/app`, where `process.cwd()` resolves `geodata/regions/admin1.json.gz`). Read the whole Dockerfile and confirm the builder stage has `geodata/` (`COPY . .`) and `.dockerignore` does not exclude it (it excludes `data`, which is why the directory is `geodata/`); if Docker cannot build here (this host), say so in the ledger and the PR.
- [ ] **Step 2: Whole-slice checks.** Gated `tsc`; `npx vitest run src scripts`; eslint on changed files; the database-backed suites (`src/lib/map`, `src/lib/admin`) against the scratch DB; every e2e spec the branch touched plus `configuration-maps`, `configuration-entity-popups`, `configuration-popup-edit`, `configuration-entities`, `admin`, `entities`. Expected: no new failures (the bottles-list click tests are intermittent; the `missing-reference` housekeeping suite fails on `main` since #499).
- [ ] **Step 3:** Add the doc line (4a-2 built; 4b not started); commit `docs: slice 4a-2 built (#393)`.
- [ ] **Step 4:** Fresh read-only review of the branch from its base (Sonnet or Codex), the plan's Review Focus verbatim.
