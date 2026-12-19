import { describe, expect, it } from "vitest";
import {
  isInferredRecipe,
  mashbillHoverKey,
  opinionScope,
  shelfMatches,
  summarizeOpinion,
  type ShelfBottle,
} from "../model";

describe("opinion scope", () => {
  const standard = {
    id: 1,
    releaseId: null,
    isSingleBarrel: false,
    isSingleBarrelPick: false,
  };
  it("uses bottle before vintage before label, including always-single-barrel labels", () => {
    expect(opinionScope(standard)).toBe("label");
    expect(opinionScope({ ...standard, releaseId: 7 })).toBe("vintage");
    expect(
      opinionScope({ ...standard, releaseId: 7, isSingleBarrelPick: true }),
    ).toBe("bottle");
    expect(opinionScope(standard, true)).toBe("bottle");
    expect(opinionScope()).toBe("label");
  });
  it("excludes unrated notes only from average and counts each flavor once per tasting", () => {
    const summary = summarizeOpinion([
      {
        id: 1,
        bottleId: 1,
        tastedOn: "2026-12-01",
        rating: "8",
        tags: ["oak", "oak"],
        overall: null,
        nose: null,
        palate: null,
        finish: null,
      },
      {
        id: 2,
        bottleId: 2,
        tastedOn: "2026-12-02",
        rating: null,
        tags: ["oak", "cherry"],
        overall: null,
        nose: null,
        palate: null,
        finish: null,
      },
      {
        id: 3,
        bottleId: 2,
        tastedOn: "2026-12-03",
        rating: "0",
        tags: [],
        overall: null,
        nose: null,
        palate: null,
        finish: null,
      },
    ]);
    expect(summary.average).toBe(4);
    expect(summary.rated).toBe(2);
    expect(summary.flavors).toEqual([
      { word: "oak", count: 2 },
      { word: "cherry", count: 1 },
    ]);
    expect(summarizeOpinion([]).average).toBeNull();
  });
});
describe("shelf connections", () => {
  it("highlights equal disclosed recipes across different source records without equating secrets", () => {
    const a = {
      id: 1,
      grains: [
        { grain: "Corn", percent: "75.0" },
        { grain: "Rye", percent: "25" },
      ],
    };
    const b = {
      id: 2,
      grains: [
        { grain: "rye", percent: "25.00" },
        { grain: "corn", percent: "75" },
      ],
    };
    expect(mashbillHoverKey(a)).toBe(mashbillHoverKey(b));
    expect(mashbillHoverKey({ ...a, isSecret: true })).not.toBe(
      mashbillHoverKey({ ...b, isSecret: true }),
    );
    expect(mashbillHoverKey({ ...a, isPartial: true })).not.toBe(
      mashbillHoverKey(b),
    );
  });
  const bottle: ShelfBottle = {
    id: 1,
    brand: "Brand",
    name: "Bourbon",
    barrelNumber: "097",
    proof: "100",
    average: null,
    status: "owned",
    fillPct: 100,
    ingredientIds: [],
    components: [],
    finishIds: [],
    ageMonths: null,
    pricePaid: null,
  };
  it("excludes the current bottle, historical bottles and open bottles at zero", () => {
    const rows = [
      bottle,
      { ...bottle, id: 2, status: "killed" },
      { ...bottle, id: 3, status: "open", fillPct: 0 },
      { ...bottle, id: 4, status: "open", fillPct: 50 },
    ];
    expect(
      shelfMatches(rows, { kind: "proof", proof: "100" }, 1).map((b) => b.id),
    ).toEqual([4]);
  });
  it("matches proof numerically and bond only when recorded", () => {
    expect(shelfMatches([bottle], { kind: "proof", proof: "100.0" })).toEqual([bottle]);
    expect(shelfMatches([bottle], { kind: "proof", proof: "90" })).toEqual([]);
    expect(shelfMatches([bottle], { kind: "bond" })).toEqual([]);
    const bonded = { ...bottle, isBottledInBond: true };
    expect(shelfMatches([bonded], { kind: "bond" })).toEqual([bonded]);
  });
});

describe("isInferredRecipe", () => {
  it("is true for any of secret, generic or partial", () => {
    expect(isInferredRecipe({})).toBe(false);
    expect(isInferredRecipe({ isSecret: true })).toBe(true);
    expect(isInferredRecipe({ isGeneric: true })).toBe(true);
    expect(isInferredRecipe({ isPartial: true })).toBe(true);
  });
});
