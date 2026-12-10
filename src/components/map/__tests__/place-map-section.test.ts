import { beforeEach, describe, expect, it, vi } from "vitest";

let tileUrl: string | null = null;
let geocoding = true;
const getPlacePoints = vi.fn();
const placeCounts = vi.fn();
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: 42, role: "user" }) }));
vi.mock("@/lib/map/settings", () => ({ getMapSettings: () => ({ tileUrl, attribution: "© Test", geocoding }) }));
vi.mock("@/lib/map/points", () => ({ getPlacePoints: (...a: unknown[]) => getPlacePoints(...a), placeCounts: (...a: unknown[]) => placeCounts(...a) }));
vi.mock("../place-map-lazy", () => ({ PlaceMapLazy: () => null }));
vi.mock("../pin-missing-button", () => ({ PinMissingButton: () => null }));

import { PlaceMapSection } from "../place-map-section";

beforeEach(() => {
  geocoding = true;
  getPlacePoints.mockReset().mockResolvedValue([]);
  placeCounts.mockReset().mockResolvedValue({ total: 3, pinned: 0, pinnable: 0 });
});

describe("PlaceMapSection", () => {
  it("renders nothing and reads nothing when maps are off", async () => {
    tileUrl = null;
    expect(await PlaceMapSection({ resource: "stores" })).toBeNull();
    expect(getPlacePoints).not.toHaveBeenCalled();
    expect(placeCounts).not.toHaveBeenCalled();
  });

  it("renders the section when maps are on", async () => {
    tileUrl = "http://tiles.test/{z}/{x}/{y}.png";
    expect(await PlaceMapSection({ resource: "stores" })).not.toBeNull();
    expect(getPlacePoints).toHaveBeenCalledWith("stores", 42);
  });

  const hasButton = (node: unknown): boolean => JSON.stringify(node, (_key, value) => (typeof value === "function" ? value.name : value)).includes("PinMissingButton");

  it("offers the Pin button only when something is waiting and lookups are on", async () => {
    tileUrl = "http://tiles.test/{z}/{x}/{y}.png";
    placeCounts.mockResolvedValue({ total: 3, pinned: 0, pinnable: 2 });
    expect(hasButton(await PlaceMapSection({ resource: "stores" }))).toBe(true);
    placeCounts.mockResolvedValue({ total: 3, pinned: 2, pinnable: 0 });
    expect(hasButton(await PlaceMapSection({ resource: "stores" }))).toBe(false);
    placeCounts.mockResolvedValue({ total: 3, pinned: 0, pinnable: 2 });
    geocoding = false;
    expect(hasButton(await PlaceMapSection({ resource: "stores" }))).toBe(false);
  });
});
