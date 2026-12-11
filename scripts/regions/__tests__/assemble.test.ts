import { describe, expect, it } from "vitest";
import { buildRegionFile } from "../assemble";

const shell = [[0.003, 0], [0, 1.007], [1, 1], [1, 0], [0.003, 0]];
const hole = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8], [0.2, 0.2]];
const usa = { adm0_a3: "USA", admin: "United States of America", geonunit: "United States of America" };
const gbr = { adm0_a3: "GBR", admin: "United Kingdom" };

describe("region file assembly", () => {
  it("groups regions by country and tags UK councils with their nation", () => {
    const rows = [
      { ...usa, iso_3166_2: "US-KY", name: "Kentucky" },
      { ...gbr, iso_3166_2: "GB-MRY", name: "Moray", geonunit: "Scotland" },
      { ...usa, iso_3166_2: "US-GA", name: "Georgia" },
      { ...gbr, iso_3166_2: "GB-EDH", name: "Edinburgh", geonunit: "Scotland" },
      { ...gbr, iso_3166_2: "GB-LND", name: "London", geonunit: "England" },
    ];
    const { countries } = buildRegionFile(rows, rows.map(() => [shell]), 0.03);

    expect(countries.map(({ code, name, regions }) => ({
      code,
      name,
      regions: regions.map(({ code, nation }) => ({ code, nation })),
    }))).toEqual([
      { code: "USA", name: "United States of America", regions: [
        { code: "US-KY", nation: null }, { code: "US-GA", nation: null },
      ] },
      { code: "GBR", name: "United Kingdom", regions: [
        { code: "GB-MRY", nation: "Scotland" }, { code: "GB-EDH", nation: "Scotland" },
        { code: "GB-LND", nation: "England" },
      ] },
    ]);
  });

  it("keeps the matching fields and rounded shells while omitting holes", () => {
    const result = buildRegionFile([{
      ...usa,
      iso_3166_2: "US-KY",
      name: "Kentucky",
      name_en: "Kentucky",
      name_alt: " Kentucky Commonwealth | KY ",
      postal: "KY",
    }], [[shell, hole]], 0.03);

    expect(result.countries[0]?.regions[0]).toEqual({
      code: "US-KY",
      name: "Kentucky",
      nameEn: "Kentucky",
      alt: ["Kentucky Commonwealth", "KY"],
      postal: "KY",
      nation: null,
      polygons: [[[0, 0], [0, 1.01], [1, 1], [1, 0], [0, 0]]],
    });
  });
});
