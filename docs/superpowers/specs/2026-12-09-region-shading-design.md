# Region shading and the place-precision filter (#393, slice 4a-2)

Parent: `2026-12-04-configuration-data-sheet-design.md` (decisions 9, calls 15 to 19). Builds on slice 4a-1 (`2026-12-08-maps-and-pins-design.md`, PR #500). Slice 4b (map-link import) is separate.

## Intent and why

A store, company, distillery or cooperage often has only a state ("Kentucky") or only a country ("Scotland"): no city, so no pin. The owner wants those on the map too: "Scotland does have a shape and I would want that highlighted. Same with other non-US states and provinces like Jalisco or Ontario", and wants it to work internationally from the start. The table gets a filter by how precise a place is, so the same records can be reviewed there.

## Goals, non-goals, anti-goals

- Goals: shade the region of every row that has a state or a country but no city; show how many rows each shaded region holds and let a click list them with links; say which places could not be matched; a precision filter on the four lists; works for any country Natural Earth covers.
- Non-goals: whisky regions (Speyside, Islay) are not political boundaries and get no shape; shapes finer than Natural Earth's state or province level (a finer place needs a city); a hosted shape service; changing how pins work.
- Anti-goals: a shape drawn for a place the owner never entered (see call 1); a wrong shape for a name that merely looks like another (Georgia the US state versus Georgia the country); making every map page download the world.

## Approaches

- A. Ship the whole simplified file to the browser and match there. Simple, but every map page pays the download (0.85 MB gzipped, measured) even when nothing needs shading.
- **B. The server matches and sends only the shapes the rows use (chosen by the owner, 2026-12-09).** Matching needs the app's place rules (`normalizeCountry`, `normalizeState`) on the server anyway. The page receives a handful of regions, tens of kilobytes.
- C. Store each row's matched region in a new column. A migration, and it goes stale whenever the place text changes. Rejected.

## Measured facts (2026-12-09)

Natural Earth admin-1, 1:10m: 4,596 records, 251 countries, 1.3 million points. Simplified with a Douglas-Peucker pass at 0.03 degrees (about 3 km) and coordinates rounded to two decimals: 175,000 points, **0.85 MB gzipped** (0.55 MB at 0.06 degrees, 1.56 MB at 0.01). Licence: public domain, no permission or credit needed (naturalearthdata.com/about/terms-of-use, read 2026-12-09). Present and matchable: Jalisco, Ontario, Kentucky, Georgia (US-GA) and Georgia the country's 12 regions; `iso_3166_2` filled for all 4,596, `name_en` for 4,589, `name_alt` for 1,980 (pipe-separated). There is no Scotland row: Great Britain has 232 council rows tagged by `geonunit` (England 152, Scotland 32, Wales 22, Northern Ireland 26). The text in the file is NUL-padded and must be stripped.

## Design

**The data.** `geodata/regions/admin1.json.gz`, committed (about 1 MB), built once by `scripts/build-regions.ts` (`npm run regions:build -- <directory holding the unzipped Natural Earth admin-1 files>`). The script reads the shapefile and dbf directly with Node's standard library (no new dependency; the permission classifier refused downloading a package for this, and the measurement above used the same approach), simplifies, rounds, keeps only what matching needs (name, English name, alternates, ISO 3166-2 code, postal code, country name and code, `geonunit`), and prints its output size; it fails above 2 MB gzipped. It is not topology-preserving, so neighbouring borders may not align exactly at 3 km, which is invisible for fills. The Dockerfile gains `COPY --from=builder /app/geodata ./geodata` (the standalone output does not carry other source files; the directory is `geodata/` because `.dockerignore` already excludes a directory named `data`); the server reads `path.join(process.cwd(), "geodata/regions/admin1.json.gz")`.

**The matcher** (`src/lib/map/regions.ts`). Loads and parses the file once per process on first use. `matchRegion(place)` returns the region(s) to shade or null:
1. The country, through `normalizeCountry` (canonical names such as "USA", "Mexico", "Scotland"), is mapped to a Natural Earth country: "USA" to the United States, "United Kingdom" to all four nations of Great Britain, "Scotland", "England", "Wales" and "Northern Ireland" to that one nation (by `geonunit`; its councils are merged into one shape), any other name by its accent- and case-folded form against Natural Earth's country name. An unknown country matches nothing.
2. No state: the whole country (or nation) is shaded.
3. With a state and an explicit country: within that country only, by ISO 3166-2 code (the full code "US-KY" or the part after the dash), postal code, name, English name, then each alternate name, all folded the same way. The first hit wins. No hit: not shaded, and reported as unmatched. An explicit country always wins, so "Ontario" under "USA" is unmatched, and Georgia the state and Georgia the country cannot be confused.
4. **With a state and no country, the country is recognised from the state (owner, 2026-12-09: "it should automatically recognize prevalent states and provinces and their country; it knows Kentucky is always US").** The state is looked up the same way across every country. If one country has it, that country is the one: Kentucky is the United States, Ontario is Canada, Jalisco is Mexico. If several countries have it (a name like "Georgia", or a two-letter code two countries share), the United States wins when it is one of them (the app's own default), and otherwise the place is ambiguous: not shaded, and the unmatched line says so ("could be Canada or Australia: add the country"). The stored country is not rewritten, so nothing about a saved place changes; only what the map and the filter understand.

**What is shaded.** A row with no city, with a state or a country, is shaded; a row with a city has a pin instead (never both); an online store has neither. **Call 1:** a distillery's country used to default to USA and kept that value on every existing row (main's migration 0063 made it optional on 2026-12-09 but left existing values, "a typed USA cannot be told from a defaulted one"), so a distillery whose only place is "USA" is treated as having no place, not as a US-wide record. A distillery with a blank country is simply No place, and a state with a blank country is recognised as in the previous section. For stores, companies and cooperages an explicit "USA" does shade the United States.

**Server to page.** `getPlaceRegions(resource, ownerId)` returns `{ regions: [{ key, label, count, geometry, records: [{ id, name, href }] }], unmatched: [{ id, name, href, state, country }] }`: only the regions in use, each with the rows it holds (a country-level region that several rows share is one shape with a count). `PlaceMapSection` shows the map when there is at least one pin or one region.

**The map.** A fill layer for the regions in today's rust "inferred" colour with an outline, drawn under the pins, and a count at each region's centre (the same HTML-marker approach as the clusters). Clicking a region opens a small card under the map listing its rows as links, with a close button and Escape. `window.__placeMap` gains `regions` for tests. The map still fails soft.

**The line.** "N of M have a location" counts a row as located when it has a pin or a shaded region. When some places could not be matched, a second line says so: "Couldn't match: Speyside (Glenfiddich), …", each name linking to its page.

**The entity page.** A row with a pin shows its pin as before; a row with only a state or country shows its shaded region on the small map (nothing when it cannot be matched).

**The filter.** A control on the four lists, All, City, State only, Country only, No place, each with its count, filtering the table through a pure `placePrecision(values, { online })` (city gives City; else a state gives State only; else a country, except a distillery's default USA, gives Country only; else No place; an online store counts as No place). It works like the search box (in the page, not the URL).

## Left to the builder

Fill opacity and outline weight, the exact tolerance within 0.02 to 0.05 degrees, how the centre of a region is chosen (a bounding-box centre is acceptable, but must fall inside a country like Chile), the card's look, where the filter sits in the header, and file names inside the folders named.

## Verification

- Unit: the matcher against a small fixture file (the Georgia pair, a code match, a name match, an alternate-name match, "Scotland" and "United Kingdom", an unknown country, an unmatched state), plus a test against the committed real file for Kentucky, Jalisco, Ontario, Georgia (US) and Scotland; `placePrecision` for every class including the distillery default and an online store; the build script's simplifier and its merge of council rows into nations on tiny hand-made rings; a test that the committed file parses, is under 2 MB gzipped and holds the known regions.
- Browser (throwaway database, stub tile server as in 4a-1): stores with only a state, only a country, an unmatched state and a city; the map reports the regions through `window.__placeMap`; the line and the unmatched line read right; the filter's counts match the database; the card lists a region's rows; a distillery with only the default country is not shaded and files under No place. Mutation checks on every guard. Host rules apply.

## Decisions I made (flag any you disagree with)

1. A distillery whose only place is "USA" (the old default, kept on existing rows) is not shaded and counts as No place; an explicit "USA" on a store, company or cooperage does shade the country.
2. The shapes are one committed gzipped file under `data/`, copied into the image by the Dockerfile.
3. Our own small build script, not a package; the simplification is not topology-preserving.
4. "United Kingdom" shades all four nations; "England", "Scotland", "Wales" and "Northern Ireland" each shade their own.
5. Unmatched places are listed in a line under the count, not marked row by row in the table.
6. An entity page with only a state or country shows its region.
7. The filter is in the page like the search box, not in the URL.
8. This slice stacks on #500 (it needs 4a-1's map and section); retarget it to `main` once #500 merges.

## Answers to the builder check (read from the code or decided, 2026-12-09)

- **Which rows, which fields.** All four tables have `city`, `state` and `country` (cooperages since migration 0063; read in `src/db/schema.ts`), and all four are normalised by the same `normalizeCountry`/`normalizeState` in `src/lib/places.ts`. So the same classes, the same filter and the same entity-page behaviour apply to all four.
- **A state with no country (a store saved as "Kentucky", country blank).** Superseded by the owner's direction on 2026-12-09: the country is recognised from the state (matcher step 4). A row with no city, no state and no country has no place at all.
- **Scotland, England, Wales, Northern Ireland.** `normalizeCountry` already returns each as a canonical country alongside "United Kingdom" (the alias table), so step 1 needs only the mapping already described. In addition, inside the United Kingdom a state that is itself a nation's name ("Scotland" under country "United Kingdom") selects that nation, and any other state is matched among the councils of the nation named as the country when there is one ("Moray" under country "Scotland") or among all Great Britain councils when the country is "United Kingdom".
- **Overlapping regions.** Every region is keyed by what the rows matched: `country:<code>` for a whole country (the United Kingdom is the four nations together), `nation:<code>` for a nation, `region:<ISO code>` for a state, province or council. Different keys are different regions with their own counts and their own card, even when one lies inside another ("United Kingdom" and "Scotland"); both are drawn, the larger first, so the smaller shows on top.
- **The data file.** It does not exist yet; building and committing it is part of this slice. The plan's first task downloads the Natural Earth zip with `curl` from `naciscdn.org` into its own empty directory (the network allows it; only fetching and running an npm package was refused), unzips it, runs the build script and commits the output.
- **"City" with no pin.** A row with a city is always the City class, whether or not its lookup found a point. "N of M have a location" counts pins and shaded regions; the precision filter counts how exact the typed place is. They measure different things and can differ; that is accepted, and the "Pin N places" button already covers the city rows with no pin.
- **What the "Couldn't match" line lists.** Rows with no city whose state is not found in their country, or whose country is unknown and has no state ("Narnia"). Rows with a city and no pin are not listed (that is the button's job).
- **Branch.** PR #500 is still open, so this slice stays stacked on it (branch `claude/configuration-region-shading`, which already contains #500's latest fixes).

Two further calls from these answers (flag any you disagree with): a state with no country is recognised by looking it up across all countries, preferring the United States when several have it, and not rewriting the stored country; and overlapping regions such as the United Kingdom and Scotland are both drawn with separate counts.
