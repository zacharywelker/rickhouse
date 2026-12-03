import { describe, expect, it } from "vitest";
import { evidenceLine, MINIMUM_SIBLINGS, mostCommonId, siblingAgreement, type Agreement } from "@/lib/housekeeping/missing-suggestions";

describe("siblingAgreement", () => {
  it("requires three siblings by default and returns their sorted set", () => {
    expect(MINIMUM_SIBLINGS).toBe(3);
    expect(siblingAgreement([["2", "1"], ["2", "1"], ["2", "1"]])).toEqual({ kind: "agree", value: ["1", "2"], count: 3 });
  });

  it("has too few values with two identical siblings", () => {
    expect(siblingAgreement([["1"], ["1"]])).toEqual({ kind: "few", count: 2 });
  });

  it("has no values with no siblings or only empty siblings", () => {
    expect(siblingAgreement([])).toEqual({ kind: "few", count: 0 });
    expect(siblingAgreement([[], [], []])).toEqual({ kind: "few", count: 0 });
  });

  it("counts different sets and siblings carrying values", () => {
    expect(siblingAgreement([["1"], ["2"], ["1"]])).toEqual({ kind: "disagree", sets: 2, count: 3 });
  });

  it("ignores siblings with no keys", () => {
    expect(siblingAgreement([["1"], [], ["1"], [], ["1"]])).toEqual({ kind: "agree", value: ["1"], count: 3 });
  });

  it("ignores key order and repeats without mutating the siblings", () => {
    const siblings = Object.freeze([Object.freeze(["2", "1"]), Object.freeze(["1", "2", "1"]), Object.freeze(["2", "1"])]);
    expect(siblingAgreement(siblings)).toEqual({ kind: "agree", value: ["1", "2"], count: 3 });
    expect(siblings).toEqual([["2", "1"], ["1", "2", "1"], ["2", "1"]]);
  });

  it("compares the entire set rather than just shared keys", () => {
    expect(siblingAgreement([["1", "2"], ["1"], ["1", "2"]])).toEqual({ kind: "disagree", sets: 2, count: 3 });
  });

  it("keeps distinct keys separate even when they contain delimiters", () => {
    expect(siblingAgreement([["1,2"], ["1", "2"], ["1,2"]])).toEqual({ kind: "disagree", sets: 2, count: 3 });
  });

  it("supports a custom minimum of two", () => {
    expect(siblingAgreement([["1"], ["1"]], 2)).toEqual({ kind: "agree", value: ["1"], count: 2 });
    expect(siblingAgreement([["1"], ["2"]], 2)).toEqual({ kind: "disagree", sets: 2, count: 2 });
    expect(siblingAgreement([["1"]], 2)).toEqual({ kind: "few", count: 1 });
  });

  it("reports few before disagreement when too few siblings have values", () => {
    expect(siblingAgreement([["1"], [], ["2"]])).toEqual({ kind: "few", count: 2 });
  });
});

describe("evidenceLine", () => {
  it.each(["distillery", "mashbill"] as const)("describes every kind for %s", (thing) => {
    const input = { brand: "Example", thing };
    expect(evidenceLine({ kind: "agree", value: ["1"], count: 3 }, { ...input, valueText: "Example Reserve" })).toBe("3 of 3 other Example labels use Example Reserve");
    expect(evidenceLine({ kind: "disagree", sets: 2, count: 3 }, input)).toBe(`The other Example labels use 2 different ${thing === "distillery" ? "distilleries" : "mashbills"}`);
    expect(evidenceLine({ kind: "few", count: 0 }, input)).toBe("No other Example labels have one");
    expect(evidenceLine({ kind: "few", count: 1 }, input)).toBe("Only 1 other Example label has one");
    expect(evidenceLine({ kind: "few", count: 2 }, input)).toBe("Only 2 other Example labels have one");
  });

  it("never fails for want of value text, which is chosen while the page renders", () => {
    const agreement: Agreement = { kind: "agree", value: ["1"], count: 3 };
    // Never throws: this runs while the page renders. A value with nothing to show reads as "the same one".
    expect(evidenceLine(agreement, { brand: "Example", thing: "distillery" })).toBe("3 of 3 other Example labels use the same one");
    expect(evidenceLine(agreement, { brand: "Example", thing: "mashbill", valueText: "  " })).toBe("3 of 3 other Example labels use the same one");
  });
});

describe("mostCommonId", () => {
  it.each([
    [[9, 9, 2], 9],
    [[9, 2, 9, 2], 2],
    [[2, 9, 2, 9], 2],
    [[9, 2, 5], 2],
    [[7], 7],
    [[], null],
  ] as const)("chooses the most common id from %j, ties to the lowest", (ids, expected) => {
    expect(mostCommonId(ids)).toBe(expected);
  });
});
