import { describe, expect, it } from "vitest";
import { columnFitsAny, columnFitsCategory, type CategoryShape } from "../relevance";
import { SHEET_COLUMNS } from "../sheet";

const whiskey: CategoryShape = { group: "whiskey", kind: "american" };
const vodka: CategoryShape = { group: "vodka", kind: "vodka" };
const tequila: CategoryShape = { group: "agave", kind: "tequila" };
const rum: CategoryShape = { group: "rum", kind: "other" };
const singleMalt: CategoryShape = { group: "whiskey", kind: "scotch", slug: "single-malt-scotch" };
const gin: CategoryShape = { group: "gin", kind: "gin" };

const fits = (category: CategoryShape) => new Set(SHEET_COLUMNS.filter((c) => columnFitsCategory(c, category)).map((c) => c.id));

describe("columnFitsCategory", () => {
  it("keeps the fields every spirit has", () => {
    for (const category of [whiskey, vodka, tequila, rum, gin]) {
      for (const id of ["brand", "name", "category", "sizeMl", "proof", "msrp", "status", "pricePaid", "store"]) expect(fits(category).has(id), `${id} for ${category.group}`).toBe(true);
    }
  });

  it("drops what a category never uses", () => {
    expect(fits(vodka).has("mashbills")).toBe(false);
    expect(fits(vodka).has("ageYears")).toBe(false);
    expect(fits(whiskey).has("tequilaClass")).toBe(false);
    expect(fits(whiskey).has("ginStyle")).toBe(false);
    expect(fits(tequila).has("mashbills")).toBe(false);
  });

  it("drops Mashbill for the single-malt categories, which the form does not offer it for", () => {
    expect(fits(singleMalt).has("mashbills")).toBe(false);
    expect(fits({ ...singleMalt, slug: "blended-scotch-whisky" }).has("mashbills")).toBe(true);
    expect(fits(whiskey).has("mashbills")).toBe(true);
  });

  it("keeps what a category can use once a switch is on", () => {
    // Aged rum has an age and a single barrel; the sheet's rows may not have the switch on yet.
    expect(fits(rum).has("ageYears")).toBe(true);
    expect(fits(rum).has("singleBarrel")).toBe(true);
    expect(fits(gin).has("ginStyle")).toBe(true);
    expect(fits(tequila).has("tequilaClass")).toBe(true);
  });

  it("follows the first column for the age boxes shown together", () => {
    const months = SHEET_COLUMNS.find((c) => c.id === "ageMonths")!;
    expect(columnFitsCategory(months, whiskey)).toBe(true);
    expect(columnFitsCategory(months, vodka)).toBe(false);
  });
});

describe("columnFitsAny", () => {
  const column = (id: string) => SHEET_COLUMNS.find((c) => c.id === id)!;
  it("shows everything when no category is chosen", () => {
    expect(columnFitsAny(column("mashbills"), [])).toBe(true);
  });
  it("shows the union of the chosen categories", () => {
    expect(columnFitsAny(column("mashbills"), [vodka])).toBe(false);
    expect(columnFitsAny(column("mashbills"), [vodka, whiskey])).toBe(true);
    expect(columnFitsAny(column("tequilaClass"), [vodka, whiskey])).toBe(false);
    expect(columnFitsAny(column("tequilaClass"), [vodka, whiskey, tequila])).toBe(true);
  });
});
