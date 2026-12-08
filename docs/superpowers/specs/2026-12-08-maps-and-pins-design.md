# Pins and maps for stores, cooperages, distilleries and companies (#393, slice 4a-1)

Parent: `2026-12-04-configuration-data-sheet-design.md` (slice 4, calls 1, 3, 6, 10, 13, 14). Slice 4a is split by the owner (2026-12-08): **4a-1 is this document** (data, geocoder, pins, the two map placements); **4a-2** (region shading, place-precision filter) and **4b** (map-link import) follow separately.

## Intent and why

The owner wants configuration to double as a way to look around: see where the stores, cooperages, distilleries and companies are, and open one from the map. The map is supplementary (the table stays the full interface), clustering is wanted, and the place the owner types should become a pin without extra work.

## Goals, non-goals, anti-goals

- Goals: a pin for any row with a city; a map of pins at the top of each of the four list pages and a small map on each entity page; an automatic lookup when a place is saved from the UI; a "Pin N places" button for the rest; cooperages gain city, state and country.
- Non-goals: shapes for state-only or country-only records and the precision filter (4a-2); pasting a maps link (4b); a hosted tile service.
- Anti-goals: a pin that no longer matches its place; a save that is slowed or failed by the geocoder; a map error that breaks a page; place text sent anywhere the owner cannot switch off.

## Approaches

- **A. Look up after the response (chosen by the owner, 2026-12-08).** The save returns at once; `after()` (`next/server`, Next 16.4: runs after the response finishes, even on error or redirect) does the lookup and writes the pin. Never delays or fails a save; a miss leaves the pin empty.
- B. Look up inside the save with a 2-second timeout: the pin is there when the popup closes, but a slow geocoder slows every save. Rejected.
- C. Only the "Pin N places" button: simplest, least data sent, but a click per new record. Rejected (the owner's call 14).
- Map library: MapLibre GL JS (design call 1). Cluster counts are drawn as small HTML markers, because count labels in the map itself need a glyph font server (another third-party host).

## Design

**Data** (migration `0063`, hand-written SQL plus journal entry, as in `migrations-by-hand`). On `stores`, `cooperages`, `distilleries`, `companies`: `latitude double precision`, `longitude double precision`, both nullable, check constraints for range (-90..90, -180..180) and for both-or-neither. On `cooperages`: `city`, `state`, `country` text, nullable. No backfill.

**A pin belongs to its place.** Latitude and longitude are managed by the server and are never read from a submitted form. When a save changes a row's city, state or country, the save clears the row's coordinates; when a row is created or changed to have a city, and the save came from the admin UI, a lookup is scheduled. If the place is unchanged, the coordinates are untouched. This is implemented once, where all four resources' `save` already normalise the place (`normalizeLocation`, `src/lib/places.ts`), and reported back to `saveResourceAction` (`src/app/(app)/admin/actions.ts`), which calls `after()`. Only the admin UI reaches `saveResourceAction` and `saveEntityEditAction` (verified 2026-12-08: callers are `resource-form.tsx`, the popups, `entity-dialog.tsx`); no other path changes the place of an existing row except `src/lib/expressions/undisclosed.ts` (it turns a same-name distillery into an undisclosed one and rewrites its place), which must clear the coordinates in the same update. The paths that only insert rows (the bulk editor's `reference-rows.ts`, the CSV import's `transfer.ts`, the quick-create in `lookups.ts`) make unpinned rows, which the button picks up; the housekeeping merge changes only links. "All fields" (the generic form) is also the UI and does look up.

**Geocoder** (`src/lib/geocode.ts`): `geocodePlace({ city, state, country })` returns `{ lat, lng } | null` and never throws. It runs only with a city (a country alone gives no pin; a store with Online on has no pin), calls Nominatim's structured search (`city`, `state`, `country`, `format=jsonv2`, `limit=1`) at the host from a setting, with a generic `User-Agent` from a setting, a 5-second timeout and range-checked numbers. A process-wide throttle spaces requests at least 1.1 seconds apart (Nominatim's one-a-second limit). The result is stored only if the row's place still equals what was looked up and the row has no coordinates yet (a later edit wins).

**"Pin N places"** (`pinMissingAction(resource, skipIds)`): looks up up to 10 of the signed-in account's rows that have a city and no coordinates (not an online store, not in `skipIds`), one at a time through the throttle, and returns `{ pinned, missed, remaining }`. The button calls it repeatedly, carrying the ids that missed so a miss is not retried forever, and shows progress. N counts rows with a city and no coordinates.

**Map component** (`src/components/map/place-map.tsx`, client only, loaded with `next/dynamic` and `ssr: false`). Props: `points` (`{ id, name, href, lat, lng }[]`), `tileUrl`, `attribution`, and `single` for the entity page. A raster source from `tileUrl`, a clustered GeoJSON source of the points, circle layers in today's tokens, cluster counts as HTML markers, a click on a cluster zooms to it, a click on a pin opens its `href`, the view fits the points. One map per page. If the map cannot start (no WebGL, a script error), the area shows one line ("The map couldn't start. The table below has everything.") and the page is otherwise unchanged. It exposes `window.__placeMap = { ready, pins, clusters }` for tests, because canvas pins cannot be clicked by selector.

**Where it appears.**
- The four list pages (`src/app/(app)/admin/[resource]/page.tsx`) show, above the table: the map (only when at least one row has a pin), the line "N of M have a location", and "Pin N places" when N > 0 and lookups are on. M is the account's rows (not counting online stores); N is rows with coordinates.
- The four entity pages pass a small map (`single`) through `EntityPage`'s `extra` slot, hidden when the row has no coordinates.
- Data comes from a new query `getPlacePoints(resource, ownerId)` and `countPinnable(resource, ownerId)` (not through `AdminRow`, so edits cannot carry coordinates).

**Cooperage place.** The cooperage popup (`cooperage-dialog.tsx`) gains a "Place" under More (`PlaceFields`), the generic cooperage form and schema gain city, state and country, the list gains a Location column.

**Settings** (`src/lib/env.ts`, `.env.example`, `docker-compose.yml`): `MAP_TILE_URL` (default `https://tile.openstreetmap.org/{z}/{x}/{y}.png`; **empty hides every map and loads nothing from a tile host**), `MAP_ATTRIBUTION` (default "© OpenStreetMap contributors"), `GEOCODING` (`true` or `false`, default true; false stops every lookup and hides the button), `GEOCODER_URL` (default `https://nominatim.openstreetmap.org`), `GEOCODER_USER_AGENT` (default "Rickhouse (self-hosted)", generic so no personal details leave the install). Public OpenStreetMap services are fine for a single-user or small self-hosted install and must be changed for heavier use.

**Privacy.** Place text (city, state, country) goes to the geocoder on a UI save that changes a place with a city, and on the button; `GEOCODING=false` stops it. The browser requests tiles from the tile host, which sees the area viewed and the visitor's IP; an empty `MAP_TILE_URL` stops it. Nothing else is sent. The PR description says so.

## Left to the builder

Pin and cluster colours (today's tokens), cluster radius, map heights and default zoom, button and line wording beyond what is quoted, the throttle's implementation, file names inside the folders named, and the e2e port numbers.

## Verification

- Unit (vitest, no live geocoder): the place-change rule (unchanged keeps coordinates; changed clears; created with a city requests a lookup; no city requests none; Online store none), the geocoder's parsing, range checks, timeout and failure-to-null, the throttle spacing, the stale-result guard, `pinMissingAction`'s batch size and `skipIds`.
- Migration on a throwaway database: the new columns, the check constraints, and cooperages' place columns.
- Playwright against a throwaway database, with `GEOCODER_URL` and `MAP_TILE_URL` pointed at a stub server the spec starts (no request leaves the machine): saving a store with a city produces a pin after the response; changing its city clears and re-pins it; a stub miss leaves no pin and the line says so; "Pin N places" pins a batch and stops on misses; the list map shows the pin count through `window.__placeMap`; clicking a pin's href opens the entity page; the entity map shows only with coordinates; `GEOCODING=false` hides the button; an empty `MAP_TILE_URL` hides the map; the cooperage popup saves a place.
- Every test written to pin a guard gets a mutation check. Host rules apply: `tsc` alone with a heap cap, the browser runs when memory allows.

## Decisions I made (flag any you disagree with)

1. Latitude and longitude are server-managed and never in a form, so an edit cannot overwrite or carry them.
2. A pin is cleared whenever its place text changes, from the admin save and from `undisclosed.ts`, even though only the admin save looks anything up.
3. The lookup lives in the admin UI save path (including "All fields"), not only the popups; the other paths (bulk editor, CSV, API) never look up.
4. An empty `MAP_TILE_URL` hides all maps, and `GEOCODING=false` stops all lookups; both are off-switches for privacy.
5. Cluster counts are HTML markers, so the map needs only the tile host.
6. "M" in "N of M have a location" is all of the account's rows (not online stores); the button's N is rows with a city and no coordinates.
7. The list map is hidden until at least one row has a pin; the line and button still show.
8. Companies and distilleries get pins and maps too, as the parent design's call 3 says.

## Answers to the builder check (read from the code or decided, 2026-12-08)

- **Stale lookups.** The write is one conditional `UPDATE ... WHERE id = $id AND owner_id = $owner AND latitude IS NULL AND city IS NOT DISTINCT FROM $city AND state IS NOT DISTINCT FROM $state AND country IS NOT DISTINCT FROM $country`, compared against the database row at write time. No transaction is needed. A place edited X to Y and back to X stores X's result, which is correct.
- **One process.** `docker-compose.yml` has a single `app` service, so a process-wide throttle holds. If the app is ever scaled to several instances the one-request-a-second spacing is no longer guaranteed; that is a known limit, noted in the PR.
- **Ownership.** All four tables have `owner_id` and every existing query scopes by it; `pinMissingAction` and the point queries do the same. No new index: the "city set, coordinates empty" scan is over one account's few hundred rows at most.
- **`after()` and tests.** Whether `after()` runs from a server action here is confirmed by the first test, before more is built on it. The decision (`placeChange`) and the lookup-and-store step (`pinRow`) are plain functions tested directly with a fake geocoder; the browser tests wait for the pin with `expect.poll`.
- **What counts as a place change.** The normalised values (`normalizeLocation` output) compared exactly and null-safely, on all three fields. Whitespace or case-only edits normalise to the same value and change nothing. Removing the city clears the pin and requests no lookup. Changing only the state or country of a row that has a city clears the pin and looks up again. A state-only or country-only row never has a pin.
- **Online.** `isOnline` exists on stores only; the other three have no such flag.
- **API and iOS.** Web only. The v1 API and the iOS app neither read nor write these coordinates or the cooperage place, and this slice does not change them.
