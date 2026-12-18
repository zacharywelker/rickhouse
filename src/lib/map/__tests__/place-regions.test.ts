import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import type { RegionFile } from "../../../../scripts/regions/assemble";
import { groupRegions } from "../place-regions";
import { parseRegionData } from "../regions";

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: {} }));

type PlaceRow = Parameters<typeof groupRegions>[0][number];
function row(id: number, name: string, place: Partial<PlaceRow>): PlaceRow {
  return { id, name, slug: name.toLowerCase().replaceAll(" ", "-"), city: null, state: null, country: null, ...place };
}

function region(
  code: string,
  name: string,
  x: number,
  extra: Partial<RegionFile["countries"][number]["regions"][number]> = {},
) {
  return {
    code, name, nameEn: "", postal: "", alt: [], nation: null,
    polygons: [[[x, 0], [x, 1], [x + 1, 1], [x + 1, 0], [x, 0]]],
    ...extra,
  };
}

const file: RegionFile = { version: 1, countries: [
  { code: "USA", name: "United States of America", regions: [region("US-KY", "Kentucky", 0)] },
  { code: "GBR", name: "United Kingdom", regions: [
    region("GB-MRY", "Moray", 1, { nation: "Scotland" }),
    region("GB-LND", "London", 2, { nation: "England" }),
  ] },
  { code: "AUS", name: "Australia", regions: [region("AU-NO", "North", 3)] },
  { code: "CAN", name: "Canada", regions: [region("CA-ON", "Ontario", 4, { postal: "NO" })] },
  { code: "IRL", name: "Ireland", regions: [
    region("IE-D", "Dublin", 5, { alt: ["County Dublin"] }),
    region("IE-D", "Fingal", 6),
  ] },
] };
const data = () => parseRegionData(gzipSync(JSON.stringify(file)));

describe("groupRegions", () => {
  it("puts inferred and explicit Kentucky in one region with both linked records", () => {
    const result = groupRegions([
      row(1, "Barrel Shop", { state: "Kentucky" }),
      row(2, "Bottle Shop", { state: "KY", country: "USA" }),
    ], "stores", data());

    expect(result).toEqual({
      regions: [{
        key: "region:US-KY", label: "Kentucky", count: 2,
        polygons: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]],
        labelPoint: [0.5, 0.5],
        records: [
          { id: 1, name: "Barrel Shop", href: "/stores/barrel-shop" },
          { id: 2, name: "Bottle Shop", href: "/stores/bottle-shop" },
        ],
      }],
      unmatched: [],
      shadedRows: 2,
    });
  });

  it("identifies undisclosed distillery records even when they share a region with named distilleries", () => {
    const result = groupRegions([
      row(1, "Named Kentucky Distillery", { state: "Kentucky" }),
      row(2, "Undisclosed Kentucky", { state: "KY", country: "USA", disclosure: "undisclosed" }),
    ], "distilleries", data());

    expect(result.regions[0]?.records).toEqual([
      { id: 1, name: "Named Kentucky Distillery", href: "/distilleries/named-kentucky-distillery" },
      { id: 2, name: "Undisclosed Kentucky", href: "/distilleries/undisclosed-kentucky", undisclosed: true },
    ]);
  });

  it("keeps overlapping UK and Scotland shapes and counts separate", () => {
    const result = groupRegions([
      row(1, "Across Britain", { country: "United Kingdom" }),
      row(2, "Scotch Co", { country: "Scotland" }),
      row(3, "Northern Co", { country: "United Kingdom", state: "Scotland" }),
      row(4, "USA Co", { country: "USA" }),
    ], "companies", data());

    expect(result.regions.map(({ key, count }) => ({ key, count }))).toEqual([
      { key: "country:GBR", count: 1 },
      { key: "nation:Scotland", count: 2 },
      { key: "country:USA", count: 1 },
    ]);
    expect(result.shadedRows).toBe(4);
  });

  it("does not merge two different regions that happen to have the same Natural Earth code", () => {
    const result = groupRegions([
      row(1, "Dublin Shop", { country: "Ireland", state: "County Dublin" }),
      row(2, "City Shop", { country: "Ireland", state: "Dublin" }),
      row(3, "Fingal Shop", { country: "Ireland", state: "Fingal" }),
    ], "stores", data());

    expect(result.regions.map(({ label, count, labelPoint }) => ({ label, count, labelPoint }))).toEqual([
      { label: "Dublin", count: 2, labelPoint: [5.5, 0.5] },
      { label: "Fingal", count: 1, labelPoint: [6.5, 0.5] },
    ]);
    expect(new Set(result.regions.map(({ key }) => key)).size).toBe(2);
  });

  it("skips city rows, online stores, empty places and a distillery's old USA default", () => {
    const table = data();
    expect(groupRegions([
      row(1, "City Shop", { city: "Louisville", state: "Kentucky", country: "USA" }),
      row(2, "Online Shop", { state: "Kentucky", country: "USA", isOnline: true }),
      row(3, "No Place Shop", {}),
    ], "stores", table)).toEqual({ regions: [], unmatched: [], shadedRows: 0 });

    expect(groupRegions([
      row(4, "Old Distillery", { country: "U.S.A." }),
    ], "distilleries", table)).toEqual({ regions: [], unmatched: [], shadedRows: 0 });
  });

  it("lists unmatched and ambiguous places with their links and excludes them from the shaded count", () => {
    const result = groupRegions([
      row(1, "Unmapped Shop", { state: "Speyside", country: "Scotland" }),
      row(2, "Ambiguous Shop", { state: "NO" }),
    ], "stores", data());

    expect(result).toEqual({
      regions: [],
      shadedRows: 0,
      unmatched: [
        { id: 1, name: "Unmapped Shop", href: "/stores/unmapped-shop", place: "Speyside", reason: 'Couldn\'t match "Speyside"' },
        { id: 2, name: "Ambiguous Shop", href: "/stores/ambiguous-shop", place: "NO", reason: "could be Australia or Canada: add the country" },
      ],
    });
  });
});
