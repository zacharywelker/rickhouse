import { describe, expect, it } from "vitest";
import { DEFAULT_LIST_STATE, parseListState, serialiseListState } from "../list-types";

describe("label list state in the URL", () => {
  it("an empty query is the default and serialises to nothing", () => {
    expect(parseListState({})).toEqual(DEFAULT_LIST_STATE);
    expect(serialiseListState(DEFAULT_LIST_STATE)).toBe("");
    expect(DEFAULT_LIST_STATE).toMatchObject({ group: "brand", sort: "brand", desc: false, page: 1, pageSize: 50, incomplete: null });
  });

  it("parses every parameter exactly", () => {
    expect(parseListState({ group: "none", sort: "proof", dir: "desc", size: "100", page: "3", inc: "photo,fact", category: "1,2", brand: "5", q: "weller", style: "corn" })).toEqual({
      q: "weller", brandIds: [5], categoryIds: [1, 2], styles: ["corn"], incomplete: ["photo", "fact"], sort: "proof", desc: true, page: 3, pageSize: 100, group: "none",
    });
  });

  it("inc=any means any missing detail", () => {
    expect(parseListState({ inc: "any" }).incomplete).toBe("any");
  });

  it("drops unknown gap kinds and an inc with none left is off", () => {
    expect(parseListState({ inc: "photo,bogus" }).incomplete).toEqual(["photo"]);
    expect(parseListState({ inc: "bogus" }).incomplete).toBeNull();
  });

  it("falls back to defaults for unknown values", () => {
    const s = parseListState({ group: "weird", sort: "nope", size: "77", page: "-2" });
    expect(s).toMatchObject({ group: "brand", sort: "brand", pageSize: 50, page: 1 });
  });

  it("keeps old bookmarks working: sort=age is details, sort=name stays, cols is ignored", () => {
    expect(parseListState({ sort: "age" }).sort).toBe("details");
    expect(parseListState({ sort: "name" }).sort).toBe("name");
    expect(parseListState({ cols: "age,proof" })).toEqual(DEFAULT_LIST_STATE);
  });

  it("round-trips a full state and omits defaults", () => {
    const state = { q: "old", brandIds: [3, 4], categoryIds: [9], styles: ["wheated-bourbon", "unknown"], incomplete: ["msrp", "age"] as const, sort: "msrp" as const, desc: true, page: 2, pageSize: 250, group: "category" as const };
    const qs = serialiseListState({ ...state, incomplete: [...state.incomplete] });
    expect(parseListState(Object.fromEntries(new URLSearchParams(qs)))).toEqual({ ...state, incomplete: [...state.incomplete] });
    expect(serialiseListState({ ...DEFAULT_LIST_STATE, q: "x" })).toBe("q=x");
  });
});

describe("label list style filter in the URL", () => {
  it("round-trips under `style`, in catalog order, and leaves a plain view clean", () => {
    expect(serialiseListState(DEFAULT_LIST_STATE)).not.toContain("style");
    expect(serialiseListState({ ...DEFAULT_LIST_STATE, styles: ["unknown", "corn"] })).toBe(serialiseListState({ ...DEFAULT_LIST_STATE, styles: ["corn", "unknown"] }));
    expect(parseListState({ style: "unknown,rye-recipe-bourbon/high-rye,nope" }).styles).toEqual(["rye-recipe-bourbon/high-rye", "unknown"]);
    expect(parseListState({}).styles).toEqual([]);
  });
});
