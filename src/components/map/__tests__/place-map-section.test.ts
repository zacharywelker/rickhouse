import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

let tileUrl: string | null = null;
let geocoding = true;
const getPlacePoints = vi.fn();
const placeCounts = vi.fn();
const getPlaceRegions = vi.fn();
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: 42, role: "user" }) }));
vi.mock("@/lib/map/settings", () => ({ getMapSettings: () => ({ tileUrl, attribution: "© Test", geocoding }) }));
vi.mock("@/lib/map/points", () => ({ getPlacePoints: (...a: unknown[]) => getPlacePoints(...a), placeCounts: (...a: unknown[]) => placeCounts(...a) }));
vi.mock("@/lib/map/place-regions", () => ({ getPlaceRegions: (...a: unknown[]) => getPlaceRegions(...a) }));
vi.mock("../place-map-lazy", () => ({ PlaceMapLazy: () => createElement("div", { "data-testid": "the-map" }) }));
vi.mock("../pin-missing-button", () => ({ PinMissingButton: () => null }));

import { PlaceMapSection } from "../place-map-section";

beforeEach(() => {
  geocoding = true;
  getPlacePoints.mockReset().mockResolvedValue([]);
  placeCounts.mockReset().mockResolvedValue({ total: 3, pinned: 0, pinnable: 0, shaded: 0 });
  getPlaceRegions.mockReset().mockResolvedValue({ regions: [], unmatched: [], shadedRows: 0 });
});

describe("PlaceMapSection", () => {
  it("renders nothing and reads nothing when maps are off", async () => {
    tileUrl = null;
    expect(await PlaceMapSection({ resource: "stores" })).toBeNull();
    expect(getPlacePoints).not.toHaveBeenCalled();
    expect(placeCounts).not.toHaveBeenCalled();
    expect(getPlaceRegions).not.toHaveBeenCalled();
  });

  it("renders the section when maps are on", async () => {
    tileUrl = "http://tiles.test/{z}/{x}/{y}.png";
    expect(await PlaceMapSection({ resource: "stores" })).not.toBeNull();
    expect(getPlacePoints).toHaveBeenCalledWith("stores", 42);
  });

  it("renders a map for regions even with no pins", async () => {
    tileUrl = "http://tiles.test/{z}/{x}/{y}.png";
    getPlaceRegions.mockResolvedValue({
      regions: [{ key: "region:US-KY", records: [{ id: 1 }] }], unmatched: [], shadedRows: 1,
    });
    placeCounts.mockResolvedValue({ total: 3, pinned: 0, pinnable: 0, shaded: 1 });

    const html = renderToStaticMarkup(await PlaceMapSection({ resource: "stores" }));
    expect(html).toContain('data-testid="the-map"');
    expect(html).toContain("1 of 3 have a location");
    expect(getPlaceRegions).toHaveBeenCalledWith("stores", 42);
  });

  it("adds pins and shaded records and lists unmatched places with links", async () => {
    tileUrl = "http://tiles.test/{z}/{x}/{y}.png";
    getPlacePoints.mockResolvedValue([{ id: 1 }]);
    placeCounts.mockResolvedValue({ total: 5, pinned: 1, pinnable: 0, shaded: 2 });
    getPlaceRegions.mockResolvedValue({
      regions: [{ key: "nation:Scotland", records: [{ id: 2 }, { id: 3 }] }], shadedRows: 2,
      unmatched: [
        { id: 4, name: "Glass Shop", href: "/stores/glass-shop", place: "Speyside", reason: 'Couldn\'t match "Speyside"' },
        { id: 5, name: "Cask Shop", href: "/stores/cask-shop", place: "NO", reason: "could be Australia or Canada: add the country" },
      ],
    });

    const html = renderToStaticMarkup(await PlaceMapSection({ resource: "stores" }));
    expect(html).toContain("3 of 5 have a location");
    expect(html).toContain("Couldn&#x27;t match:");
    expect(html).toContain("Speyside");
    expect(html).toContain('href="/stores/glass-shop"');
    expect(html).toContain("Glass Shop");
    expect(html).toContain("could be Australia or Canada: add the country");
  });

  it("renders neither a map nor a count line on an empty list", async () => {
    tileUrl = "http://tiles.test/{z}/{x}/{y}.png";
    placeCounts.mockResolvedValue({ total: 0, pinned: 0, pinnable: 0, shaded: 0 });
    expect(await PlaceMapSection({ resource: "stores" })).toBeNull();
  });

  const hasButton = (node: unknown): boolean => JSON.stringify(node, (_key, value) => (typeof value === "function" ? value.name : value)).includes("PinMissingButton");

  it("offers the Pin button only when something is waiting and lookups are on", async () => {
    tileUrl = "http://tiles.test/{z}/{x}/{y}.png";
    placeCounts.mockResolvedValue({ total: 3, pinned: 0, pinnable: 2, shaded: 0 });
    expect(hasButton(await PlaceMapSection({ resource: "stores" }))).toBe(true);
    placeCounts.mockResolvedValue({ total: 3, pinned: 2, pinnable: 0, shaded: 0 });
    expect(hasButton(await PlaceMapSection({ resource: "stores" }))).toBe(false);
    placeCounts.mockResolvedValue({ total: 3, pinned: 0, pinnable: 2, shaded: 0 });
    geocoding = false;
    expect(hasButton(await PlaceMapSection({ resource: "stores" }))).toBe(false);
  });
});
