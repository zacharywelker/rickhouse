import { describe, expect, it } from "vitest";
import { resolveAgeMonths } from "../age-months";
import { compareBottles, type CompareBottle } from "../compare";

const f = (o: Partial<Parameters<typeof resolveAgeMonths>[0]> = {}) => ({
  ageYears: null,
  ageMonths: null,
  ageDays: null,
  ageStatement: null,
  ...o,
});
const bottle = (ageMonths: CompareBottle["ageMonths"]): CompareBottle => ({
  id: 1,
  components: [],
  ageMonths,
  finishIds: [],
  proof: null,
  pricePaid: null,
  rating: null,
});

describe("resolveAgeMonths", () => {
  it.each(["7–10 years", "7-10 years", "7 to 10 years", "10 – 7 years"])("range %s", (s) =>
    expect(resolveAgeMonths(f({ ageStatement: s }), true)).toEqual({ min: 84, max: 120 }),
  );
  it("point statement and numeric-only", () => {
    expect(resolveAgeMonths(f({ ageStatement: "10 years old" }), true)).toEqual({ min: 120, max: 120 });
    expect(resolveAgeMonths(f({ ageYears: "7" }), true)).toEqual({ min: 84, max: 84 });
  });
  it("a whiskey range statement beats the numeric age", () => {
    expect(resolveAgeMonths(f({ ageYears: "7", ageStatement: "7–10 years" }), true)).toEqual({ min: 84, max: 120 });
  });
  it("unparseable statements are unknown without a numeric age", () => {
    for (const s of ["NAS", "Unknown older stock", "no age statement"])
      expect(resolveAgeMonths(f({ ageStatement: s }), true)).toBeNull();
    expect(resolveAgeMonths(f(), true)).toBeNull();
  });
  it("Exact only does not match a range to a 7-year point; overlap is close", () => {
    const range = bottle(resolveAgeMonths(f({ ageYears: "7", ageStatement: "7–10 years" }), true));
    const seven = bottle(resolveAgeMonths(f({ ageYears: "7" }), true));
    expect(compareBottles(seven, range, { kind: "all" }, true).age.verdict).toBe("different");
    expect(compareBottles(seven, range, { kind: "all" }, false).age.verdict).toBe("close");
  });
});
