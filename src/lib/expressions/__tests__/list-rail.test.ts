import { describe, expect, it } from "vitest";
import { DEFAULT_LIST_STATE } from "../list-types";
import { MSRP_TICKS, buildLetterRail, buildValueRail, railBucket, railCaption } from "../list-rail";

describe("railBucket", () => {
  it("is a letter A–Z, or # for digits and everything else", () => {
    expect(railBucket("1792")).toBe("#");
    expect(railBucket("Éire")).toBe("E");
    expect(railBucket("'Tis")).toBe("T");
    expect(railBucket("“Quoted”")).toBe("Q");
    expect(railBucket("Blanton's")).toBe("B");
    expect(railBucket("")).toBe("#");
    expect(railBucket("日本酒")).toBe("#");
  });
});

describe("buildLetterRail", () => {
  const counts = [
    { bucket: "#", firstRowId: 1, firstGroupKey: "g1", before: 0 },
    { bucket: "A", firstRowId: 2, firstGroupKey: "g2", before: 3 },
    { bucket: "C", firstRowId: 3, firstGroupKey: "g3", before: 55 },
  ];
  it("puts # first when ascending, and gives each letter the page where it begins", () => {
    const rail = buildLetterRail(counts, 50, false);
    expect(rail.map((r) => r.label)).toEqual(["#", "A", "C"]);
    expect(rail.map((r) => r.page)).toEqual([1, 1, 2]);
    expect(rail[2]).toEqual({ label: "C", page: 2, rowId: 3, groupKey: "g3" });
  });
  it("runs Z–A with # last when descending, and drops letters with no row", () => {
    const rail = buildLetterRail([...counts].reverse(), 50, true);
    expect(rail.map((r) => r.label)).toEqual(["C", "A", "#"]);
  });
  it("puts a letter that starts exactly at a page edge on the next page", () => {
    expect(buildLetterRail([{ bucket: "B", firstRowId: 9, firstGroupKey: null, before: 50 }], 50, false)[0]!.page).toBe(2);
  });
});

describe("buildValueRail", () => {
  const at = (rows: number[]) => (tick: number) => {
    const i = rows.findIndex((v) => v >= tick);
    return i < 0 ? null : { before: i, rowId: i + 100 };
  };
  it("spans the data's range in steps of 10 for proof and drops ticks with no row", () => {
    const rail = buildValueRail("proof", 23, 131.8, at([23, 90, 100, 131.8]), 50, false);
    expect(rail.map((r) => r.label)).toEqual(["20", "30", "40", "50", "60", "70", "80", "90", "100", "110", "120", "130", "140"].filter((l) => at([23, 90, 100, 131.8])(Number(l)) !== null));
    expect(rail[0]!.label).toBe("20");
    expect(rail.at(-1)!.label).toBe("130");
  });
  it("runs highest first when descending", () => {
    const rows = [130, 100, 60];
    const down = (tick: number) => {
      const i = rows.findIndex((v) => v <= tick);
      return i < 0 ? null : { before: i, rowId: i };
    };
    const rail = buildValueRail("proof", 60, 130, down, 50, true);
    expect(rail[0]!.label).toBe("130");
    expect(Number(rail.at(-1)!.label)).toBeLessThan(Number(rail[0]!.label));
  });
  it("uses the fixed ladder for MSRP (the symbol is added where it is shown)", () => {
    expect(MSRP_TICKS).toEqual([10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300, 400, 500]);
    const rail = buildValueRail("msrp", 12, 80, at([12, 22, 45, 80]), 50, false);
    expect(rail.map((r) => r.label)).toEqual(["15", "20", "25", "30", "40", "50", "60", "75"].filter((l) => at([12, 22, 45, 80])(Number(l)) !== null));
  });
});

describe("railCaption", () => {
  const s = (over: object) => ({ ...DEFAULT_LIST_STATE, ...over });
  it("names what the rail jumps by, or nothing", () => {
    expect(railCaption(s({ group: "brand" }))).toBe("Brand");
    expect(railCaption(s({ group: "brand", sort: "details" }))).toBe("Brand");
    expect(railCaption(s({ group: "category" }))).toBeNull();
    expect(railCaption(s({ group: "none", sort: "name" }))).toBe("Label");
    expect(railCaption(s({ group: "none", sort: "brand" }))).toBe("Brand");
    expect(railCaption(s({ group: "none", sort: "proof" }))).toBe("Proof");
    expect(railCaption(s({ group: "none", sort: "msrp" }))).toBe("MSRP");
    for (const sort of ["details", "category", "bottles"]) expect(railCaption(s({ group: "none", sort }))).toBeNull();
  });
});
