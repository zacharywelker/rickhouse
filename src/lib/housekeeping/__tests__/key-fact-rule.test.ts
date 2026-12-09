import { describe, expect, it } from "vitest";
import { keyFactName, labelLacksKeyFact, type KeyFactInput } from "../missing-label-rules";

const base: KeyFactInput = {
  slug: "tequila", parentSlug: "agave", fieldGroup: "agave", tequilaClass: null, mezcalProduction: null, brandyGrade: null,
  calvadosAppellation: null, ginStyle: null, amaroStyle: null, isAged: null, molassesOrCane: null, ingredientKinds: new Set(),
};
const k = (over: Partial<KeyFactInput>): KeyFactInput => ({ ...base, ...over });

describe("key fact per spirit", () => {
  it("tequila needs its class", () => {
    expect(keyFactName(k({}))).toBe("Class");
    expect(labelLacksKeyFact(k({}))).toBe(true);
    expect(labelLacksKeyFact(k({ tequilaClass: "blanco" }))).toBe(false);
  });
  it("whiskey and apple brandy have none, so never lack one", () => {
    const whiskey = k({ slug: "bourbon", parentSlug: "american-whiskey", fieldGroup: "whiskey" });
    expect(keyFactName(whiskey)).toBeNull();
    expect(labelLacksKeyFact(whiskey)).toBe(false);
    const apple = k({ slug: "apple", parentSlug: "brandy", fieldGroup: "brandy" });
    expect(keyFactName(apple)).toBeNull();
    expect(labelLacksKeyFact(apple)).toBe(false);
  });
  it("brandy needs a designation, calvados an appellation", () => {
    expect(keyFactName(k({ slug: "cognac", parentSlug: "brandy", fieldGroup: "brandy" }))).toBe("Designation");
    expect(labelLacksKeyFact(k({ slug: "cognac", parentSlug: "brandy", fieldGroup: "brandy", brandyGrade: "XO" }))).toBe(false);
    expect(keyFactName(k({ slug: "calvados", parentSlug: "brandy", fieldGroup: "brandy" }))).toBe("Appellation");
    expect(labelLacksKeyFact(k({ slug: "calvados", parentSlug: "brandy", fieldGroup: "brandy", calvadosAppellation: "aoc-calvados" }))).toBe(false);
  });
  it("gin needs a style and genever a class, both stored as the gin style", () => {
    expect(keyFactName(k({ slug: "gin", parentSlug: null, fieldGroup: "gin" }))).toBe("Style");
    expect(keyFactName(k({ slug: "genever", parentSlug: "gin", fieldGroup: "gin" }))).toBe("Class");
    expect(labelLacksKeyFact(k({ slug: "genever", parentSlug: "gin", fieldGroup: "gin", ginStyle: "Oude" }))).toBe(false);
  });
  it("amaro needs a style", () => {
    expect(labelLacksKeyFact(k({ slug: "amaro", parentSlug: null, fieldGroup: "amaro" }))).toBe(true);
    expect(labelLacksKeyFact(k({ slug: "amaro", parentSlug: null, fieldGroup: "amaro", amaroStyle: "Fernet" }))).toBe(false);
  });
  it("liqueur lacks it unless a flavor ingredient exists", () => {
    const liqueur = k({ slug: "liqueur", parentSlug: null, fieldGroup: "liqueur" });
    expect(keyFactName(liqueur)).toBe("Flavor");
    expect(labelLacksKeyFact(liqueur)).toBe(true);
    expect(labelLacksKeyFact({ ...liqueur, ingredientKinds: new Set(["flavor"]) })).toBe(false);
  });
  it("every liqueur subcategory needs a flavor", () => {
    const coffee = k({ slug: "coffee-liqueur", parentSlug: "liqueur", fieldGroup: "liqueur" });
    expect(keyFactName(coffee)).toBe("Flavor");
    expect(labelLacksKeyFact(coffee)).toBe(true);
    expect(labelLacksKeyFact({ ...coffee, ingredientKinds: new Set(["flavor"]) })).toBe(false);
  });
  it("vodka needs a base or a flavor", () => {
    const vodka = k({ slug: "vodka", parentSlug: null, fieldGroup: "vodka" });
    expect(keyFactName(vodka)).toBe("Base");
    expect(labelLacksKeyFact(vodka)).toBe(true);
    expect(labelLacksKeyFact({ ...vodka, ingredientKinds: new Set(["vodka_base"]) })).toBe(false);
    expect(labelLacksKeyFact({ ...vodka, ingredientKinds: new Set(["flavor"]) })).toBe(false);
  });
  it("absinthe needs botanicals; shochu a base", () => {
    expect(keyFactName(k({ slug: "absinthe", parentSlug: "other", fieldGroup: "other" }))).toBe("Botanicals");
    expect(labelLacksKeyFact(k({ slug: "absinthe", parentSlug: "other", fieldGroup: "other", ingredientKinds: new Set(["botanical"]) }))).toBe(false);
    expect(keyFactName(k({ slug: "shochu", parentSlug: "other", fieldGroup: "other" }))).toBe("Base");
  });
  it("rum, and flavored or spiced rum, need a base; agricole and cachaça never do (the base is fixed)", () => {
    const rum = k({ slug: "rum", parentSlug: null, fieldGroup: "rum" });
    expect(keyFactName(rum)).toBe("Base");
    expect(labelLacksKeyFact(rum)).toBe(true);
    expect(labelLacksKeyFact({ ...rum, molassesOrCane: "Molasses" })).toBe(false);
    expect(labelLacksKeyFact({ ...rum, ingredientKinds: new Set(["rum_base"]) })).toBe(false);
    expect(labelLacksKeyFact({ ...rum, slug: "spiced-rum", parentSlug: "rum" })).toBe(true);
    for (const slug of ["agricole", "cachaca"]) expect(labelLacksKeyFact({ ...rum, slug, parentSlug: "rum" })).toBe(false);
  });
  it("an unknown slug has no key fact and does not throw", () => {
    expect(keyFactName(k({ slug: "mystery", parentSlug: null, fieldGroup: "other" }))).toBeNull();
  });
});
