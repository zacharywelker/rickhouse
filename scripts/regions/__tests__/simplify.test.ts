import { describe, expect, it } from "vitest";
import { buildRegionFile } from "../assemble";
import { isOuterRing, simplifyRing } from "../simplify";

const square = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]];
const smallIsland = [[3, 3], [3, 3.02], [3.02, 3.02], [3.02, 3], [3, 3]];
const tinyIsland = [[5, 5], [5, 5.01], [5.01, 5.01], [5.01, 5], [5, 5]];

describe("ring simplification", () => {
  it("removes a point within tolerance and retains it at a lower tolerance", () => {
    const nearEdge = [-0.02, 0.5];
    const ring = [square[0]!, nearEdge, ...square.slice(1)];

    expect(simplifyRing(ring, 0.03)).toEqual(square);
    expect(simplifyRing(ring, 0.01)).toEqual(ring);
  });

  it("distinguishes clockwise shells from counter-clockwise holes", () => {
    expect(isOuterRing(square)).toBe(true);
    expect(isOuterRing(square.toReversed())).toBe(false);
  });

  it("keeps the largest ring when rounding it to two decimals would erase it", () => {
    const smallest = [[0, 0], [0, 0.003], [0.003, 0.003], [0.003, 0], [0, 0]];
    const rows = [{ adm0_a3: "VAT", admin: "Vatican", iso_3166_2: "VA-X01~" }];
    const result = buildRegionFile(rows, [[smallest]], 0.03);

    expect(result.countries[0]?.regions[0]?.polygons).toEqual([smallest]);
  });

  it("drops tiny islands while preserving a region's largest ring even below the cutoff", () => {
    const rows = [
      { adm0_a3: "USA", admin: "United States of America", iso_3166_2: "US-KY" },
      { adm0_a3: "USA", admin: "United States of America", iso_3166_2: "US-NY" },
    ];
    const result = buildRegionFile(rows, [[square, tinyIsland], [tinyIsland, smallIsland]], 0.03);

    expect(result.countries[0]?.regions.map((region) => region.polygons)).toEqual([
      [square],
      [smallIsland],
    ]);
  });
});
