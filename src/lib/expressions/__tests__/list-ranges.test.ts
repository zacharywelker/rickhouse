import { describe, expect, it } from "vitest";
import { formatAgeRange, formatMsrpRange, formatProofRange, mergeRange, rangeSortValue } from "../list-ranges";

describe("mergeRange: a vintage with a blank value inherits the label's", () => {
  it("spans the vintages, counting a blank one as the label's value", () => {
    expect(mergeRange(124.7, [129, 126.8, null])).toEqual({ min: 124.7, max: 129 });
  });

  it("is the label's own value when it has no vintages", () => {
    expect(mergeRange(90, [])).toEqual({ min: 90, max: 90 });
  });

  it("is empty when nothing has a value", () => {
    expect(mergeRange(null, [null])).toEqual({ min: null, max: null });
    expect(mergeRange(null, [])).toEqual({ min: null, max: null });
  });

  it("is a single value, not a range, for one vintage that equals the label", () => {
    const r = mergeRange(90, [90]);
    expect(r).toEqual({ min: 90, max: 90 });
    expect(formatProofRange(r)).toBe("90");
  });

  it("uses only the vintages that have a value when the label has none", () => {
    expect(mergeRange(null, [null, 118.2, 104])).toEqual({ min: 104, max: 118.2 });
  });
});

describe("formatProofRange", () => {
  it("shows one decimal throughout a range when any member has one", () => {
    expect(formatProofRange({ min: 121.4, max: 129 })).toBe("121.4–129.0");
  });

  it("shows a whole single value plainly and a decimal one with its decimal", () => {
    expect(formatProofRange({ min: 93, max: 93 })).toBe("93");
    expect(formatProofRange({ min: 124.7, max: 124.7 })).toBe("124.7");
  });

  it("shows a whole-number range without decimals", () => {
    expect(formatProofRange({ min: 90, max: 118 })).toBe("90–118");
  });

  it("is null for no value", () => {
    expect(formatProofRange({ min: null, max: null })).toBeNull();
  });
});

describe("formatMsrpRange", () => {
  const usd = (n: number) => `$${n.toFixed(2)}`;
  it("is a single value, or a range when the values differ, or nothing", () => {
    expect(formatMsrpRange({ min: 64.99, max: 64.99 }, usd)).toBe("$64.99");
    expect(formatMsrpRange({ min: 89.99, max: 99.99 }, usd)).toBe("$89.99–$99.99");
    expect(formatMsrpRange({ min: null, max: null }, usd)).toBeNull();
  });

  it("uses whatever formatter the account's currency supplies", () => {
    expect(formatMsrpRange({ min: 5000, max: 6500 }, (n) => `¥${n}`)).toBe("¥5000–¥6500");
  });
});

describe("rangeSortValue: the top of the range when descending, the bottom when ascending", () => {
  it("picks the end that matches the direction", () => {
    const r = { min: 121.4, max: 129 };
    expect(rangeSortValue(r, true)).toBe(129);
    expect(rangeSortValue(r, false)).toBe(121.4);
  });

  it("is null for an empty range, so it sorts last either way", () => {
    expect(rangeSortValue({ min: null, max: null }, true)).toBeNull();
    expect(rangeSortValue({ min: null, max: null }, false)).toBeNull();
  });
});

describe("formatAgeRange", () => {
  const years = (n: number) => ({ years: n, isNas: false });
  const nas = { years: null, isNas: true };

  it("is one age when there is one", () => {
    expect(formatAgeRange(years(12), [])).toBe("12 yr");
  });

  it("is a range across the vintages", () => {
    expect(formatAgeRange(years(6), [years(7), years(6)])).toBe("6–7 yr");
  });

  it("puts NAS in front of the oldest age when vintages mix NAS and years", () => {
    expect(formatAgeRange(nas, [years(8), nas, nas])).toBe("NAS–8 yr");
  });

  it("lets a blank vintage inherit the label's NAS", () => {
    expect(formatAgeRange(nas, [years(8), null])).toBe("NAS–8 yr");
  });

  it("is just NAS when everything is NAS", () => {
    expect(formatAgeRange(nas, [])).toBe("NAS");
    expect(formatAgeRange(nas, [nas, nas])).toBe("NAS");
  });

  it("is null when there is no age at all", () => {
    expect(formatAgeRange({ years: null, isNas: false }, [])).toBeNull();
  });
});
