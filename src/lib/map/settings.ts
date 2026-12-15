/**
 * Map and geocoder settings, read from the environment. All optional. Two are privacy switches: an empty MAP_TILE_URL hides every
 * map (nothing is loaded from a tile host), and GEOCODING=false stops every place lookup. Pure, so it can be tested without the
 * app's required variables; `getMapSettings` is the one call the app makes.
 */
export type MapBasemapSettings = {
  /** Null when maps are off. `{z}`, `{x}` and `{y}` are filled in by the map. */
  tileUrl: string | null;
  attribution: string;
  styleUrls?: { light: string; dark: string };
};

export type MapSettings = MapBasemapSettings & {
  geocoding: boolean;
  geocoderUrl: string;
  userAgent: string;
};

const OPEN_FREE_MAP_STYLES = {
  light: "https://tiles.openfreemap.org/styles/liberty",
  dark: "https://tiles.openfreemap.org/styles/fiord",
};

const DEFAULT_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export function readMapSettings(source: Record<string, string | undefined>): MapSettings {
  // Use OpenFreeMap by default with OSM raster tiles as a fallback. An explicit tile URL overrides both styles.
  const tile = source.MAP_TILE_URL === undefined ? DEFAULT_TILE_URL : source.MAP_TILE_URL.trim();
  const geocoder = (source.GEOCODER_URL?.trim() || "https://nominatim.openstreetmap.org").replace(/\/+$/, "");
  return {
    tileUrl: tile === "" ? null : tile,
    ...(source.MAP_TILE_URL === undefined ? { styleUrls: OPEN_FREE_MAP_STYLES } : {}),
    attribution: source.MAP_ATTRIBUTION?.trim() || "© OpenStreetMap contributors",
    geocoding: (source.GEOCODING ?? "").trim().toLowerCase() !== "false",
    geocoderUrl: geocoder,
    // Generic on purpose: nothing about the install or its owner leaves it.
    userAgent: source.GEOCODER_USER_AGENT?.trim() || "Rickhouse (self-hosted)",
  };
}

export function getMapSettings(): MapSettings {
  return readMapSettings(process.env);
}
