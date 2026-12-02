import { describe, expect, it } from "vitest";
import { hiddenFields } from "@/lib/expressions/rules";
import {
  asksForPurchaseDetails,
  BOTTLE_STATUSES_LEFT_OUT,
  coveredByVintages,
  labelAsksForAge,
  labelLacksAge,
  type AgeInput,
} from "@/lib/housekeeping/missing-label-rules";

const whiskey: AgeInput = { group: "whiskey", kind: "american", slug: null, isAgedGin: false, values: {} };

describe("label age rules", () => {
  it.each(["whiskey", "brandy", "other"] as const)("lists a blank age for %s", (group) => {
    const input = { ...whiskey, group, kind: null };
    expect(labelAsksForAge(input)).toBe(true);
    expect(labelLacksAge(input)).toBe(true);
  });

  it.each([false, true])("never asks vodka for an age even with aged toggles %s", (aged) => {
    const input: AgeInput = { ...whiskey, group: "vodka", kind: "vodka", isAgedGin: aged, values: { isAged: aged } };
    expect(labelAsksForAge(input)).toBe(false);
    expect(labelLacksAge(input)).toBe(false);
  });

  it.each(["rum", "amaro", "liqueur"] as const)("asks %s only with the aged toggle on", (group) => {
    for (const isAged of [undefined, null, false, true]) {
      const input = { ...whiskey, group, kind: null, values: { isAged } };
      expect(labelAsksForAge(input)).toBe(isAged === true);
      expect(labelLacksAge(input)).toBe(isAged === true);
    }
  });

  it.each([false, true])("asks gin for an age only when isAgedGin is %s", (isAgedGin) => {
    const input: AgeInput = { ...whiskey, group: "gin", kind: "gin", isAgedGin, values: { isAged: true } };
    expect(labelAsksForAge(input)).toBe(isAgedGin);
    expect(labelLacksAge(input)).toBe(isAgedGin);
  });

  it("does not list an age marked NAS", () => {
    const input = { ...whiskey, values: { isNas: true } };
    expect(labelAsksForAge(input)).toBe(true);
    expect(labelLacksAge(input)).toBe(false);
  });

  it.each([
    [{ ageStatement: "NAS" }, false],
    [{ ageStatement: "12 Year" }, false],
    [{ ageStatement: "   " }, true],
    [{ ageYears: null, ageMonths: "", ageDays: "   ", ageStatement: null }, true],
    [{ ageYears: 12 }, false],
    [{ ageMonths: 6 }, false],
    [{ ageDays: 20 }, false],
    [{ ageYears: 0 }, false],
    [{ ageMonths: "0" }, false],
    [{ isNas: false }, true],
    [{ isNas: null }, true],
  ] as const)("checks the given age values %j", (values, expected) => {
    expect(labelLacksAge({ ...whiskey, values })).toBe(expected);
  });

  it("asks for tequila's months and days when years and statement are hidden", () => {
    const input: AgeInput = { ...whiskey, group: "agave", kind: "tequila", values: { tequilaClass: "blanco" } };
    const hidden = hiddenFields({ ...input, ginAged: input.isAgedGin });
    expect(hidden.has("ageYears")).toBe(true);
    expect(hidden.has("ageStatement")).toBe(true);
    expect(hidden.has("ageMonths")).toBe(false);
    expect(hidden.has("ageDays")).toBe(false);
    expect(labelAsksForAge(input)).toBe(true);
    expect(labelLacksAge(input)).toBe(true);
    expect(labelLacksAge({ ...input, values: { ...input.values, ageMonths: 2 } })).toBe(false);
    expect(labelLacksAge({ ...input, values: { ...input.values, ageDays: 10 } })).toBe(false);
  });

  it("never asks mezcal madurado en vidrio for an age", () => {
    const input: AgeInput = { ...whiskey, group: "agave", kind: "mezcal", values: { tequilaClass: "madurado-en-vidrio" } };
    const hidden = hiddenFields({ ...input, ginAged: input.isAgedGin });
    for (const field of ["ageYears", "ageMonths", "ageDays", "ageStatement"]) expect(hidden.has(field)).toBe(true);
    expect(labelAsksForAge(input)).toBe(false);
    expect(labelLacksAge(input)).toBe(false);
  });
});

describe("coveredByVintages", () => {
  it.each([
    [[], false],
    [[null], false],
    [[undefined], false],
    [[""], false],
    [["   "], false],
    [[12, null], false],
    [[12, undefined], false],
    [[12, " \t\n"], false],
    [[0], true],
    [[12, 0], true],
    [["12 Year", " NAS "], true],
  ] as const)("checks vintage values %j", (values, expected) => {
    expect(coveredByVintages(values)).toBe(expected);
  });
});

describe("asksForPurchaseDetails", () => {
  it.each([
    ["purchase", true], ["allocation", true], ["lottery", true], ["secondary", true],
    ["gift", false], ["trade", false], ["", false], [null, false], [undefined, false], ["bogus", false],
  ] as const)("checks acquisition %s", (acquisition, expected) => {
    expect(asksForPurchaseDetails(acquisition)).toBe(expected);
  });
});

it("leaves wishlist and sampled bottles out", () => {
  expect(BOTTLE_STATUSES_LEFT_OUT).toEqual(["wishlist", "sampled"]);
});

describe("solera rums", () => {
  const rum = (values: Record<string, unknown>) => ({ group: "rum" as const, kind: null, slug: "rum", isAgedGin: false, values });

  it("are not asked for an age here: a solera is aged as a range, edited on the label form", () => {
    expect(labelAsksForAge(rum({ isAged: true, isSolera: true }))).toBe(false);
    expect(labelLacksAge(rum({ isAged: true, isSolera: true }))).toBe(false);
    // The same rum without the solera choice is asked, as before.
    expect(labelLacksAge(rum({ isAged: true, isSolera: false }))).toBe(true);
    expect(labelLacksAge(rum({ isAged: true }))).toBe(true);
  });
});
