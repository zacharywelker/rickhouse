import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import type { RegionFile } from "../../../../scripts/regions/assemble";
import { matchPlace, parseRegionData } from "../regions";

vi.mock("server-only", () => ({}));

type Country = RegionFile["countries"][number];
type Region = Country["regions"][number];

function ring(x: number): number[][] {
  return [[x, 0], [x, 1], [x + 1, 1], [x, 0]];
}

function region(code: string, name: string, x: number, properties: Partial<Region> = {}): Region {
  return { code, name, nameEn: "", alt: [], postal: "", nation: null, polygons: [ring(x)], ...properties };
}

const fixture: RegionFile = {
  version: 1,
  countries: [
    { code: "USA", name: "United States of America", regions: [
      region("US-GA", "Georgia", 0),
      region("US-TN", "Tennessee", 1, { alt: ["KY"] }),
      region("US-KY", "Kentucky", 2),
      region("US-CA", "California", 3, { postal: "CAL" }),
    ] },
    { code: "CAN", name: "Canada", regions: [
      region("CA-ON", "Ontario", 4, { alt: ["Georgia"], postal: "NO" }),
      region("CA-QC", "Québec", 5, { alt: ["  La Belle Province  "] }),
    ] },
    { code: "AUS", name: "Australia", regions: [region("AU-NO", "North", 6)] },
    { code: "GEO", name: "Georgia", regions: [region("GE-TB", "Tbilisi", 7)] },
    { code: "MEX", name: "Mexico", regions: [
      region("MX-JAL", "Jalisco", 8),
      region("MX-CMX", "Ciudad de México", 9, { nameEn: "Mexico City" }),
    ] },
    { code: "GBR", name: "United Kingdom", regions: [
      region("GB-MRY", "Moray", 10, { nation: "Scotland" }),
      region("GB-GLG", "Glasgow", 11, { nation: "Scotland" }),
      region("GB-LND", "London", 12, { nation: "England" }),
      region("GB-BST", "Bristol", 13, { nation: "England" }),
      region("GB-CRF", "Cardiff", 14, { nation: "Wales" }),
      region("GB-SWA", "Swansea", 15, { nation: "Wales" }),
      region("GB-BFS", "Belfast", 16, { nation: "Northern Ireland" }),
      region("GB-ABC", "Armagh", 17, { nation: "Northern Ireland" }),
    ] },
    { code: "CZE", name: "Czechia", regions: [region("CZ-10", "Prague", 18)] },
  ],
};
const data = () => parseRegionData(gzipSync(JSON.stringify(fixture)));
const match = (state: string | null, country: string | null) => matchPlace({ state, country }, data());

describe("region matching", () => {
  it.each([
    ["   QUÉBEC  ", "Canada", "region:CA-QC"],
    ["us-ky", "United States", "region:US-KY"],
    ["K.Y.", "U.S.A.", "region:US-KY"],
    ["CAL", "USA", "region:US-CA"],
    ["La  Belle Province", "Canada", "region:CA-QC"],
    ["Mexico City", "Mexico", "region:MX-CMX"],
    ["jalisco", "MÉXICO", "region:MX-JAL"],
    [null, "Czech Republic", "country:CZE"],
  ])("matches state %s and country %s to %s", (state, country, key) => {
    expect(match(state, country)).toMatchObject({ ok: true, hit: { key } });
  });

  it("keeps a state lookup inside the explicitly selected country", () => {
    expect(match("Ontario", "USA")).toMatchObject({
      ok: false, reason: "unknown-state", detail: expect.stringContaining("Ontario"),
    });
    expect(match("Georgia", "Canada")).toMatchObject({ ok: true, hit: { key: "region:CA-ON" } });
  });

  it("reports an unknown explicit country even if the state could be inferred", () => {
    expect(match("Kentucky", "Narnia")).toEqual({
      ok: false, reason: "unknown-country", detail: "Narnia",
    });
  });

  it("infers the only matching country when the country is blank", () => {
    expect(match("Ontario", "  ")).toMatchObject({ ok: true, hit: { key: "region:CA-ON" } });
  });

  it("prefers a US state when multiple countries match without an explicit country", () => {
    expect(match("Georgia", null)).toMatchObject({ ok: true, hit: { key: "region:US-GA" } });
  });

  it("reports both countries for an ambiguous state without a US match", () => {
    const result = match("NO", null);
    expect(result).toMatchObject({ ok: false, reason: "ambiguous" });
    expect(result).toHaveProperty("detail", expect.stringContaining("Australia"));
    expect(result).toHaveProperty("detail", expect.stringContaining("Canada"));
  });

  it("looks up an unknown state without inventing a country", () => {
    expect(match("Gotham", null)).toEqual({ ok: false, reason: "unknown-state", detail: "Gotham" });
    expect(match(null, null)).toMatchObject({ ok: false });
  });

  it("returns every regional polygon for a whole country when state is blank", () => {
    expect(match(" ", "Georgia")).toEqual({
      ok: true, hit: { key: "country:GEO", label: "Georgia", polygons: [ring(7)] },
    });
    expect(match(null, "USA")).toMatchObject({
      ok: true, hit: { key: "country:USA", polygons: [ring(0), ring(1), ring(2), ring(3)] },
    });
  });

  it("merges councils at the requested UK scope", () => {
    expect(match(null, "United Kingdom")).toMatchObject({
      ok: true, hit: { key: "country:GBR", polygons: Array.from({ length: 8 }, (_, index) => ring(10 + index)) },
    });
    expect(match(null, "Scotland")).toMatchObject({
      ok: true, hit: { key: "nation:Scotland", polygons: [ring(10), ring(11)] },
    });
    expect(match("Wales", "United Kingdom")).toMatchObject({
      ok: true, hit: { key: "nation:Wales", polygons: [ring(14), ring(15)] },
    });
  });

  it("matches a council within its nation and refuses a council outside it", () => {
    expect(match("Moray", "Scotland")).toMatchObject({ ok: true, hit: { key: "region:GB-MRY" } });
    expect(match("Moray", "England")).toMatchObject({ ok: false, reason: "unknown-state" });
  });

  it("rejects an unsupported data version", () => {
    expect(() => parseRegionData(gzipSync(JSON.stringify({ ...fixture, version: 2 })))).toThrow(/version/i);
  });
});
