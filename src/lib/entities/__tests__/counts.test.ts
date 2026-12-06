import { describe, expect, it } from "vitest";
import { COUNT_FILTER_KEY, isCountedResource } from "../counts";

describe("isCountedResource", () => {
  it.each([
    "companies", "brands", "distilleries", "mashbills",
    "finishes", "ingredients", "stores", "cooperages",
  ])("accepts %s", (key) => {
    expect(isCountedResource(key)).toBe(true);
  });

  it.each(["categories", "tags", "toString", "constructor", ""])("rejects %s", (key) => {
    expect(isCountedResource(key)).toBe(false);
  });
});

describe("COUNT_FILTER_KEY", () => {
  it("maps each resource to the bottle filter that defines its bottles", () => {
    // Pinned literally: the entity pages build their preset from this map, and the seeded e2e data cannot tell two keys apart (every example row has id 1).
    expect(COUNT_FILTER_KEY).toEqual({
      companies: "companyIds",
      brands: "brandIds",
      distilleries: "distilleryIds",
      mashbills: "mashbillIds",
      finishes: "finishIds",
      ingredients: "ingredientIds",
      stores: "storeIds",
      cooperages: "cooperageIds",
    });
  });
});
