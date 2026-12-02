import { describe, expect, it } from "vitest";
import { recordChanges } from "@/lib/housekeeping/missing-record-changes";

/** The keys a pill is allowed to write, as the fix sees them. */
const PILL_KEYS: Record<string, string[]> = {
  "labels:msrp": ["msrp"],
  "labels:proof": ["proof"],
  "labels:age": ["ageYears", "ageMonths", "isNas"],
  "bottles:price": ["pricePaid", "acquisition"],
  "bottles:store": ["storeId"],
  "bottles:date": ["dateAcquired"],
};

describe("labels msrp", () => {
  it("keeps the trimmed text", () => {
    expect(recordChanges("labels", "msrp", { msrp: "  55 " })).toEqual({ raw: { msrp: "55" } });
  });

  it("refuses a blank value", () => {
    expect(recordChanges("labels", "msrp", { msrp: "   " })).toEqual({ error: "Enter the MSRP." });
  });

  it("refuses 21 characters as too long", () => {
    expect(recordChanges("labels", "msrp", { msrp: "x".repeat(21) })).toEqual({ error: "That is too long." });
  });

  it("says blank, not too long, when the key is missing", () => {
    expect(recordChanges("labels", "msrp", {})).toEqual({ error: "Enter the MSRP." });
  });
});

describe("labels proof", () => {
  it("keeps the trimmed text", () => {
    expect(recordChanges("labels", "proof", { proof: " 80 " })).toEqual({ raw: { proof: "80" } });
  });

  it("refuses a blank value", () => {
    expect(recordChanges("labels", "proof", { proof: "" })).toEqual({ error: "Enter the proof." });
  });

  it("refuses 21 characters as too long", () => {
    expect(recordChanges("labels", "proof", { proof: "9".repeat(21) })).toEqual({ error: "That is too long." });
  });

  it("says blank, not too long, when the key is missing", () => {
    expect(recordChanges("labels", "proof", {})).toEqual({ error: "Enter the proof." });
  });
});

describe("labels age", () => {
  it("writes years only as text", () => {
    expect(recordChanges("labels", "age", { ageYears: "4" })).toEqual({ raw: { ageYears: "4" } });
  });

  it("writes months only as a number", () => {
    expect(recordChanges("labels", "age", { ageMonths: "30" })).toEqual({ raw: { ageMonths: 30 } });
    expect(recordChanges("labels", "age", { ageMonths: "30" })).toEqual({ raw: { ageMonths: expect.any(Number) } });
  });

  it("writes both when both are given", () => {
    expect(recordChanges("labels", "age", { ageYears: "4", ageMonths: "6" })).toEqual({ raw: { ageYears: "4", ageMonths: 6 } });
  });

  it("asks for an age when neither is given", () => {
    expect(recordChanges("labels", "age", {})).toEqual({ error: "Enter an age, or say it is NAS." });
  });

  it("treats nas: true as NAS", () => {
    expect(recordChanges("labels", "age", { nas: true })).toEqual({ raw: { isNas: true } });
  });

  it("does not treat nas: \"true\" as NAS", () => {
    expect(recordChanges("labels", "age", { nas: "true" })).toEqual({ error: "Enter an age, or say it is NAS." });
  });

  it.each(["abc", "1.5"])("refuses months %s as not a whole number", (months) => {
    expect(recordChanges("labels", "age", { ageMonths: months })).toEqual({ error: "Months are a whole number." });
  });

  it("refuses NAS when the form hides isNas", () => {
    const result = recordChanges("labels", "age", { nas: true }, new Set(["isNas"]));
    expect(result).toEqual({ error: "That kind of label has no NAS setting. Enter its age instead." });
  });

  it("refuses years when the form hides ageYears", () => {
    expect(recordChanges("labels", "age", { ageYears: "4" }, new Set(["ageYears"]))).toEqual({
      error: "This label takes its age in months, not years.",
    });
  });

  it("refuses months when the form hides ageMonths", () => {
    expect(recordChanges("labels", "age", { ageMonths: "6" }, new Set(["ageMonths"]))).toEqual({
      error: "This label takes its age in years, not months.",
    });
  });

  it("still writes months when only ageYears is hidden", () => {
    expect(recordChanges("labels", "age", { ageMonths: "6" }, new Set(["ageYears"]))).toEqual({ raw: { ageMonths: 6 } });
  });

  it("never writes an unknown key", () => {
    const result = recordChanges("labels", "age", { ageYears: "4", ownerId: 9, isStraight: true, name: "x" });
    expect(result).toEqual({ raw: { ageYears: "4" } });
  });
});

describe("bottles price", () => {
  it("writes the price paid", () => {
    expect(recordChanges("bottles", "price", { pricePaid: "55" })).toEqual({ raw: { pricePaid: "55" } });
  });

  it("writes only acquisition for a gift", () => {
    expect(recordChanges("bottles", "price", { gift: true })).toEqual({ raw: { acquisition: "gift" } });
  });

  it("ignores any price sent alongside a gift", () => {
    expect(recordChanges("bottles", "price", { gift: true, pricePaid: "55" })).toEqual({ raw: { acquisition: "gift" } });
  });

  it("refuses a blank price and mentions the gift option", () => {
    const result = recordChanges("bottles", "price", { pricePaid: "" });
    expect(result).toEqual({ error: "Enter the price, or say it was a gift." });
    expect(result).toMatchObject({ error: expect.stringContaining("gift") });
  });

  it("does not treat gift: \"yes\" as a gift", () => {
    const result = recordChanges("bottles", "price", { gift: "yes" });
    expect(result).toEqual({ error: "Enter the price, or say it was a gift." });
  });
});

describe("bottles store", () => {
  it("writes the store id as a number", () => {
    expect(recordChanges("bottles", "store", { storeId: "12" })).toEqual({ raw: { storeId: 12 } });
  });

  it.each(["0", "-3", "abc", ""])("refuses %j with 'Choose a store.'", (storeId) => {
    expect(recordChanges("bottles", "store", { storeId })).toEqual({ error: "Choose a store." });
  });
});

describe("bottles date", () => {
  it("accepts a real ISO date", () => {
    expect(recordChanges("bottles", "date", { dateAcquired: "2024-05-01" })).toEqual({ raw: { dateAcquired: "2024-05-01" } });
  });

  it.each(["2024-02-30", "05/01/2024", ""])("refuses %j with 'Enter the date'", (dateAcquired) => {
    expect(recordChanges("bottles", "date", { dateAcquired })).toEqual({ error: "Enter the date it was acquired." });
  });
});

describe("unknown tab and field", () => {
  it.each([
    ["labels", "price"],
    ["bottles", "msrp"],
    ["labels", "store"],
    ["bottles", "age"],
  ])("refuses %s/%s as not making sense", (tab, field) => {
    expect(recordChanges(tab as "labels" | "bottles", field, { msrp: "5", pricePaid: "5", storeId: "1", ageYears: "4" })).toEqual({
      error: "That request did not make sense. Reload the page and try again.",
    });
  });
});

describe("raw only ever holds the pill's own keys", () => {
  const bags: Record<string, unknown>[] = [
    { msrp: "5", proof: "99", ageYears: "4", ageMonths: "6", nas: true, pricePaid: "9", gift: true, storeId: "3", dateAcquired: "2024-01-02", ownerId: 9, isStraight: true, name: "x" },
    { msrp: "", proof: "", ageYears: "", ageMonths: "", pricePaid: "", storeId: "", dateAcquired: "", ownerId: 9 },
  ];
  const cases: Array<[tab: "labels" | "bottles", field: string]> = [
    ["labels", "msrp"],
    ["labels", "proof"],
    ["labels", "age"],
    ["bottles", "price"],
    ["bottles", "store"],
    ["bottles", "date"],
  ];

  for (const [tab, field] of cases) {
    it.each(bags.map((bag, i) => [i, bag]))(`${tab}/${field} with values bag %i`, (_i, bag) => {
      const result = recordChanges(tab, field, bag as Record<string, unknown>);
      if ("raw" in result) {
        const allowed = PILL_KEYS[`${tab}:${field}`];
        for (const key of Object.keys(result.raw)) expect(allowed).toContain(key);
      }
    });
  }
});

describe("a date that is not a date", () => {
  it("is refused plainly, never thrown", () => {
    for (const date of ["2026-13-01", "2024-00-10", "2024-02-30", "0000-00-00"]) {
      expect(() => recordChanges("bottles", "date", { dateAcquired: date })).not.toThrow();
      expect(recordChanges("bottles", "date", { dateAcquired: date })).toEqual({ error: "Enter the date it was acquired." });
    }
  });
});
