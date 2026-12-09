import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FAMILY_ORDER, categorySortRank, listCategory, paletteVar, type PaletteKey } from "../list-category";

// [slug, stored name, parent slug, parent stored name]: every slug in drizzle/0047_spirit_category_tree.sql and 0055_category_tree.sql.
type Row = [string, string, string | null, string | null];
const AMERICAN = ["american-whiskey", "American Whiskey"] as const;
const SCOTCH = ["scotch", "Scotch Whisky"] as const;
const IRISH = ["irish-whiskey", "Irish Whiskey"] as const;
const WHISKEY = ["whiskey", "Whiskey"] as const;

const ROWS: Array<{ row: Row; name: string; key: PaletteKey }> = [
  { row: ["bourbon", "Bourbon", ...AMERICAN], name: "Bourbon", key: "bourbon" },
  { row: ["rye", "Rye", ...AMERICAN], name: "Rye", key: "rye" },
  { row: ["tennessee", "Tennessee", ...AMERICAN], name: "Tennessee", key: "american-whiskey" },
  { row: ["american-single-malt", "American Single Malt", ...AMERICAN], name: "American Single Malt", key: "american-whiskey" },
  { row: ["corn-whiskey", "Corn Whiskey", ...AMERICAN], name: "Corn Whiskey", key: "american-whiskey" },
  { row: ["wheat-whiskey", "Wheat Whiskey", ...AMERICAN], name: "Wheat Whiskey", key: "american-whiskey" },
  { row: ["light-whiskey", "Light Whiskey", ...AMERICAN], name: "Light Whiskey", key: "american-whiskey" },
  { row: ["american-whiskey", "American Whiskey", null, null], name: "American Whiskey", key: "american-whiskey" },
  // Scotch and Irish stay broad: the subtype is shown in Details, so the Category column names the parent.
  { row: ["single-malt-scotch", "Single Malt Scotch Whisky", ...SCOTCH], name: "Scotch Whisky", key: "scotch" },
  { row: ["blended-malt-scotch", "Blended Malt Scotch Whisky", ...SCOTCH], name: "Scotch Whisky", key: "scotch" },
  { row: ["scotch", "Scotch Whisky", null, null], name: "Scotch Whisky", key: "scotch" },
  { row: ["pot-still-irish-whiskey", "Pot Still Irish Whiskey", ...IRISH], name: "Irish Whiskey", key: "irish-whiskey" },
  { row: ["irish-whiskey", "Irish Whiskey", null, null], name: "Irish Whiskey", key: "irish-whiskey" },
  { row: ["canadian-whisky", "Canadian Whisky", ...WHISKEY], name: "Canadian Whisky", key: "canadian-whiskey" },
  { row: ["japanese", "Japanese Whisky", ...WHISKEY], name: "Japanese Whisky", key: "japanese-whiskey" },
  { row: ["international", "Other International Whisky", ...WHISKEY], name: "Other International Whisky", key: "international-whiskey" },
  { row: ["flavored-whisky", "Flavored Whisky", ...WHISKEY], name: "Flavored Whisky", key: "international-whiskey" },
  { row: ["cachaca", "Cachaça", "rum", "Rum"], name: "Cachaça", key: "rum" },
  { row: ["agricole", "Rhum Agricole", "rum", "Rum"], name: "Rhum Agricole", key: "rum" },
  { row: ["spiced-rum", "Flavored / Spiced Rum", "rum", "Rum"], name: "Flavored / Spiced Rum", key: "rum" },
  { row: ["rum", "Rum", null, null], name: "Rum", key: "rum" },
  { row: ["tequila", "Tequila", "agave", "Agave"], name: "Tequila", key: "agave" },
  { row: ["mezcal", "Mezcal", "agave", "Agave"], name: "Mezcal", key: "agave" },
  { row: ["cognac", "Cognac", "brandy", "Brandy"], name: "Cognac", key: "brandy" },
  { row: ["armagnac", "Armagnac", "brandy", "Brandy"], name: "Armagnac", key: "brandy" },
  { row: ["calvados", "Calvados", "brandy", "Brandy"], name: "Calvados", key: "brandy" },
  { row: ["pisco", "Pisco", "brandy", "Brandy"], name: "Pisco", key: "brandy" },
  { row: ["apple", "Apple Brandy", "brandy", "Brandy"], name: "Apple Brandy", key: "brandy" },
  { row: ["eau-de-vie", "Eau de Vie", "brandy", "Brandy"], name: "Eau de Vie", key: "brandy" },
  { row: ["genever", "Genever", "gin", "Gin"], name: "Genever", key: "gin" },
  { row: ["gin", "Gin", null, null], name: "Gin", key: "gin" },
  { row: ["flavored-vodka", "Flavored Vodka", "vodka", "Vodka"], name: "Flavored Vodka", key: "vodka" },
  { row: ["vodka", "Vodka", null, null], name: "Vodka", key: "vodka" },
  { row: ["amaro", "Amaro", null, null], name: "Amaro", key: "amaro" },
  { row: ["cream-liqueur", "Cream Liqueur", "liqueur", "Liqueur"], name: "Cream Liqueur", key: "liqueur" },
  { row: ["coffee-liqueur", "Coffee Liqueur", "liqueur", "Liqueur"], name: "Coffee Liqueur", key: "liqueur" },
  { row: ["liqueur", "Liqueur", null, null], name: "Liqueur", key: "liqueur" },
  { row: ["absinthe", "Absinthe", "other", "Other"], name: "Absinthe", key: "other" },
  { row: ["akvavit", "Akvavit", "other", "Other"], name: "Akvavit", key: "other" },
  { row: ["shochu", "Shochu", "other", "Other"], name: "Shochu", key: "other" },
  { row: ["other", "Other", null, null], name: "Other", key: "other" },
];

describe("listCategory", () => {
  it.each(ROWS)("$row.0 shows as $name with palette $key", ({ row, name, key }) => {
    const [slug, storedName, parentSlug, parentName] = row;
    const result = listCategory({ name: storedName, slug, parentSlug, parentName });
    expect(result.name).toBe(name);
    expect(result.paletteKey).toBe(key);
  });

  it("gives every Scotch and Irish subtype the broad category's identity, so they group and filter together", () => {
    expect(listCategory({ name: "Single Malt Scotch Whisky", slug: "single-malt-scotch", parentSlug: "scotch", parentName: "Scotch Whisky" }).slug).toBe("scotch");
    expect(listCategory({ name: "Blended Irish Whiskey", slug: "blended-irish-whiskey", parentSlug: "irish-whiskey", parentName: "Irish Whiskey" }).slug).toBe("irish-whiskey");
    expect(listCategory({ name: "Bourbon", slug: "bourbon", parentSlug: "american-whiskey", parentName: "American Whiskey" }).slug).toBe("bourbon");
  });

  it("keeps the stored spelling of a category (Whisky, Tennessee) instead of renaming it", () => {
    expect(listCategory({ name: "Canadian Whisky", slug: "canadian-whisky", parentSlug: "whiskey", parentName: "Whiskey" }).name).toBe("Canadian Whisky");
    expect(listCategory({ name: "Tennessee", slug: "tennessee", parentSlug: "american-whiskey", parentName: "American Whiskey" }).name).toBe("Tennessee");
  });

  it("falls back to the Other family for a slug it has never seen, without throwing", () => {
    const result = listCategory({ name: "Mystery", slug: "mystery", parentSlug: "brand-new-root", parentName: "Brand New Root" });
    expect(result.name).toBe("Mystery");
    expect(result.paletteKey).toBe("other");
    expect(result.family).toBe("Other");
  });
});

describe("families and ordering", () => {
  it("groups categories into the families the filter list and Category grouping use", () => {
    const family = (slug: string) => ROWS.map((r) => r.row).filter((r) => r[0] === slug).map((r) => listCategory({ name: r[1], slug: r[0], parentSlug: r[2], parentName: r[3] }).family)[0];
    expect(family("bourbon")).toBe("Whiskey");
    expect(family("agricole")).toBe("Rum");
    expect(family("mezcal")).toBe("Agave");
    expect(family("eau-de-vie")).toBe("Brandy");
    expect(family("flavored-vodka")).toBe("Vodka");
    expect(family("shochu")).toBe("Other");
    expect(FAMILY_ORDER).toEqual(["Whiskey", "Rum", "Agave", "Brandy", "Gin", "Vodka", "Amaro", "Liqueur", "Other"]);
  });

  it("ranks Bourbon, Rye, then the other American kinds, Scotch, and the rest of whiskey before Rum, and Rum before Agave", () => {
    const rank = (slug: string) => {
      const r = ROWS.find((x) => x.row[0] === slug)!.row;
      return categorySortRank(listCategory({ name: r[1], slug: r[0], parentSlug: r[2], parentName: r[3] }));
    };
    expect(rank("bourbon")).toBeLessThan(rank("rye"));
    expect(rank("rye")).toBeLessThan(rank("tennessee"));
    expect(rank("tennessee")).toBeLessThan(rank("scotch"));
    expect(rank("flavored-whisky")).toBeLessThan(rank("rum"));
    expect(rank("agricole")).toBeLessThan(rank("tequila"));
    expect(rank("eau-de-vie")).toBeLessThan(rank("gin"));
  });
});

describe("palette variables", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const keys = [...new Set(ROWS.map((r) => r.key))];

  it.each(keys)("defines --palette-%s with its DESIGN.md colour", (key) => {
    expect(css).toMatch(new RegExp(`--palette-${key}:\\s*#[0-9a-fA-F]{6};`));
  });

  it("points paletteVar at the namespaced variable, not the older --category-* colours", () => {
    expect(paletteVar("gin")).toBe("var(--palette-gin)");
  });
});
