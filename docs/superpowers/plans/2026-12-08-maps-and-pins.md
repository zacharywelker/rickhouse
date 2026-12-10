# Pins and Maps Implementation Plan (slice 4a-1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stores, cooperages, distilleries and companies get pins (an automatic lookup when a place is saved from the admin UI, and a "Pin N places" button), a clustered map on each list page and a small map on each entity page; cooperages gain a place.

**Architecture:** Latitude and longitude are server-managed columns: a save that changes a row's place clears them and schedules a Nominatim lookup with `after()`; one conditional `UPDATE` stores the result. A client-only MapLibre component renders points the server passes in. Settings (`MAP_TILE_URL`, `GEOCODING`, …) are the privacy off-switches.

**Tech Stack:** Next.js 16.4 (`after` from `next/server`), Drizzle + hand-written SQL migration, `maplibre-gl` (new), vitest, Playwright with a stub geocoder/tile server.

**Spec:** `docs/superpowers/specs/2026-12-08-maps-and-pins-design.md`

## Global Constraints

- Latitude/longitude are never read from a submitted form and never carried by `editFormData`; they are not part of `AdminRow.values`.
- A place change = the normalised (`normalizeLocation`) city, state or country differs, compared exactly and null-safely. A change clears the coordinates. Only a save through `saveResourceAction`/`saveEntityEditAction` schedules a lookup, only with a city, never for an online store.
- The lookup never delays or fails a save, never throws, sends a generic `User-Agent`, waits at least 1.1 s between requests (single process), times out at 5 s, and stores a result only if the row's place is unchanged and it still has no coordinates (one conditional `UPDATE`).
- An empty `MAP_TILE_URL` hides every map; `GEOCODING=false` stops every lookup and hides the button. The map failing to start shows one line and nothing else changes.
- Migrations are hand-written SQL plus a journal entry plus a `drizzle/rollback/*_down.sql` (memory: `migrations-by-hand`); next number is `0064`.
- Host rules: no `tsc` with a dev server up; `kill` the server in its own call first; `NODE_OPTIONS=--max-old-space-size=2500` and the memory gate in the same command; browser runs on the scratch DB (`/tmp/cfg393/env-t2.sh`, now also exporting `GEOCODER_URL=http://127.0.0.1:1971` and `MAP_TILE_URL=http://127.0.0.1:1971/tiles/{z}/{x}/{y}.png`).

## Review Focus

- Changing a row's city (or state, or country) clears its old pin even when no lookup follows (the bulk editor never reaches it, `undisclosed.ts` does). Test: unit `placeChange`, integration on `save`, and `undisclosed`.
- A slow or missing geocoder never fails or slows the save, and a stale lookup result never overwrites a newer place. Test: `pinRow` with a place changed in between.
- An online store keeps no pin, and turning Online on clears an existing one. Test: store `save` and e2e.
- "Pin N places" does not loop forever on a place that never resolves, and stays under one request a second. Test: unit with `skipIds` and a fake clock; e2e with a stub miss.
- With the map unable to start (no WebGL, tiles blocked), the page still renders its table, line and button. Test: e2e with a failing tile URL; component fallback.
- `GEOCODING=false` and an empty `MAP_TILE_URL` really send nothing. Test: unit on settings; e2e asserting the stub saw no request.

---

### Task 1: Migration 0064, cooperage place, settings

**Files:**
- Create: `drizzle/0064_place_coordinates.sql`, `drizzle/rollback/0064_place_coordinates_down.sql`, `src/lib/map/settings.ts`
- Modify: `drizzle/meta/_journal.json`, `src/db/schema.ts` (the four tables), `src/lib/env.ts`, `.env.example`, `docker-compose.yml`, `src/lib/admin/schemas.ts` (`cooperageSchema` + `placeFields`), `src/lib/admin/registry.ts` (cooperages: fields, list, save), `src/components/admin/popups/cooperage-dialog.tsx`
- Test: `src/lib/map/__tests__/settings.test.ts`, `src/lib/admin/__tests__/cooperage-place.integration.test.ts`, `e2e/configuration-maps.spec.ts` (new)

**Interfaces:**
- Produces: columns `latitude`/`longitude` (`doublePrecision`, nullable) on `stores`, `cooperages`, `distilleries`, `companies`; `cooperages.city/state/country` (`text`, nullable). Setting names `MAP_TILE_URL`, `MAP_ATTRIBUTION`, `GEOCODING`, `GEOCODER_URL`, `GEOCODER_USER_AGENT`.
  `export function getMapSettings(): { tileUrl: string | null; attribution: string; geocoding: boolean; geocoderUrl: string; userAgent: string }` (`tileUrl` is null when the setting is empty). `export type PinnableResource = "stores" | "cooperages" | "distilleries" | "companies"` and `export const PINNABLE: readonly PinnableResource[]`, both in `src/lib/map/pinnable.ts`.

- [ ] **Step 1: Write the failing tests.** `settings.test.ts`: defaults (OSM tile URL, attribution "© OpenStreetMap contributors", geocoding true, Nominatim host, user agent "Rickhouse (self-hosted)"); empty `MAP_TILE_URL` gives `tileUrl: null`; `GEOCODING=false` gives `geocoding: false` (pass an env record to a pure `readMapSettings(env)` that `getMapSettings` wraps). Integration test (opt-in like the other `*.integration.test.ts`): after migrating the scratch DB, the four tables have the columns, a latitude of 91 and a row with only one of the two coordinates are rejected, and a cooperage saved through `RESOURCES.cooperages.save` with city/state/country stores the normalised place. e2e: in `/admin/cooperages` the "Add cooperage" popup's More has "Place" and a saved place shows in the list's Location column and reads back through "All fields".
- [ ] **Step 2: Run** `npx vitest run src/lib/map` (and the integration test against the scratch DB); the e2e is written but run in Step 5. Expected: FAIL.
- [ ] **Step 3: Implement.** SQL: `ALTER TABLE … ADD COLUMN latitude double precision, ADD COLUMN longitude double precision` on the four tables, `CHECK (latitude BETWEEN -90 AND 90)`, `CHECK (longitude BETWEEN -180 AND 180)`, `CHECK ((latitude IS NULL) = (longitude IS NULL))` each named `<table>_…_check`, and `ALTER TABLE cooperages ADD COLUMN city text, state text, country text`; the rollback drops them; add the journal entry (idx 63, tag `0064_place_coordinates`, `when` after 0062's). Mirror the columns in `schema.ts`. `readMapSettings(env)` in `settings.ts` with the defaults above; extend `envSchema` in `env.ts` (`MAP_TILE_URL` uses `z.string().default(OSM)` so an empty string stays empty; in `docker-compose.yml` write `${MAP_TILE_URL-https://tile.openstreetmap.org/{z}/{x}/{y}.png}` with a dash, not `:-`, so "set but empty" survives) and document all five in `.env.example` including the privacy note. Cooperages: `cooperageSchema` takes `...placeFields`; the registry's cooperages `fields` gain `...placeFields()`, `list` selects and shows `where` (a Location column via `formatPlace`) and `values` city/state/country, `save` spreads `normalizeLocation(input)`. In `cooperage-dialog.tsx` add a "Place" link under More that reveals `PlaceFields` (opened when the loaded row has a place), and send `city`/`state`/`country` in both the add form and `editFormData`.
- [ ] **Step 4: Run** the migration on the scratch DB (`npm run db:migrate` through `/tmp/cfg393/env-t2.sh`), then the unit and integration tests. Expected: PASS. Mutation-check: drop the `CHECK ((latitude IS NULL) = (longitude IS NULL))` and confirm the half-pair assertion fails; restore.
- [ ] **Step 5:** Gated `tsc`; start the scratch server; run `e2e/configuration-maps.spec.ts` (cooperage place test) and `configuration-entity-popups.spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: coordinates on four tables, cooperage place, map settings (#393)`.

---

### Task 2: The place-change rule and clearing coordinates

**Files:**
- Create: `src/lib/map/place-change.ts`
- Modify: `src/lib/admin/registry.ts` (`SaveOutcome`; saves of stores, cooperages, distilleries, companies), `src/lib/expressions/undisclosed.ts`
- Test: `src/lib/map/__tests__/place-change.test.ts`, `src/lib/admin/__tests__/pin-clearing.integration.test.ts`

**Interfaces:**
- Consumes: `Location` from `@/lib/places`.
- Produces: `export function placeChange(before: Location | null, after: Location, options?: { online?: boolean }): { clear: boolean; lookup: boolean }` — `clear` is true when `before` is non-null and any of city/state/country differs (null-safe, exact), or `online` is true; `lookup` is true when `online` is not true, `after.city !== null`, and (`before` is null or the place differs). `export type PinRequest = Location & { city: string }`. `SaveOutcome` success becomes `{ ok: true; id: number; pin?: PinRequest }`.

- [ ] **Step 1: Write the failing tests.** `placeChange`: unchanged place gives `{clear:false, lookup:false}`; new row with a city `{false,true}`; new row without a city `{false,false}`; city changed `{true,true}`; city removed `{true,false}`; only state changed with a city present `{true,true}`; case/whitespace-only difference is not a change when both sides are already normalised; online with a stored place `{clear:true, lookup:false}`. Integration (scratch DB): saving a store with a different city nulls its coordinates and returns `pin`; saving it unchanged leaves them; a distillery made undisclosed through `undisclosed.ts` for an existing same-name row with coordinates ends with null coordinates.
- [ ] **Step 2: Run** `npx vitest run src/lib/map/__tests__/place-change.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `placeChange` and `PinRequest`. In each of the four `save` functions: when `id !== null`, read the row's current `city/state/country` (scoped by owner) before the update, call `placeChange(before, nextPlace, { online })` (online only for stores, from `input.isOnline`), include `latitude: null, longitude: null` in the update's `set` when `clear`, and return `pin` (the next place, typed `PinRequest`) when `lookup`; on insert call it with `before = null`. In `undisclosed.ts`'s same-name update add `latitude: null, longitude: null`.
- [ ] **Step 4: Run** the unit and integration tests. Expected: PASS. Mutation-check: make `placeChange` ignore `state`, confirm the state-only case fails; make a store's save skip the clear when `online`, confirm the online case fails; restore.
- [ ] **Step 5: Commit** `feat: a pin is cleared when its place changes (#393)`.

---

### Task 3: The geocoder and the pin write

**Files:**
- Create: `src/lib/geocode.ts`, `src/lib/map/pin.ts`
- Test: `src/lib/__tests__/geocode.test.ts`, `src/lib/map/__tests__/pin.integration.test.ts`

**Interfaces:**
- Consumes: `getMapSettings()`, `PinRequest`, `PinnableResource`.
- Produces: `export async function geocodePlace(place: PinRequest, options?: { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => number; settings?: ReturnType<typeof getMapSettings> }): Promise<{ lat: number; lng: number } | null>` (never throws; returns null when `geocoding` is off). `export async function pinRow(resource: PinnableResource, id: number, ownerId: number, place: PinRequest, deps?: { geocode?: typeof geocodePlace }): Promise<boolean>` — true when coordinates were stored.

- [ ] **Step 1: Write the failing tests.** `geocodePlace` with a fake `fetchImpl`: builds `…/search?format=jsonv2&limit=1&city=…&state=…&country=…` (omitting null parts) with the settings' `User-Agent` header; returns the first result's `lat`/`lon` as numbers; null on an empty array, a non-200, malformed JSON, a thrown fetch, a timeout (fake never-resolving fetch with the 5 s timeout driven by an injected timer), and out-of-range numbers; sends nothing and returns null when `geocoding` is false; two calls are at least 1100 ms apart (fake `now`/`sleep`). `pinRow` integration: stores the point when the row still has the looked-up place and no coordinates; stores nothing when the place changed in between, when coordinates already exist, when the owner differs, or when the geocoder returns null.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** both. `geocodePlace` uses `AbortSignal.timeout(5000)`, a module-level `lastRequestAt` and `await sleep(…)` to space calls, a generic `User-Agent` only. `pinRow` runs one `UPDATE <table> SET latitude=…, longitude=… WHERE id=$id AND owner_id=$owner AND latitude IS NULL AND city IS NOT DISTINCT FROM $city AND state IS NOT DISTINCT FROM $state AND country IS NOT DISTINCT FROM $country` (Drizzle `sql`), dispatching on a `Record<PinnableResource, table>`; catch everything and return false.
- [ ] **Step 4: Run** the tests. Expected: PASS. Mutation-check: remove the `latitude IS NULL` guard and the stale-place guard separately, confirm the matching `pinRow` tests fail; remove the spacing and confirm the spacing test fails; restore.
- [ ] **Step 5: Commit** `feat: Nominatim geocoder and the conditional pin write (#393)`.

---

### Task 4: Automatic pin after a UI save, with the stub server for tests

**Files:**
- Create: `e2e/support/stub-geo.ts`
- Modify: `src/app/(app)/admin/actions.ts` (`saveResourceAction`)
- Test: `e2e/configuration-maps.spec.ts`, `src/app/(app)/admin/__tests__/save-pin.test.ts`

**Interfaces:**
- Consumes: `SaveOutcome.pin`, `pinRow`, `getMapSettings`.
- Produces: `startStubGeo(port: number): Promise<{ close(): Promise<void>; searches: string[]; tiles: number }>` serving `GET /search` (answers by `city`: "Louisville" `[{"lat":"38.2527","lon":"-85.7585"}]`, "Lexington" `[{"lat":"38.0406","lon":"-84.5037"}]`, any other `[]`, and records the query string in `searches`) and `GET /tiles/:z/:x/:y.png` (a valid 1×1 PNG, counting hits).

- [ ] **Step 1: Write the failing tests.** Unit (`save-pin.test.ts`, mocking `next/server`'s `after` to collect callbacks and the registry's save): a successful save whose outcome has `pin` schedules exactly one callback that calls `pinRow(resource, id, user.id, pin)`; no `pin` or `GEOCODING=false` schedules none; a failed save schedules none. e2e (`configuration-maps.spec.ts`, spec starts `startStubGeo(1971)` in `beforeAll`, `assertThrowawayDatabase`, serial): add a store "Pin Test Store" in Louisville through the popup, then `expect.poll` the database (via `postgres`, as `configuration-entity-popups.spec.ts` does) until `latitude` is set; edit its city to Lexington and see the pin move; edit it to an unknown city and see the coordinates null and stay null (a miss); switch it to Online and see them cleared.
- [ ] **Step 2: Run** the unit test. Expected: FAIL.
- [ ] **Step 3: Implement** in `saveResourceAction`: after a successful `config.save` that returns `pin`, `if (getMapSettings().geocoding) after(() => { void pinRow(key, outcome.id, user.id, outcome.pin); })` (import `after` from `next/server`; `key` is already checked against the registry and is one of `PINNABLE` when `pin` is present). Add `stub-geo.ts`.
- [ ] **Step 4: First check that `after()` runs from a server action here:** start the scratch server with the stub settings and run the e2e store test; if the pin never appears, fall back to calling `pinRow` unawaited (`void pinRow(...)`) inside the action and record the ruling. Expected: PASS either way.
- [ ] **Step 5: Mutation-check:** make `saveResourceAction` ignore `pin`, confirm the pin never appears; restore. Commit `feat: pin a place after a UI save (#393)`.

---

### Task 5: Points, the map component, and the two placements

**Files:**
- Create: `src/lib/map/points.ts`, `src/components/map/place-map.tsx`, `src/components/map/place-map-lazy.tsx`, `src/components/map/place-map-section.tsx`
- Modify: `package.json`/lockfile (`npm install maplibre-gl`), `src/app/(app)/admin/[resource]/page.tsx`, the four entity pages (`stores/[slug]`, `cooperages/[slug]`, `distilleries/[slug]`, `companies/[slug]` `page.tsx`)
- Test: `src/lib/map/__tests__/points.integration.test.ts`, `src/lib/map/__tests__/geojson.test.ts`, `e2e/configuration-maps.spec.ts`

**Interfaces:**
- Produces: `export type PlacePoint = { id: number; name: string; href: string; lat: number; lng: number }`; `getPlacePoints(resource: PinnableResource, ownerId: number): Promise<PlacePoint[]>`; `getPlacePoint(resource: PinnableResource, id: number, ownerId: number): Promise<PlacePoint | null>`; `placeCounts(resource: PinnableResource, ownerId: number): Promise<{ total: number; pinned: number; pinnable: number }>` (total excludes online stores; pinnable = has a city, no coordinates, not an online store). `export function toGeoJSON(points: PlacePoint[]): GeoJSON.FeatureCollection`. `PlaceMap(props: { points: PlacePoint[]; tileUrl: string; attribution: string; single?: boolean; height?: number }): JSX.Element` (client only). Server components `PlaceMapSection({ resource }: { resource: PinnableResource })` and `EntityPlaceMap({ resource, id }: { resource: PinnableResource; id: number })`. The map's container carries `data-pin-count`; it sets `window.__placeMap = { ready: boolean; pins: number; failed: boolean }`.

- [ ] **Step 1: Write the failing tests.** `toGeoJSON` (one feature per point, `[lng, lat]` order, `id`/`name`/`href` properties); integration for the three queries (account scoping, online stores excluded from `total`, a pinned row counted in `pinned` and not `pinnable`); e2e: with two pinned stores the store list page shows a map container with `data-pin-count="2"`, the line "2 of N have a location", and an entity page of a pinned store shows a map with `data-pin-count="1"` while an unpinned one shows none; with `MAP_TILE_URL` empty (a second scratch server, or a unit test of `PlaceMapSection` returning null) no map renders and the stub saw no tile request.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `npm install maplibre-gl` (record its version); `import "maplibre-gl/dist/maplibre-gl.css"` in `place-map.tsx`. The map: raster source from `tileUrl` with `attribution`; clustered GeoJSON source (`cluster: true`, `clusterRadius` 50, `clusterMaxZoom` 14); a circle layer for clusters and for single pins in today's tokens; cluster counts as HTML `maplibregl.Marker`s refreshed on `render`/`idle`; click a cluster → `getClusterExpansionZoom` then `easeTo`; click a pin → `router.push(href)`; `fitBounds` to the points (a single point: `zoom` 12); try/catch around construction and a `map.on("error")` for a failed start → render the one-line fallback and set `failed: true`. `place-map-lazy.tsx` is `dynamic(() => import("./place-map"), { ssr: false })`. `PlaceMapSection` (server): `getMapSettings()`, return null if `tileUrl` is null; query points and counts; render the map only when `pinned > 0`, the line "N of M have a location" always, and (Task 6) the button. `EntityPlaceMap`: null unless `getPlacePoint` finds one. The list page renders `<PlaceMapSection>` above `ResourceView` for the four resources; each entity page puts `<EntityPlaceMap>` in `extra` (companies already has `extra`: add it beside).
- [ ] **Step 4: Browser-check the real map before accepting:** run the e2e with the stub tile server; confirm `window.__placeMap.ready` becomes true. **If the lean headless Chromium has no WebGL, `failed` will be true:** then relaunch that one spec with the full Chromium (unset `E2E_CHROMIUM_PATH`) and keep the `data-pin-count` assertions as the always-on checks. Expected: PASS.
- [ ] **Step 5: Mutation-check:** return rows with `latitude IS NULL` from `getPlacePoints` and confirm the count test fails; restore. Gated `tsc` and eslint. Commit `feat: pins on the list and entity pages (#393)`.

---

### Task 6: "Pin N places"

**Files:**
- Create: `src/components/map/pin-missing-button.tsx`
- Modify: `src/app/(app)/admin/actions.ts` (`pinMissingAction`), `src/components/map/place-map-section.tsx`
- Test: `src/app/(app)/admin/__tests__/pin-missing.test.ts`, `e2e/configuration-maps.spec.ts`

**Interfaces:**
- Consumes: `pinRow`, `geocodePlace`, `placeCounts`.
- Produces: `export async function pinMissingAction(resource: string, skipIds: number[]): Promise<{ ok: true; pinned: number; missed: number[]; remaining: number } | { ok: false; error: string }>` — signed-in account only, resource must be in `PINNABLE`, `GEOCODING` on, at most `PIN_BATCH = 10` rows with a city, no coordinates, not an online store and not in `skipIds`, looked up one after another through the geocoder's spacing. `PinMissingButton({ resource, count }: { resource: PinnableResource; count: number })` loops the action, carrying `skipIds`, shows "Pinning 10 of 23…", and calls `router.refresh()` at the end.

- [ ] **Step 1: Write the failing tests.** Unit (fake geocoder and rows): a batch handles at most 10, returns the ids that missed and the rows still left, never revisits `skipIds`, refuses a non-pinnable resource and another account's rows, and returns `{ok:false}` when `GEOCODING` is off. e2e: seed three stores with a city and no pin (through the database), one in a city the stub does not know; the list page shows "Pin 3 places"; clicking it pins two, leaves the unknown one, ends with the line "2 of … have a location" updated, and the stub saw exactly three searches (no retry of the miss).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the action (reuse the pinnable-row query from `placeCounts`; call `geocodePlace` then the same conditional write as `pinRow`, so one write path) and the button; show it only when `pinnable > 0` and `GEOCODING` is on.
- [ ] **Step 4: Run** tests. Expected: PASS. Mutation-check: ignore `skipIds` and confirm the "no retry" assertion fails; restore. Commit `feat: Pin N places button (#393)`.

---

### Task 7: Whole-slice checks and docs

**Files:** Modify `docs/superpowers/specs/2026-12-04-configuration-data-sheet-design.md` (mark 4a-1 built).

- [ ] **Step 1:** Gated `tsc`; `npx vitest run src`; `eslint` on changed files; the integration tests against the scratch DB; every e2e spec the branch touched plus `configuration-entity-popups`, `configuration-popup-edit`, `configuration-entities`, `admin`, `entities`. Expected: no new failures (the intermittent bottles-list clicks pass alone).
- [ ] **Step 2:** Add the doc line (4a-1 built; 4a-2 and 4b not started); commit `docs: slice 4a-1 built (#393)`.
- [ ] **Step 3:** Fresh read-only review of the branch from `origin/main` (Sonnet or Codex), the plan's Review Focus verbatim.
