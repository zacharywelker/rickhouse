import { describe, expect, it } from "vitest";
import { agePresentation, displayedAge } from "../age-presentation";
import { differsFromInherited } from "../overrides";

const none = { ageStatement: null, ageYears: null, ageMonths: null, ageDays: null };
const years = (y: string) => ({ ...none, ageYears: y });

describe("agePresentation", () => {
  it("shows a tequila class when there is no numeric age", () => {
    expect(agePresentation(none, "tequila", "reposado", null, false, false)).toBe("Reposado");
    expect(agePresentation(none, "tequila", "blanco", null, false, false)).toBe("Blanco");
  });

  it("shows a brandy grade", () => {
    expect(agePresentation(none, "cognac", null, "XO", false, false)).toBe("XO");
  });

  it("shows NAS for gin that is NAS, and not otherwise", () => {
    expect(agePresentation(none, "gin", null, null, true, true)).toBe("NAS");
    expect(agePresentation(none, "gin", null, null, false, true)).toBeNull();
  });

  it("shows a numeric age", () => {
    expect(agePresentation(years("12"), "american", null, null, false, false)).toBe("12y");
  });
});

describe("age difference through agePresentation", () => {
  const differs = (bottle: string | null, inherited: string | null) => differsFromInherited({ bottle, inherited });

  it("flags a Reposado override on a Blanco label", () => {
    expect(differs(agePresentation(none, "tequila", "reposado", null, false, false), agePresentation(none, "tequila", "blanco", null, false, false))).toBe(true);
  });
  it("flags a brandy grade override", () => {
    expect(differs(agePresentation(none, "cognac", null, "XO", false, false), agePresentation(none, "cognac", null, "VSOP", false, false))).toBe(true);
  });
  it("flags a gin NAS override", () => {
    expect(differs(agePresentation(none, "gin", null, null, true, true), agePresentation(none, "gin", null, null, false, true))).toBe(true);
  });
  it("flags a plain numeric override", () => {
    expect(differs(agePresentation(years("8"), "american", null, null, false, false), agePresentation(years("4"), "american", null, null, false, false))).toBe(true);
  });
  it("does not flag a bottle that overrides nothing", () => {
    const same = agePresentation(years("4"), "american", null, null, false, false);
    expect(differs(same, same)).toBe(false);
    expect(differs(agePresentation(none, "tequila", "blanco", null, false, false), agePresentation(none, "tequila", "blanco", null, false, false))).toBe(false);
  });
  it("flags a set age where the label has none, but not a missing bottle age", () => {
    expect(differs(agePresentation(years("4"), "american", null, null, false, false), null)).toBe(true);
    expect(differs(null, "4y")).toBe(false);
  });
});

describe("age difference through displayedAge (whiskey)", () => {
  type Facts = Parameters<typeof agePresentation>[0];
  const flags = { isStraight: false, isNas: false, isBottledInBond: false };
  const shown = (facts: Facts, f = flags) => displayedAge("whiskey", facts, "american", null, null, f.isNas, false, f);
  const differs = (bottle: Facts, inherited: Facts) => differsFromInherited({ bottle: shown(bottle), inherited: shown(inherited) });
  const stated = (statement: string) => ({ ...years("4"), ageStatement: statement });

  it("flags a different statement even when both carry the same numeric age", () => {
    expect(differs(stated("4–8 years"), stated("4–6 years"))).toBe(true);
  });
  it("does not flag the same statement on both sides", () => {
    expect(differs(stated("4–6 years"), stated("4–6 years"))).toBe(false);
  });
  it("flags a plain numeric override", () => {
    expect(differs(years("8"), years("4"))).toBe(true);
  });
  it("does not flag a whiskey with no age on either side", () => {
    expect(differs(none, none)).toBe(false);
    expect(shown(none)).toBeNull();
  });
  it("shows an inferred minimum for a straight NAS whiskey, as the page does", () => {
    expect(shown(none, { isStraight: true, isNas: true, isBottledInBond: false })).toBe("4 yrs");
  });
  it("keeps non-whiskey groups on agePresentation", () => {
    expect(displayedAge("agave", none, "tequila", "reposado", null, false, false, flags)).toBe("Reposado");
  });
});
