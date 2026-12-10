import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { RegionFile } from "../../../../scripts/regions/assemble";

describe("shipped Natural Earth regions", () => {
  const file = () => readFileSync("geodata/regions/admin1.json.gz");
  const data = (): RegionFile => JSON.parse(gunzipSync(file()).toString("utf8"));

  it("uses the version 1 format and stays under the compressed size limit", () => {
    expect(file().length).toBeLessThan(2 * 1024 * 1024);
    expect(data().version).toBe(1);
  });

  it("contains the expected North American regions and both Georgias", () => {
    const { countries } = data();
    const codes = (country: string) => countries.find(({ code }) => code === country)
      ?.regions.map(({ code }) => code);

    expect(codes("USA")).toEqual(expect.arrayContaining(["US-KY", "US-GA"]));
    expect(codes("MEX")).toContain("MX-JAL");
    expect(codes("CAN")).toContain("CA-ON");
    expect(codes("GEO")).toContain("GE-TB");
  });

  it("ships a polygon for every region, including Vatican City", () => {
    const missing = data().countries.flatMap(({ regions }) =>
      regions.filter(({ polygons }) => polygons.length === 0).map(({ code }) => code),
    );
    expect(missing).toEqual([]);
  });

  it("tags all 232 UK council shapes with their corresponding nations", () => {
    const gb = data().countries.find(({ code }) => code === "GBR");
    expect(gb?.regions).toHaveLength(232);
    const counts = new Map<string | null, number>();
    for (const { nation } of gb?.regions ?? []) {
      counts.set(nation, (counts.get(nation) ?? 0) + 1);
    }

    expect(Object.fromEntries(counts)).toEqual({
      England: 152,
      Scotland: 32,
      Wales: 22,
      "Northern Ireland": 26,
    });
  });
});
