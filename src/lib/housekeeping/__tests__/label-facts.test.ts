import { describe, expect, it } from "vitest";
import {
  KEEPABLE,
  chooseSurvivor,
  factOptions,
  factSideOf,
  factText,
  ageText,
  filledCount,
  isBlank,
  sameValue,
  sanitizeKeep,
  type FactSide,
  type KeepableFact,
} from "../label-facts";

/** A side where every fact is blank unless given a value. */
function side(values: Partial<Record<KeepableFact, unknown>>): FactSide {
  const out = {} as FactSide;
  for (const fact of KEEPABLE) {
    const value = values[fact] ?? null;
    out[fact] = { value, text: value === null ? null : String(value) };
  }
  return out;
}

describe("isBlank", () => {
  it("treats null, undefined and whitespace-only strings as blank", () => {
    expect(isBlank(null)).toBe(true);
    expect(isBlank(undefined)).toBe(true);
    expect(isBlank("")).toBe(true);
    expect(isBlank("  ")).toBe(true);
  });

  it("does not treat 0 or real text as blank", () => {
    expect(isBlank(0)).toBe(false);
    expect(isBlank("0")).toBe(false);
    expect(isBlank("x")).toBe(false);
  });
});

describe("sameValue", () => {
  it("ignores case and surrounding space", () => {
    expect(sameValue("Glenlivet", " glenlivet ")).toBe(true);
    expect(sameValue("Ab", "AB")).toBe(true);
  });

  it("compares a number with its text form", () => {
    expect(sameValue("100", 100)).toBe(true);
    expect(sameValue(100, "101")).toBe(false);
  });

  it("treats two blanks as the same and a blank against a value as different", () => {
    expect(sameValue(null, "")).toBe(true);
    expect(sameValue(undefined, "  ")).toBe(true);
    expect(sameValue(null, "null")).toBe(false);
    expect(sameValue("", "0")).toBe(false);
  });
});

describe("factOptions", () => {
  it("offers only the facts where the other side has a value that differs", () => {
    const survivor = side({ proof: 80, sizeMl: 700 });
    const other = side({ proof: 86, sizeMl: 700 });
    const options = factOptions(survivor, other);
    expect(options.map((o) => o.fact)).toEqual(["proof"]);
  });

  it("never offers a fact the other side lacks", () => {
    const survivor = side({ msrp: 40 });
    const other = side({ msrp: null, upc: "   " });
    expect(factOptions(survivor, other)).toEqual([]);
  });

  it("offers a fact the survivor lacks, and marks it take-by-default", () => {
    const survivor = side({ ageYears: null });
    const other = side({ ageYears: 12 });
    const option = factOptions(survivor, other)[0]!;
    expect(option.fact).toBe("ageYears");
    expect(option.takeByDefault).toBe(true);
    expect(option.label).toBe("Age (years)");
  });

  it("does not take a conflict by default", () => {
    const survivor = side({ proof: 80 });
    const other = side({ proof: 86 });
    const option = factOptions(survivor, other)[0]!;
    expect(option.takeByDefault).toBe(false);
    expect(option.survivor).toBe("80");
    expect(option.other).toBe("86");
  });

  it("does not offer values that only differ by case or space", () => {
    const survivor = side({ ageStatement: "Aged 12 Years" });
    const other = side({ ageStatement: " aged 12 years " });
    expect(factOptions(survivor, other)).toEqual([]);
  });

  it("follows KEEPABLE order", () => {
    const survivor = side({});
    const other = side({ upc: "1", categoryId: 3, proof: 90 });
    expect(factOptions(survivor, other).map((o) => o.fact)).toEqual([
      "categoryId",
      "proof",
      "upc",
    ]);
  });
});

describe("sanitizeKeep", () => {
  const offered: KeepableFact[] = ["proof", "msrp", "upc"];

  it("gives an empty list for anything that is not an array", () => {
    expect(sanitizeKeep(undefined, offered)).toEqual([]);
    expect(sanitizeKeep("proof", offered)).toEqual([]);
    expect(sanitizeKeep({ 0: "proof" }, offered)).toEqual([]);
  });

  it("drops junk entries", () => {
    expect(sanitizeKeep([null, 3, {}, "bogus", "proof"], offered)).toEqual(["proof"]);
  });

  it("drops entries that are not offered", () => {
    expect(sanitizeKeep(["sizeMl", "upc"], offered)).toEqual(["upc"]);
  });

  it("de-duplicates", () => {
    expect(sanitizeKeep(["upc", "upc", "proof", "upc"], offered)).toEqual(["proof", "upc"]);
  });

  it("returns entries in KEEPABLE order, not request order", () => {
    expect(sanitizeKeep(["upc", "msrp", "proof"], offered)).toEqual(["proof", "msrp", "upc"]);
  });
});

describe("filledCount", () => {
  it("counts non-blank facts, with 0 counting as filled", () => {
    expect(filledCount(side({ ageYears: 0, proof: 80 }))).toBe(2);
  });

  it("is 0 for a side with nothing filled", () => {
    expect(filledCount(side({ upc: "  " }))).toBe(0);
  });
});

describe("chooseSurvivor", () => {
  it("keeps the label with more bottles, whatever the filled count", () => {
    const a = { id: 9, bottles: 3, filled: 1 };
    const b = { id: 2, bottles: 1, filled: 7 };
    expect(chooseSurvivor(a, b)).toBe(9);
    expect(chooseSurvivor(b, a)).toBe(9);
  });

  it("breaks a bottle tie on filled facts", () => {
    const a = { id: 9, bottles: 2, filled: 3 };
    const b = { id: 2, bottles: 2, filled: 5 };
    expect(chooseSurvivor(a, b)).toBe(2);
    expect(chooseSurvivor(b, a)).toBe(2);
  });

  it("breaks a full tie on the lower id", () => {
    const a = { id: 9, bottles: 2, filled: 3 };
    const b = { id: 4, bottles: 2, filled: 3 };
    expect(chooseSurvivor(a, b)).toBe(4);
    expect(chooseSurvivor(b, a)).toBe(4);
  });
});

describe("factText and factSideOf", () => {
  it("reads numbers the way a person would and leaves blanks as null", () => {
    expect(factText("proof", "100.00")).toBe("100");
    expect(factText("proof", "101.5")).toBe("101.5");
    expect(factText("ageYears", "12.0")).toBe("12");
    expect(factText("msrp", "55")).toBe("$55.00");
    expect(factText("sizeMl", 750)).toBe("750 ml");
    expect(factText("upc", " 0123 ")).toBe("0123");
    expect(factText("proof", null)).toBeNull();
    expect(factText("ageStatement", "  ")).toBeNull();
  });

  it("shows the category by name, never its id", () => {
    expect(factText("categoryId", 7, "Bourbon")).toBe("Bourbon");
    expect(factText("categoryId", 7)).toBeNull();
    expect(factText("categoryId", null, "Bourbon")).toBeNull();
  });

  it("builds a side for every keepable fact, so the picker can compare any two labels", () => {
    const side = factSideOf({ proof: "90.00", categoryId: 3 }, "Rye");
    expect(Object.keys(side)).toEqual([...KEEPABLE]);
    expect(side.proof).toEqual({ value: "90.00", text: "90" });
    expect(side.categoryId).toEqual({ value: 3, text: "Rye" });
    expect(side.upc).toEqual({ value: null, text: null });
    expect(filledCount(side)).toBe(2);
  });
});

describe("age as a whole", () => {
  it("reads years, months and days together", () => {
    expect(ageText("8.0", 6, null)).toBe("8 years 6 months");
    expect(ageText(1, null, 1)).toBe("1 year 1 day");
    expect(ageText(null, 18, null)).toBe("18 months");
    expect(ageText(null, null, null)).toBeNull();
  });

  it("offers the age when only the months differ, or when only months are given", () => {
    const eight = factSideOf({ ageYears: "8.0" });
    const eightAndSix = factSideOf({ ageYears: "8.0", ageMonths: 6 });
    expect(factOptions(eight, eightAndSix).map((o) => o.fact)).toEqual(["ageYears"]);
    expect(factOptions(eight, eightAndSix)[0]).toMatchObject({ other: "8 years 6 months", survivor: "8 years", takeByDefault: false });
    const monthsOnly = factSideOf({ ageMonths: 18 });
    expect(factOptions(factSideOf({}), monthsOnly)[0]).toMatchObject({ fact: "ageYears", other: "18 months", takeByDefault: true });
    expect(factOptions(eight, factSideOf({ ageYears: "8" }))).toEqual([]);
  });
});
