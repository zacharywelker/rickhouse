import { describe, expect, it } from "vitest";
import { columnsFor, DEFAULT_HIDDEN, normaliseView, SHEET_COLUMNS, sheetRows, type SheetBottle, type SheetColumn, type SheetContext, type SheetLabel } from "../sheet";

const label = (over: Partial<SheetLabel> & Pick<SheetLabel, "id" | "brand" | "name">): SheetLabel =>
  ({
    category: "Bourbon", categoryId: 1, fieldGroup: "whiskey", proof: "100.0", sizeMl: 750, msrp: null,
    isCaskStrength: false, isBottledInBond: false, isStraight: false, isNas: false, isAged: false,
    ageStatement: null, ageYears: null, ageMonths: null, ageDays: null, bottleCount: 0,
    links: { distilleries: [], mashbills: [], finishes: [] },
    ...over,
  }) as unknown as SheetLabel;

const bottle = (over: Partial<SheetBottle> & Pick<SheetBottle, "id" | "expressionId">): SheetBottle => ({
  status: "owned", pricePaid: null, storeName: null, storeId: null, releaseId: null, expressionNameId: null, dateAcquired: null, isSingleBarrel: false, isSingleBarrelPick: false,
  pickName: null, releaseYear: null, location: null, notes: null, sizeMl: null, proof: null, ageYears: null, ageMonths: null, ageDays: null, ageStatement: null, ageYearsSource: "entered",
  acquisition: "purchase", batch: null, pickedBy: null, barrelNumber: null, bottleCount: null, warehouse: null, rickFloor: null, barrelFilledOn: null, bottledOn: null, ginIsNas: null, tequilaClass: null, brandyGrade: null, fillPct: 100, isOpen: false, dateOpened: null, dateKilled: null, isFavorite: false,
  ...over,
});

const ctx: SheetContext = { currency: "USD", kinds: { 1: "american" } };
const column = (id: string): SheetColumn => SHEET_COLUMNS.find((c) => c.id === id)!;
const cell = (id: string, row: { label: SheetLabel; bottle: SheetBottle | null }) => column(id).cell({ key: "k", ...row }, ctx);

describe("normaliseView", () => {
  it("keeps one view on, and turns both on if neither is asked for", () => {
    expect(normaliseView({ labels: false, bottles: true })).toEqual({ labels: false, bottles: true });
    expect(normaliseView({ labels: true, bottles: false })).toEqual({ labels: true, bottles: false });
    expect(normaliseView({ labels: false, bottles: false })).toEqual({ labels: true, bottles: true });
    expect(normaliseView(null)).toEqual({ labels: true, bottles: true });
  });
});

describe("columnsFor", () => {
  const ids = (view: { labels: boolean; bottles: boolean }, hidden: ReadonlySet<string> = new Set(), oneCategory = false) => columnsFor(view, hidden, oneCategory).map((c) => c.id);

  it("drops the columns the scope leaves out, but never Brand, Label or Category", () => {
    const both = { labels: true, bottles: true };
    const inScope = (c: SheetColumn) => c.id !== "mashbills" && c.id !== "category" && c.id !== "brand";
    const shown = columnsFor(both, new Set(), false, inScope).map((c) => c.id);
    expect(shown).not.toContain("mashbills");
    expect(shown).toEqual(expect.arrayContaining(["brand", "name", "category"]));
    expect(columnsFor(both, new Set(), false).map((c) => c.id)).toContain("mashbills");
  });

  it("always shows Brand and Label, even when they are hidden", () => {
    expect(ids({ labels: true, bottles: true }, new Set(["brand", "name"])).slice(0, 2)).toEqual(["brand", "name"]);
  });

  it("follows the shelf order, label facts then the bottle's own", () => {
    expect(ids({ labels: true, bottles: true }, DEFAULT_HIDDEN)).toEqual([
      "brand", "name", "category", "releaseId", "singleBarrel", "privateSelection", "sizeMl", "proof", "abv", "ageYears", "ageMonths", "ageDays", "ageStatement",
      "designation", "distilleries", "mashbills", "finishes", "msrp", "pricePaid", "store", "dateAcquired", "status",
    ]);
  });

  it("has one Proof, Age and Size column, and none for the bottle's own", () => {
    const all = ids({ labels: true, bottles: true });
    for (const gone of ["ownProof", "ownAgeYears", "ownAgeMonths", "ownAgeDays", "ownSize"]) expect(all).not.toContain(gone);
  });

  it("with Bottles off, shows the label's columns and a count of bottles", () => {
    const labelsOnly = ids({ labels: true, bottles: false }, DEFAULT_HIDDEN);
    expect(labelsOnly).toContain("bottleCount");
    expect(labelsOnly).toContain("msrp");
    expect(labelsOnly).not.toContain("pricePaid");
  });

  it("with Labels off, shows Brand, Label and the bottle's columns only", () => {
    const bottlesOnly = ids({ labels: false, bottles: true }, DEFAULT_HIDDEN);
    expect(bottlesOnly).toEqual(["brand", "name", "releaseId", "singleBarrel", "privateSelection", "sizeMl", "proof", "abv", "ageYears", "ageMonths", "ageDays", "ageStatement", "pricePaid", "store", "dateAcquired", "status"]);
  });

  it("keeps a column the person hid hidden", () => {
    expect(ids({ labels: true, bottles: true }, new Set(["finishes"]))).not.toContain("finishes");
  });

  it("keeps Category shown unless one category is filtered", () => {
    const both = { labels: true, bottles: true };
    expect(ids(both, new Set(["category"]), false)).toContain("category");
    expect(ids(both, new Set(["category"]), true)).not.toContain("category");
    expect(ids(both, new Set(), true)).toContain("category");
  });

  it("leaves Category out with Labels off, whether one category is filtered or not", () => {
    expect(ids({ labels: false, bottles: true }, new Set(), true)).not.toContain("category");
    expect(ids({ labels: false, bottles: true }, new Set(), false)).not.toContain("category");
  });
});

describe("sheetRows", () => {
  const labels = [label({ id: 2, brand: "Weller", name: "12 Antique" }), label({ id: 1, brand: "Four Roses", name: "Single Barrel" }), label({ id: 3, brand: "four roses", name: "Small Batch" })];
  const bottles = [bottle({ id: 10, expressionId: 2 }), bottle({ id: 11, expressionId: 1 }), bottle({ id: 12, expressionId: 2 }), bottle({ id: 13, expressionId: 99 })];

  it("is one row per bottle with Bottles on, ordered by brand and label so a label's bottles sit together", () => {
    const rows = sheetRows({ labels: true, bottles: true }, labels, bottles);
    expect(rows.map((r) => r.key)).toEqual(["b11", "b10", "b12"]);
    expect(rows.map((r) => r.label.name)).toEqual(["Single Barrel", "12 Antique", "12 Antique"]);
  });

  it("leaves out a bottle whose label is not in the set", () => {
    expect(sheetRows({ labels: true, bottles: true }, labels, bottles).some((r) => r.bottle?.id === 13)).toBe(false);
  });

  it("is one row per label with Bottles off, case-insensitively by brand then name", () => {
    const rows = sheetRows({ labels: true, bottles: false }, labels, bottles);
    expect(rows.map((r) => r.key)).toEqual(["l1", "l3", "l2"]);
    expect(rows.every((r) => r.bottle === null)).toBe(true);
  });
});

describe("cells", () => {
  const l = label({ id: 1, brand: "Four Roses", name: "Single Barrel", proof: "100.0", sizeMl: 750, msrp: "49.99", isCaskStrength: true, isBottledInBond: true });

  it("shows a label's own facts", () => {
    expect(cell("proof", { label: l, bottle: null })).toEqual({ text: "100" });
    expect(cell("sizeMl", { label: l, bottle: null })).toEqual({ text: "750 mL" });
    expect(cell("designation", { label: l, bottle: null })).toEqual({ text: "Cask Strength · Bottled in Bond" });
    expect(cell("msrp", { label: l, bottle: null })).toEqual({ text: "$49.99" });
  });

  it("shows a dash where there is no value", () => {
    const bare = label({ id: 2, brand: "B", name: "N", proof: null });
    expect(cell("proof", { label: bare, bottle: null })).toEqual({ text: "—", muted: true });
    expect(cell("designation", { label: bare, bottle: null })).toEqual({ text: "—", muted: true });
    expect(cell("msrp", { label: bare, bottle: null })).toEqual({ text: "—", muted: true });
  });

  it("shows a bottle's own value with a B marker, and the label's with none when the bottle has none of its own", () => {
    expect(cell("proof", { label: l, bottle: bottle({ id: 1, expressionId: 1 }) })).toEqual({ text: "100" });
    expect(cell("proof", { label: l, bottle: bottle({ id: 1, expressionId: 1, proof: "104.2" }) })).toEqual({ text: "104.2", marker: "B" });
    expect(cell("sizeMl", { label: l, bottle: bottle({ id: 1, expressionId: 1, sizeMl: 375 }) })).toEqual({ text: "375 mL", marker: "B" });
    expect(cell("sizeMl", { label: l, bottle: bottle({ id: 1, expressionId: 1 }) })).toEqual({ text: "750 mL" });
  });

  it("shows a bottle's price, store, date and single-barrel facts", () => {
    const b = bottle({ id: 1, expressionId: 1, pricePaid: "47.00", storeName: "Binny's", dateAcquired: "2025-09-20", isSingleBarrel: true, isSingleBarrelPick: true });
    expect(cell("pricePaid", { label: l, bottle: b })).toEqual({ text: "$47.00" });
    expect(cell("store", { label: l, bottle: b })).toEqual({ text: "Binny's" });
    expect(cell("dateAcquired", { label: l, bottle: b })).toEqual({ text: "Sep 20, 2025" });
    expect(cell("singleBarrel", { label: l, bottle: b })).toEqual({ text: "Yes" });
    expect(cell("privateSelection", { label: l, bottle: b })).toEqual({ text: "Yes" });
    // They are two separate flags: a private selection can be a blend of barrels, and a single barrel need not be a selection.
    expect(cell("singleBarrel", { label: l, bottle: bottle({ id: 2, expressionId: 1, isSingleBarrelPick: true }) }).text).not.toBe("Yes");
    expect(cell("privateSelection", { label: l, bottle: bottle({ id: 2, expressionId: 1, isSingleBarrelPick: true }) })).toEqual({ text: "Yes" });
    expect(cell("privateSelection", { label: l, bottle: bottle({ id: 3, expressionId: 1, isSingleBarrel: true }) }).text).not.toBe("Yes");
  });

  it("shows no mashbill for a spirit that has none", () => {
    const rum = label({ id: 3, brand: "R", name: "Rum", fieldGroup: "rum" });
    expect(cell("mashbills", { label: rum, bottle: null })).toEqual({ text: "—", muted: true });
  });

  it("reads a label's age from its statement or parts, and nothing for vodka", () => {
    expect(cell("ageYears", { label: label({ id: 4, brand: "B", name: "Gin", fieldGroup: "gin", isAgedGin: true, ageYears: "12.0" }), bottle: null })).toEqual({ text: "12" });
    expect(cell("ageMonths", { label: label({ id: 4, brand: "B", name: "Gin", fieldGroup: "gin", isAgedGin: true, ageYears: "12.0", ageMonths: 6 }), bottle: null })).toEqual({ text: "6" });
    expect(cell("ageYears", { label: label({ id: 5, brand: "B", name: "Vodka", fieldGroup: "vodka" }), bottle: null })).toMatchObject({ text: "—", muted: true });
  });
});
