import { describe, expect, it } from "vitest";
import {
  comparisonAge,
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
    expressionId: 1,
    brand: "Brand",
    name: "Bourbon",
    barrelNumber: "097",
    proof: "100",
    average: null,
    status: "owned",
    fillPct: 100,
    mashbillIds: [4],
    distilleryIds: [2],
    ingredientIds: [],
    places: ["kentucky|us"],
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
      shelfMatches(rows, { kind: "mashbill", id: 4 }, 1).map((b) => b.id),
    ).toEqual([4]);
  });
  it("uses recorded recipe identity, not coincidentally equal inferred proportions", () => {
    expect(shelfMatches([bottle], { kind: "mashbill", id: 5 })).toEqual([]);
    expect(
      shelfMatches([bottle], { kind: "place", place: "kentucky|us" }),
    ).toEqual([bottle]);
    expect(shelfMatches([bottle], { kind: "place", place: "" })).toEqual([]);
  });
});

describe("age connections", () => {
  const unknown = {
    ageYears: null,
    ageMonths: null,
    ageDays: null,
    ageStatement: null,
  };
  const age = (facts: typeof unknown | Record<string, unknown>) =>
    comparisonAge({ ...unknown, ...facts }, "american", "whiskey");
  it("matches the same recorded duration across years, months and simple statements", () => {
    const six = age({ ageYears: "6" });
    expect(age({ ageMonths: 72 })?.key).toBe(six?.key);
    expect(age({ ageStatement: "6 years old" })?.key).toBe(six?.key);
    expect(age({ ageYears: "6", ageMonths: 1 })?.key).not.toBe(six?.key);
  });
  it("does not turn an age range or inferred minimum into a recorded exact age", () => {
    expect(age({ ageStatement: "2–10 years", ageYears: "2" })?.key).not.toBe(
      age({ ageYears: "2" })?.key,
    );
    expect(age({ isBottledInBond: true })?.key).not.toBe(
      age({ ageYears: "4" })?.key,
    );
    expect(age({ isBottledInBond: true })?.key).toBe(
      age({ isStraight: true, isNas: true })?.key,
    );
    expect(age({ isBottledInBond: true })?.reason).toContain(
      "inferred minimum",
    );
    expect(age(unknown)).toBeNull();
    expect(age({ ageStatement: "NAS" })).toBeNull();
  });
});

describe("age comparisons across spirit types", () => {
  const facts = {
    ageYears: "6",
    ageMonths: null,
    ageDays: null,
    ageStatement: "8 years",
  };
  it("follows the age actually displayed for each spirit", () => {
    expect(comparisonAge(facts, "american", "whiskey")?.key).toBe(
      "recorded:96:0",
    );
    expect(comparisonAge(facts, "other", "rum")?.key).toBe("recorded:72:0");
    expect(comparisonAge({ ...facts, isNas: true }, "gin", "gin")).toBeNull();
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
