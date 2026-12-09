/**
 * What the Category column, the Category filter and Category grouping show for a label (spec 5.3).
 *
 * The category tree is in drizzle/0047_spirit_category_tree.sql and 0055_category_tree.sql. Scotch and Irish whiskey stay broad
 * (their subtype is shown in Details); everything else shows its own category. Stored names are used as they are ("Canadian
 * Whisky", "Tennessee"), never renamed here.
 */
export type PaletteKey =
  | "bourbon"
  | "rye"
  | "american-whiskey"
  | "scotch"
  | "irish-whiskey"
  | "canadian-whiskey"
  | "japanese-whiskey"
  | "international-whiskey"
  | "rum"
  | "agave"
  | "brandy"
  | "gin"
  | "vodka"
  | "amaro"
  | "liqueur"
  | "other";

export type Family = "Whiskey" | "Rum" | "Agave" | "Brandy" | "Gin" | "Vodka" | "Amaro" | "Liqueur" | "Other";

export const FAMILY_ORDER: readonly Family[] = ["Whiskey", "Rum", "Agave", "Brandy", "Gin", "Vodka", "Amaro", "Liqueur", "Other"];

export type ListCategory = { slug: string; name: string; paletteKey: PaletteKey; family: Family };

const FAMILY_OF_KEY: Record<PaletteKey, Family> = {
  bourbon: "Whiskey",
  rye: "Whiskey",
  "american-whiskey": "Whiskey",
  scotch: "Whiskey",
  "irish-whiskey": "Whiskey",
  "canadian-whiskey": "Whiskey",
  "japanese-whiskey": "Whiskey",
  "international-whiskey": "Whiskey",
  rum: "Rum",
  agave: "Agave",
  brandy: "Brandy",
  gin: "Gin",
  vodka: "Vodka",
  amaro: "Amaro",
  liqueur: "Liqueur",
  other: "Other",
};

/** A root category's colour. Children inherit it unless SLUG_KEY says otherwise. */
const ROOT_KEY: Record<string, PaletteKey> = {
  "american-whiskey": "american-whiskey",
  scotch: "scotch",
  "irish-whiskey": "irish-whiskey",
  whiskey: "international-whiskey",
  rum: "rum",
  agave: "agave",
  brandy: "brandy",
  gin: "gin",
  vodka: "vodka",
  amaro: "amaro",
  liqueur: "liqueur",
  other: "other",
};

const SLUG_KEY: Record<string, PaletteKey> = {
  bourbon: "bourbon",
  rye: "rye",
  "canadian-whisky": "canadian-whiskey",
  japanese: "japanese-whiskey",
  international: "international-whiskey",
  "flavored-whisky": "international-whiskey",
};

/** Subtypes of these roots are not shown as categories; the broad parent is. */
const BROAD_ROOTS = new Set(["scotch", "irish-whiskey"]);

export function listCategory(c: { name: string; slug: string; parentSlug: string | null; parentName: string | null }): ListCategory {
  const root = c.parentSlug ?? c.slug;
  const paletteKey = SLUG_KEY[c.slug] ?? ROOT_KEY[root] ?? "other";
  // A subtype of a broad category shows as, and groups and filters as, the broad category itself.
  const broad = c.parentSlug !== null && BROAD_ROOTS.has(c.parentSlug);
  const name = broad ? (c.parentName ?? c.name) : c.name;
  return { slug: broad ? c.parentSlug! : c.slug, name, paletteKey, family: FAMILY_OF_KEY[paletteKey] };
}

/** The order Category grouping and the filter list use inside a family. */
const ORDER: ReadonlyArray<{ slug: string; key: PaletteKey }> = [
  { slug: "bourbon", key: "bourbon" },
  { slug: "rye", key: "rye" },
  { slug: "tennessee", key: "american-whiskey" },
  { slug: "american-single-malt", key: "american-whiskey" },
  { slug: "corn-whiskey", key: "american-whiskey" },
  { slug: "wheat-whiskey", key: "american-whiskey" },
  { slug: "light-whiskey", key: "american-whiskey" },
  { slug: "american-whiskey", key: "american-whiskey" },
  { slug: "scotch", key: "scotch" },
  { slug: "irish-whiskey", key: "irish-whiskey" },
  { slug: "canadian-whisky", key: "canadian-whiskey" },
  { slug: "japanese", key: "japanese-whiskey" },
  { slug: "international", key: "international-whiskey" },
  { slug: "flavored-whisky", key: "international-whiskey" },
  { slug: "rum", key: "rum" },
  { slug: "cachaca", key: "rum" },
  { slug: "agricole", key: "rum" },
  { slug: "spiced-rum", key: "rum" },
  { slug: "tequila", key: "agave" },
  { slug: "mezcal", key: "agave" },
  { slug: "cognac", key: "brandy" },
  { slug: "armagnac", key: "brandy" },
  { slug: "calvados", key: "brandy" },
  { slug: "pisco", key: "brandy" },
  { slug: "apple", key: "brandy" },
  { slug: "eau-de-vie", key: "brandy" },
  { slug: "gin", key: "gin" },
  { slug: "genever", key: "gin" },
  { slug: "vodka", key: "vodka" },
  { slug: "flavored-vodka", key: "vodka" },
  { slug: "amaro", key: "amaro" },
  { slug: "liqueur", key: "liqueur" },
  { slug: "other", key: "other" },
];

/** Family first, then the position above; a slug the list has not seen sorts after its family's known ones. */
export function categorySortRank(c: ListCategory): number {
  const family = FAMILY_ORDER.indexOf(c.family);
  let position = ORDER.findIndex((entry) => entry.slug === c.slug);
  if (position < 0) position = ORDER.findIndex((entry) => entry.key === c.paletteKey);
  return family * 100 + (position < 0 ? 99 : position);
}

export const paletteVar = (key: PaletteKey): string => `var(--palette-${key})`;
