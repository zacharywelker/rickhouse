import { describe, expect, it } from "vitest";
import { listDetails, mainGrain, type DetailsInput } from "../list-details";

const base: DetailsInput = {
  slug: "bourbon", parentSlug: "american-whiskey", fieldGroup: "whiskey", proof: null,
  isBottledInBond: false, isCaskStrength: false, singleBarrel: false, peatStatus: null,
  isNas: false, ageText: null, isAged: null, tequilaClass: null, mezcalProduction: null, brandyGrade: null, brandyVintageYear: null,
  calvadosAppellation: null, ginStyle: null, amaroStyle: null, molassesOrCane: null,
  scotchRegions: null, originCountry: null, originRegion: null, ingredients: [], mainGrain: null, subtypeName: null, piscoStyle: null,
};
const d = (over: Partial<DetailsInput>) => listDetails({ ...base, ...over });

describe("mainGrain", () => {
  it("is the largest share, ties by input order, null for none", () => {
    expect(mainGrain([{ grain: "Corn", percent: 75 }, { grain: "Rye", percent: 15 }])).toBe("Corn");
    expect(mainGrain([{ grain: "Rye", percent: 50 }, { grain: "Corn", percent: 50 }])).toBe("Rye");
    expect(mainGrain([])).toBeNull();
  });
});

describe("American whiskey", () => {
  it("lists bond, cask strength, single barrel, age; origin is the state", () => {
    expect(d({ isBottledInBond: true, isCaskStrength: true, singleBarrel: true, ageText: "6 yr", originRegion: "Kentucky", originCountry: "USA" }))
      .toEqual({ facts: ["Bottled-in-Bond", "Cask Strength", "Single Barrel", "6 yr"], origin: "Kentucky" });
  });
  it("never says Straight and never Peated for American single malt", () => {
    const r = d({ slug: "american-single-malt", peatStatus: "peated", ageText: "NAS" });
    expect(r.facts).toEqual(["NAS"]);
  });
});

describe("Scotch and Irish", () => {
  it("Scotch: subtype, Peated, Cask Strength, age; origin from regions", () => {
    expect(d({ slug: "single-malt-scotch", parentSlug: "scotch", subtypeName: "Single Malt", peatStatus: "peated", isCaskStrength: true, ageText: "16 yr", scotchRegions: ["Islay"], originCountry: "Scotland" }))
      .toEqual({ facts: ["Single Malt", "Peated", "Cask Strength", "16 yr"], origin: "Islay" });
  });
  it("Irish: never Peated; origin is the country", () => {
    expect(d({ slug: "pot-still-irish-whiskey", parentSlug: "irish-whiskey", subtypeName: "Single Pot Still", peatStatus: "peated", ageText: "12 yr", originCountry: "Ireland" }))
      .toEqual({ facts: ["Single Pot Still", "12 yr"], origin: "Ireland" });
  });
});

describe("Canadian, Japanese, International, Flavored whisky", () => {
  it("Canadian: main grain, cask strength, single barrel, age", () => {
    expect(d({ slug: "canadian-whisky", parentSlug: "whiskey", mainGrain: "Rye", isCaskStrength: true, singleBarrel: true, ageText: "9 yr", originCountry: "Canada" }))
      .toEqual({ facts: ["Rye", "Cask Strength", "Single Barrel", "9 yr"], origin: "Canada" });
  });
  it("Japanese and International: no Single Barrel, no Peated", () => {
    expect(d({ slug: "japanese", parentSlug: "whiskey", mainGrain: "Barley", singleBarrel: true, peatStatus: "peated", ageText: "NAS", originCountry: "Japan" }))
      .toEqual({ facts: ["Barley", "NAS"], origin: "Japan" });
    expect(d({ slug: "international", parentSlug: "whiskey", singleBarrel: true, originCountry: "India" }).facts).toEqual([]);
  });
  it("Flavored whisky: flavor first, then age", () => {
    expect(d({ slug: "flavored-whisky", parentSlug: "whiskey", ingredients: [{ kind: "flavor", name: "honey" }], ageText: "NAS", originCountry: "USA" }))
      .toEqual({ facts: ["Honey", "NAS"], origin: "USA" });
  });
});

describe("Rum", () => {
  const rum = { slug: "rum", parentSlug: null, fieldGroup: "rum" as const, originCountry: "Jamaica" };
  it("base, age only if aged, then the strength tier from proof", () => {
    expect(d({ ...rum, ingredients: [{ kind: "rum_base", name: "Molasses" }], isAged: true, ageText: "8 yr", proof: "114" }))
      .toEqual({ facts: ["Molasses", "8 yr", "Overproof"], origin: "Jamaica" });
  });
  it("unaged rum has no age fact", () => {
    expect(d({ ...rum, molassesOrCane: "Molasses", isAged: false, ageText: "NAS" }).facts).toEqual(["Molasses"]);
  });
  it("Navy Strength at 108 proof", () => {
    expect(d({ ...rum, molassesOrCane: "Molasses", proof: "108" }).facts).toEqual(["Molasses", "Navy Strength"]);
  });
  it("agricole and cachaça are fixed to Cane Juice", () => {
    expect(d({ ...rum, slug: "agricole", parentSlug: "rum" }).facts).toEqual(["Cane Juice"]);
    expect(d({ ...rum, slug: "cachaca", parentSlug: "rum", molassesOrCane: "Molasses" }).facts).toEqual(["Cane Juice"]);
  });
  it("spiced rum lists flavors, or just Spiced when there are none", () => {
    expect(d({ ...rum, slug: "spiced-rum", parentSlug: "rum", molassesOrCane: "Molasses" }).facts).toEqual(["Molasses", "Spiced"]);
    expect(d({ ...rum, slug: "spiced-rum", parentSlug: "rum", molassesOrCane: "Molasses", ingredients: [{ kind: "flavor", name: "vanilla" }, { kind: "flavor", name: "clove" }] }).facts)
      .toEqual(["Molasses", "Vanilla", "Clove"]);
  });
});

describe("Agave", () => {
  const agave = { parentSlug: "agave", fieldGroup: "agave" as const };
  it("tequila: class only, no origin", () => {
    expect(d({ ...agave, slug: "tequila", tequilaClass: "extra-anejo", originCountry: "Mexico", originRegion: "Jalisco" }))
      .toEqual({ facts: ["Extra Añejo"], origin: null });
  });
  it("mezcal: production, class, maguey; origin is the state", () => {
    expect(d({ ...agave, slug: "mezcal", mezcalProduction: "ancestral", tequilaClass: "joven", ingredients: [{ kind: "maguey", name: "Espadín" }], originRegion: "Oaxaca", originCountry: "Mexico" }))
      .toEqual({ facts: ["Ancestral", "Joven", "Espadín"], origin: "Oaxaca" });
  });
});

describe("Brandy", () => {
  const brandy = { parentSlug: "brandy", fieldGroup: "brandy" as const };
  it("cognac designation, origin region else country", () => {
    expect(d({ ...brandy, slug: "cognac", brandyGrade: "VSOP", originCountry: "France", originRegion: "Cognac" }))
      .toEqual({ facts: ["VSOP"], origin: "Cognac" });
    expect(d({ ...brandy, slug: "cognac", brandyGrade: "XO", originCountry: "France" }).origin).toBe("France");
  });
  it("armagnac Millésime adds its year", () => {
    expect(d({ ...brandy, slug: "armagnac", brandyGrade: "Millésime", brandyVintageYear: 1998 }).facts).toEqual(["Millésime 1998"]);
  });
  it("calvados: appellation then designation", () => {
    expect(d({ ...brandy, slug: "calvados", calvadosAppellation: "pays-d-auge", brandyGrade: "XO" }).facts).toEqual(["Pays d'Auge", "XO"]);
  });
  it("eau de vie shows the fruit; apple brandy and pisco show nothing", () => {
    expect(d({ ...brandy, slug: "eau-de-vie", ingredients: [{ kind: "distillate", name: "pear" }], originCountry: "Switzerland" }))
      .toEqual({ facts: ["Pear"], origin: "Switzerland" });
    expect(d({ ...brandy, slug: "apple", ingredients: [{ kind: "distillate", name: "apple" }] }).facts).toEqual([]);
    expect(d({ ...brandy, slug: "pisco" }).facts).toEqual([]);
    expect(d({ ...brandy, slug: "pisco", piscoStyle: "Acholado", originCountry: "Peru" })).toEqual({ facts: ["Acholado"], origin: "Peru" });
  });
});

describe("Gin, vodka, amaro, liqueur, others", () => {
  it("gin: style, Aged if aged; genever: class", () => {
    expect(d({ slug: "gin", parentSlug: null, fieldGroup: "gin", ginStyle: "London Dry", isAged: true, originCountry: "England" }))
      .toEqual({ facts: ["London Dry", "Aged"], origin: "England" });
    expect(d({ slug: "genever", parentSlug: "gin", fieldGroup: "gin", ginStyle: "Oude" }).facts).toEqual(["Oude"]);
  });
  it("vodka base; flavored vodka shows the flavor, Citron as Citrus", () => {
    expect(d({ slug: "vodka", parentSlug: null, fieldGroup: "vodka", ingredients: [{ kind: "vodka_base", name: "potato" }] }).facts).toEqual(["Potato"]);
    expect(d({ slug: "flavored-vodka", parentSlug: "vodka", fieldGroup: "vodka", ingredients: [{ kind: "flavor", name: "Citron" }] }).facts).toEqual(["Citrus"]);
  });
  it("every liqueur subcategory lists its flavor and origin, and Cream only for the cream liqueur", () => {
    for (const slug of ["fruit-liqueur", "anise-liqueur", "nut-liqueur", "herbal-liqueur", "chocolate-liqueur", "coffee-liqueur"]) {
      expect(d({ slug, parentSlug: "liqueur", fieldGroup: "liqueur", ingredients: [{ kind: "flavor", name: "cherry" }], originCountry: "Italy" }), slug)
        .toEqual({ facts: ["Cherry"], origin: "Italy" });
    }
  });
  it("amaro style, origin region else country", () => {
    expect(d({ slug: "amaro", parentSlug: null, fieldGroup: "amaro", amaroStyle: "Alpine", originCountry: "Italy", originRegion: "Piedmont" }))
      .toEqual({ facts: ["Alpine"], origin: "Piedmont" });
  });
  it("liqueur flavor, plus Cream for a cream liqueur", () => {
    expect(d({ slug: "liqueur", parentSlug: null, fieldGroup: "liqueur", ingredients: [{ kind: "flavor", name: "orange" }] }).facts).toEqual(["Orange"]);
    expect(d({ slug: "cream-liqueur", parentSlug: "liqueur", fieldGroup: "liqueur", ingredients: [{ kind: "flavor", name: "coffee" }] }).facts).toEqual(["Coffee", "Cream"]);
  });
  it("absinthe and akvavit list botanicals; shochu its base with the prefecture", () => {
    expect(d({ slug: "absinthe", parentSlug: "other", fieldGroup: "other", ingredients: [{ kind: "botanical", name: "wormwood" }, { kind: "botanical", name: "anise" }] }).facts).toEqual(["Wormwood", "Anise"]);
    expect(d({ slug: "shochu", parentSlug: "other", fieldGroup: "other", ingredients: [{ kind: "vodka_base", name: "sweet potato" }], originRegion: "Kagoshima", originCountry: "Japan" }))
      .toEqual({ facts: ["Sweet Potato"], origin: "Kagoshima" });
  });
});

describe("robustness", () => {
  it("an unknown slug returns nothing and does not throw", () => {
    expect(d({ slug: "mystery", parentSlug: "nowhere", fieldGroup: "other" })).toEqual({ facts: [], origin: null });
  });
  it("blank inputs never produce empty strings in facts", () => {
    const r = d({ ageText: "", originRegion: "", ingredients: [{ kind: "flavor", name: "" }], mainGrain: "" });
    expect(r.facts.every((f) => f.trim() !== "")).toBe(true);
    expect(r.origin).toBeNull();
  });
});
