import { describe, expect, it } from "vitest";
import { chipText, foldAll, foldToggleLabel, toggleFold, unfoldFor } from "../list-model";

describe("folding groups", () => {
  it("toggles one group without touching the others, and never mutates", () => {
    const start = Object.freeze({ a: true as const });
    const open = toggleFold(start, "b");
    expect(open).toEqual({ a: true, b: true });
    expect(toggleFold(open, "a")).toEqual({ b: true });
    expect(start).toEqual({ a: true });
  });

  it("Collapse All folds every group; Expand All, shown once all are folded, opens them", () => {
    const keys = ["a", "b", "c"];
    expect(foldToggleLabel({}, keys)).toBe("Collapse All");
    expect(foldToggleLabel({ a: true }, keys)).toBe("Collapse All");
    const folded = foldAll({ a: true }, keys);
    expect(folded).toEqual({ a: true, b: true, c: true });
    expect(foldToggleLabel(folded, keys)).toBe("Expand All");
    expect(foldAll(folded, keys)).toEqual({});
  });

  it("keeps the folds of groups that are not on this page when expanding", () => {
    expect(foldAll({ a: true, z: true }, ["a"])).toEqual({ z: true });
  });

  it("offers nothing when there are no group headings", () => {
    expect(foldToggleLabel({}, [])).toBeNull();
    expect(foldToggleLabel({ a: true }, [])).toBeNull();
  });

  it("a rail jump opens the group it lands in, and a jump with no group changes nothing", () => {
    expect(unfoldFor({ a: true, b: true }, "a")).toEqual({ b: true });
    const same = { a: true } as const;
    expect(unfoldFor(same, null)).toBe(same);
    expect(unfoldFor(same, "zzz")).toBe(same);
  });
});

describe("chip text", () => {
  it("names one selection and counts several", () => {
    expect(chipText("Category", [])).toEqual({ label: "Category", suffix: null, active: false });
    expect(chipText("Category", ["Scotch Whisky"])).toEqual({ label: "Category", suffix: "Scotch Whisky", active: true });
    expect(chipText("Brand", ["A", "B"])).toEqual({ label: "Brand", suffix: "2", active: true });
  });
  it("Incomplete reads any, a kind, or a count", () => {
    expect(chipText("Mashbill Style", [])).toEqual({ label: "Mashbill Style", suffix: null, active: false });
    expect(chipText("Mashbill Style", ["Wheated Bourbon"])).toEqual({ label: "Mashbill Style", suffix: "Wheated Bourbon", active: true });
    expect(chipText("Mashbill Style", ["Wheated Bourbon", "Unknown"])).toEqual({ label: "Mashbill Style", suffix: "2", active: true });
    expect(chipText("Incomplete", [], null)).toEqual({ label: "Incomplete", suffix: null, active: false });
    expect(chipText("Incomplete", [], "any")).toEqual({ label: "Incomplete", suffix: "Any", active: true });
    expect(chipText("Incomplete", ["Photo"], ["photo"])).toEqual({ label: "Incomplete", suffix: "Photo", active: true });
    expect(chipText("Incomplete", ["Photo", "MSRP"], ["photo", "msrp"])).toEqual({ label: "Incomplete", suffix: "2", active: true });
  });
});
