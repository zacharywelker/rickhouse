import { beforeEach, describe, expect, it, vi } from "vitest";

const getPlacePoint = vi.fn();
const getPlaceRegion = vi.fn();
vi.mock("@/lib/auth", () => ({ requireSession: async () => ({ id: 42 }) }));
vi.mock("@/lib/map/settings", () => ({ getMapSettings: () => ({ tileUrl: "test-tiles", attribution: "Test" }) }));
vi.mock("@/lib/map/points", () => ({ getPlacePoint: (...args: unknown[]) => getPlacePoint(...args) }));
vi.mock("@/lib/map/place-regions", () => ({ getPlaceRegion: (...args: unknown[]) => getPlaceRegion(...args) }));
vi.mock("../place-map-lazy", () => ({ PlaceMapLazy: () => null }));

import { EntityPlaceMap } from "../entity-place-map";

const region = { key: "region:US-KY", label: "Kentucky", count: 1 };
const point = { id: 7, name: "Bottle Shop", href: "/stores/bottle-shop", lat: 38, lng: -85 };
const props = { resource: "stores", id: 7 } as const;

beforeEach(() => {
  getPlacePoint.mockReset().mockResolvedValue(null);
  getPlaceRegion.mockReset().mockResolvedValue(null);
});

describe("EntityPlaceMap", () => {
  it("prefers the exact pin and skips the region lookup", async () => {
    getPlacePoint.mockResolvedValue(point);
    getPlaceRegion.mockResolvedValue(region);
    expect(await EntityPlaceMap(props)).toMatchObject({ props: { points: [point], single: true } });
    expect(getPlacePoint).toHaveBeenCalledWith("stores", 7, 42);
    expect(getPlaceRegion).not.toHaveBeenCalled();
  });

  it("passes the row's matched region when it has no pin", async () => {
    getPlaceRegion.mockResolvedValue(region);
    expect(await EntityPlaceMap(props)).toMatchObject({ props: { points: [], regions: [region], single: true } });
    expect(getPlaceRegion).toHaveBeenCalledWith("stores", 7, 42);
  });

  it("renders nothing for an unmatched place", async () => {
    expect(await EntityPlaceMap(props)).toBeNull();
  });
});
