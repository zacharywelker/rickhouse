import { describe, expect, it } from "vitest";
import type { LabelDoc } from "@/lib/expressions/label-search";
import type { NavSearchData, OwnedBottle } from "../search";
import { journalPick, type PickPhotos } from "../journal-pick";

function label(id: number, brand: string, name: string, overrides: Partial<LabelDoc> = {}): LabelDoc {
  return {
    id, brand, name, categoryId: 1, category: "Bourbon", fieldGroup: "whiskey",
    categoryPath: [{ id: 1, name: "Bourbon" }, { id: 2, name: "American Whiskey" }],
    distilleries: [], finishes: [], upc: null, ttbIds: [], proof: null, bottles: 0, ...overrides,
  };
}

function bottle(id: number, expressionId: number, overrides: Partial<OwnedBottle> = {}): OwnedBottle {
  return {
    id, expressionId, brand: "Elijah Craig", name: "Barrel Proof", category: "Bourbon",
    proof: null, isOpen: false, fillPct: 100, dateOpened: null, ...overrides,
  };
}

const data: NavSearchData = {
  labels: [label(1, "Elijah Craig", "Barrel Proof"), label(2, "Elijah Craig", "Small Batch"), label(3, "Other", "Reserve")],
  ownedBottles: [
    bottle(11, 1, { isOpen: true, fillPct: 65, dateOpened: "2026-11-02" }),
    bottle(12, 1), bottle(13, 3),
  ],
  brands: [], distilleries: [], groups: [],
};
const noPhotos: PickPhotos = { labels: new Map(), bottles: new Map() };
const variants = new Map([[11, "Batch A"], [12, "Binny's pick · Barrel 12"]]);

describe("journalPick", () => {
  it("returns all owned bottles with variants, state and opened dates", () => {
    expect(journalPick(data, "barrel proof", variants, noPhotos)).toEqual([{
      id: 1, brand: "Elijah Craig", name: "Barrel Proof", categoryId: 1, categoryName: "Bourbon", categoryGroup: "whiskey", thumbPath: null, thumbIsCutout: null,
      bottles: [
        { id: 11, variant: "Batch A", isOpen: true, fillPct: 65, dateOpened: "2026-11-02", thumbPath: null, thumbIsCutout: null },
        { id: 12, variant: "Binny's pick · Barrel 12", isOpen: false, fillPct: 100, dateOpened: null, thumbPath: null, thumbIsCutout: null },
      ],
    }]);
  });

  it("includes labels without owned bottles", () => {
    expect(journalPick(data, "small batch", variants, noPhotos)).toEqual([{
      id: 2, brand: "Elijah Craig", name: "Small Batch", categoryId: 1, categoryName: "Bourbon", categoryGroup: "whiskey", thumbPath: null, thumbIsCutout: null, bottles: [],
    }]);
  });

  it.each(["ELIJAH CRAIG BARREL PROOF", "elijah craig barrel proof", "ElIjAh CrAiG BaRrEl PrOoF"])("matches brand and name case-insensitively: %s", (query) => {
    expect(journalPick(data, query, variants, noPhotos).map((row) => row.id)).toEqual([1]);
  });

  it("never attaches another label's bottle", () => {
    const result = journalPick(data, "elijah", variants, noPhotos);
    expect(result.find((row) => row.id === 1)?.bottles.map((row) => row.id)).toEqual([11, 12]);
    expect(result.find((row) => row.id === 2)?.bottles).toEqual([]);
  });

  it.each(["", "   ", "!!"])("returns no suggestions for %j", (query) => {
    expect(journalPick(data, query, variants, noPhotos)).toEqual([]);
  });

  it("keeps only the first eight labels in search hit order", () => {
    const labels = Array.from({ length: 10 }, (_, i) => label(100 + i, "Matching", `Label ${9 - i}`));
    expect(journalPick({ ...data, labels }, "matching", variants, noPhotos).map((row) => row.id))
      .toEqual([109, 108, 107, 106, 105, 104, 103, 102]);
  });

  it("uses Standard when a bottle's variant is unknown", () => {
    expect(journalPick(data, "barrel proof", new Map(), noPhotos)[0]?.bottles.map((row) => row.variant)).toEqual(["Standard", "Standard"]);
  });

  it("omits matches found only through the distillery", () => {
    const labels = [label(4, "Eagle Rare", "Ten Year", { distilleries: ["Buffalo Trace"] })];
    expect(journalPick({ ...data, labels }, "buffalo", variants, noPhotos)).toEqual([]);
  });

  it("uses the stored field group when the root's display name differs", () => {
    const labels = [label(5, "Island", "Reserve", {
      category: "Aged Rum", fieldGroup: "rum", categoryPath: [{ id: 8, name: "Aged Rum" }, { id: 9, name: "Cane Spirits" }],
    })];
    expect(journalPick({ ...data, labels }, "island", variants, noPhotos)[0]?.categoryGroup).toBe("rum");
  });

  it("copies the label's category id for wheel lookup", () => {
    const labels = [label(5, "Island", "Reserve", { categoryId: 8 })];
    expect(journalPick({ ...data, labels }, "island", variants, noPhotos)[0]?.categoryId).toBe(8);
  });

  it("carries each label's and bottle's photo path, null when it has none", () => {
    const photos: PickPhotos = { labels: new Map([[1, { path: "labels/thumbs/a.webp", isCutout: false }]]), bottles: new Map([[11, { path: "bottles/thumbs/b.webp", isCutout: true }]]) };
    const [row] = journalPick(data, "barrel proof", variants, photos);
    expect(row?.thumbPath).toBe("labels/thumbs/a.webp");
    expect(row?.bottles.map((b) => b.thumbPath)).toEqual(["bottles/thumbs/b.webp", null]);
    expect([row?.thumbIsCutout, ...(row?.bottles.map((b) => b.thumbIsCutout) ?? [])]).toEqual([false, true, null]);
  });
});
