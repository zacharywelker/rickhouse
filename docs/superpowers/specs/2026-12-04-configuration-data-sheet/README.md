# Configuration in the data-sheet style: mockups (#393)

Throwaway mockups for [`../2026-12-04-configuration-data-sheet-design.md`](../2026-12-04-configuration-data-sheet-design.md). Plain HTML and one shared `mock.css`, no build step. They are **not the app**. The map is a drawn placeholder; the build uses MapLibre over OpenStreetMap tiles.

Colours, type, square corners and the ruled Section, StatStrip, Table, Badge and Button come from today's `src/app/globals.css` and `src/components/ui` (not the older navy palette of the add-bottle mockups). The popups follow section 16 of the add-bottle design.

- `list.html`: a Configuration list with the map above it. Switch between Distilleries, Stores and Ingredients (grouped by Kind, no map).
- `entity.html`: an entity page with the new Edit button and map. Switch between a distillery (MGP), a place-only distillery (Undisclosed (Indiana)) and a company.
- `popups.html`: the edit popups for distillery (with every pasted-link state: Google, Apple address bar, Apple share, an unreadable Apple link, Bing, a failed lookup, and typed with no link), store, brand and company.
- `screenshots/`: stills of each.
