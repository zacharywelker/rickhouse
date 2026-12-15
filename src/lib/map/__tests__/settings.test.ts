import { describe, expect, it } from "vitest";
import { readMapSettings } from "../settings";

describe("readMapSettings", () => {
  it("defaults to open light and dark styles with an OpenStreetMap raster fallback", () => {
    expect(readMapSettings({})).toEqual({
      tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      attribution: "© OpenStreetMap contributors",
      styleUrls: {
        light: "https://tiles.openfreemap.org/styles/liberty",
        dark: "https://tiles.openfreemap.org/styles/fiord",
      },
      geocoding: true,
      geocoderUrl: "https://nominatim.openstreetmap.org",
      userAgent: "Rickhouse (self-hosted)",
    });
  });

  it("treats an empty tile URL as maps off", () => {
    expect(readMapSettings({ MAP_TILE_URL: "" }).tileUrl).toBeNull();
    expect(readMapSettings({ MAP_TILE_URL: "   " }).tileUrl).toBeNull();
  });

  it("reads a custom tile URL, attribution, geocoder and user agent", () => {
    const settings = readMapSettings({
      MAP_TILE_URL: "http://tiles.test/{z}/{x}/{y}.png",
      MAP_ATTRIBUTION: "© Test",
      GEOCODER_URL: "http://geo.test/",
      GEOCODER_USER_AGENT: "Agent/1",
    });
    expect(settings.styleUrls).toBeUndefined();
    expect(settings).toMatchObject({ tileUrl: "http://tiles.test/{z}/{x}/{y}.png", attribution: "© Test", geocoderUrl: "http://geo.test", userAgent: "Agent/1" });
  });

  it("turns lookups off only for GEOCODING=false", () => {
    expect(readMapSettings({ GEOCODING: "false" }).geocoding).toBe(false);
    expect(readMapSettings({ GEOCODING: "FALSE" }).geocoding).toBe(false);
    expect(readMapSettings({ GEOCODING: "true" }).geocoding).toBe(true);
    expect(readMapSettings({ GEOCODING: "" }).geocoding).toBe(true);
  });
});
