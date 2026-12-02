import { describe, expect, it } from "vitest";
import { labelNeedsDistillery, labelNeedsMashbill } from "@/lib/housekeeping/missing-link-rules";

describe("labelNeedsDistillery", () => {
  it.each([
    [false, false, true],
    [false, true, false],
    [true, false, false],
    [true, true, false],
  ] as const)("checks isNdp=%s and hasDistillery=%s", (isNdp, hasDistillery, expected) => {
    expect(labelNeedsDistillery({ isNdp, hasDistillery })).toBe(expected);
  });
});

describe("labelNeedsMashbill", () => {
  it.each([
    ["whiskey", true],
    ["rum", false],
    ["gin", false],
    ["agave", false],
    ["brandy", false],
    ["vodka", false],
    ["amaro", false],
    ["liqueur", false],
    ["other", true],
  ] as const)("uses the real mashbill picker rule for %s", (fieldGroup, expected) => {
    expect(labelNeedsMashbill({ fieldGroup, singleMalt: false, hasMashbill: false, anyUndisclosed: false })).toBe(expected);
    expect(labelNeedsMashbill({ fieldGroup, singleMalt: true, hasMashbill: false, anyUndisclosed: false })).toBe(false);
  });

  it.each([
    [false, false, true],
    [false, true, false],
    [true, false, false],
    [true, true, false],
  ] as const)("checks hasMashbill=%s and anyUndisclosed=%s", (hasMashbill, anyUndisclosed, expected) => {
    expect(labelNeedsMashbill({ fieldGroup: "whiskey", singleMalt: false, hasMashbill, anyUndisclosed })).toBe(expected);
  });
});

describe("ingredient-only spirits in the other group", () => {
  const base = { fieldGroup: "other" as const, singleMalt: false, hasMashbill: false, anyUndisclosed: false };

  it("are never asked for a mashbill: the picker draws nothing for absinthe, akvavit and shochu", () => {
    for (const kind of ["absinthe", "akvavit", "shochu"] as const) expect(labelNeedsMashbill({ ...base, kind }), kind).toBe(false);
  });

  it("keeps the answer for an unknown kind or any other kind of the group", () => {
    expect(labelNeedsMashbill({ ...base })).toBe(true);
    expect(labelNeedsMashbill({ ...base, kind: null })).toBe(true);
    expect(labelNeedsMashbill({ ...base, kind: "international" })).toBe(true);
    // The kind only matters in the "other" group.
    expect(labelNeedsMashbill({ ...base, fieldGroup: "whiskey", kind: "absinthe" })).toBe(true);
  });
});
