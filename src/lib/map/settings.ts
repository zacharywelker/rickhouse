/**
 * Map and geocoder settings, read from the environment. All optional. Two are privacy switches: an empty MAP_TILE_URL hides every
 * map (nothing is loaded from a tile host), and GEOCODING=false stops every place lookup. Pure, so it can be tested without the
 * app's required variables; `getMapSettings` is the one call the app makes.
 */
export type MapSettings = {
  /** Null when maps are off. `{z}`, `{x}` and `{y}` are filled in by the map. */
  tileUrl: string | null;
  attribution: string;
  geocoding: boolean;
  geocoderUrl: string;
  userAgent: string;
};

const DEFAULT_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export function readMapSettings(source: Record<string, string | undefined>): MapSettings {
  // An unset tile URL means the public default; one that is set but empty (or blank) means maps off.
  const tile = source.MAP_TILE_URL === undefined ? DEFAULT_TILE_URL : source.MAP_TILE_URL.trim();
  const geocoder = (source.GEOCODER_URL?.trim() || "https://nominatim.openstreetmap.org").replace(/\/+$/, "");
  return {
    tileUrl: tile === "" ? null : tile,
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
