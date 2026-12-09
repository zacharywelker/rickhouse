import type { FieldGroup, IngredientKind } from "@/db/schema";
import { STRENGTH_TIER_LABELS, strengthTier } from "./rules";
import { CALVADOS_APPELLATION_LABELS, MEZCAL_PRODUCTION_LABELS, TEQUILA_CLASS_LABELS } from "./spirit-details";
import { titleCase } from "./title-case";

/** What the Details column needs of a label (spec 5.4). The caller supplies the age already merged over vintages. */
export type DetailsInput = {
  slug: string; parentSlug: string | null; fieldGroup: FieldGroup; proof: string | null;
  isBottledInBond: boolean; isCaskStrength: boolean; singleBarrel: boolean; peatStatus: string | null;
  isNas: boolean; ageText: string | null;
  isAged: boolean | null; tequilaClass: string | null; mezcalProduction: string | null; brandyGrade: string | null; brandyVintageYear: number | null;
  calvadosAppellation: string | null; ginStyle: string | null; amaroStyle: string | null; molassesOrCane: string | null;
  scotchRegions: string[] | null; originCountry: string | null; originRegion: string | null;
  ingredients: ReadonlyArray<{ kind: IngredientKind; name: string }>; mainGrain: string | null; subtypeName: string | null;
  /** Puro, Acholado or the Chilean class, worked out by the caller from country, grapes and ABV (piscoStyle). */
  piscoStyle: string | null;
};
export type ListDetails = { facts: string[]; origin: string | null };

/** The grain with the largest share; the first listed wins a tie. */
export function mainGrain(grains: ReadonlyArray<{ grain: string; percent: number }>): string | null {
  let best: { grain: string; percent: number } | null = null;
  for (const g of grains) if (best === null || g.percent > best.percent) best = g;
  return best?.grain ?? null;
}

const blank = (v: string | null | undefined): v is null | undefined | "" => v == null || v.trim() === "";
const names = (input: DetailsInput, kind: IngredientKind) => input.ingredients.filter((i) => i.kind === kind).map((i) => i.name);
const AMERICAN = new Set(["bourbon", "rye", "tennessee", "american-single-malt", "corn-whiskey", "wheat-whiskey", "light-whiskey", "american-whiskey"]);

function whiskeyFacts(i: DetailsInput): { facts: Array<string | null>; origin: string | null } {
  const age = i.ageText;
  const { slug } = i;
  if (AMERICAN.has(slug)) {
    return {
      facts: [i.isBottledInBond && "Bottled-in-Bond", i.isCaskStrength && "Cask Strength", i.singleBarrel && "Single Barrel", age].map((f) => f || null),
      origin: i.originRegion,
    };
  }
  if (i.parentSlug === "scotch" || slug === "scotch") {
    return { facts: [i.subtypeName, i.peatStatus === "peated" ? "Peated" : null, i.isCaskStrength ? "Cask Strength" : null, age], origin: i.scotchRegions?.join(", ") ?? null };
  }
  if (i.parentSlug === "irish-whiskey" || slug === "irish-whiskey") {
    return { facts: [i.subtypeName, i.isCaskStrength ? "Cask Strength" : null, age], origin: i.originCountry };
  }
  if (slug === "canadian-whisky") {
    return { facts: [i.mainGrain, i.isCaskStrength ? "Cask Strength" : null, i.singleBarrel ? "Single Barrel" : null, age], origin: i.originCountry };
  }
  if (slug === "japanese" || slug === "international") {
    return { facts: [i.mainGrain, i.isCaskStrength ? "Cask Strength" : null, age], origin: i.originCountry };
  }
  if (slug === "flavored-whisky") return { facts: [...names(i, "flavor"), age], origin: i.originCountry };
  return { facts: [], origin: null };
}

function rumBase(i: DetailsInput): string | null {
  if (i.slug === "agricole" || i.slug === "cachaca") return "Cane Juice";
  return names(i, "rum_base")[0] ?? i.molassesOrCane;
}

function otherFacts(i: DetailsInput): { facts: Array<string | null>; origin: string | null } {
  const country = i.originCountry;
  // Every liqueur subcategory (fruit, anise, nut, herbal, chocolate, coffee, cream) lists its flavors; only the cream liqueur adds Cream.
  if (i.fieldGroup === "liqueur") return { facts: [...names(i, "flavor"), ...(i.slug === "cream-liqueur" ? ["Cream"] : [])], origin: country };
  switch (i.slug) {
    case "rum": case "agricole": case "cachaca": {
      const tier = strengthTier("rum", i.proof);
      return { facts: [rumBase(i), i.isAged ? i.ageText : null, tier ? STRENGTH_TIER_LABELS[tier] : null], origin: country };
    }
    case "spiced-rum": {
      const flavors = names(i, "flavor");
      return { facts: [rumBase(i), ...(flavors.length > 0 ? flavors : ["Spiced"])], origin: country };
    }
    case "tequila": return { facts: [TEQUILA_CLASS_LABELS[i.tequilaClass as keyof typeof TEQUILA_CLASS_LABELS] ?? null], origin: null };
    case "mezcal": {
      const production = MEZCAL_PRODUCTION_LABELS[i.mezcalProduction as keyof typeof MEZCAL_PRODUCTION_LABELS];
      return {
        facts: [i.mezcalProduction === "mezcal" ? null : (production?.replace(/^Mezcal /, "") ?? null), TEQUILA_CLASS_LABELS[i.tequilaClass as keyof typeof TEQUILA_CLASS_LABELS] ?? null, ...names(i, "maguey")],
        origin: i.originRegion,
      };
    }
    case "cognac": case "armagnac": {
      const year = i.brandyGrade === "Millésime" && i.brandyVintageYear ? ` ${i.brandyVintageYear}` : "";
      return { facts: [i.brandyGrade ? `${i.brandyGrade}${year}` : null], origin: i.originRegion ?? country };
    }
    case "calvados":
      return { facts: [CALVADOS_APPELLATION_LABELS[i.calvadosAppellation as keyof typeof CALVADOS_APPELLATION_LABELS] ?? null, i.brandyGrade], origin: i.originRegion ?? country };
    case "pisco": return { facts: [i.piscoStyle], origin: country };
    case "apple": return { facts: [], origin: country };
    case "eau-de-vie": return { facts: names(i, "distillate"), origin: country };
    case "gin": case "genever": return { facts: [i.ginStyle, i.slug === "gin" && i.isAged ? "Aged" : null], origin: country };
    case "vodka": return { facts: names(i, "vodka_base"), origin: country };
    case "flavored-vodka": return { facts: names(i, "flavor").map((f) => (f.toLowerCase() === "citron" ? "Citrus" : f)), origin: country };
    case "amaro": return { facts: [i.amaroStyle], origin: i.originRegion ?? country };
    case "absinthe": case "akvavit": return { facts: names(i, "botanical"), origin: country };
    case "shochu": return { facts: names(i, "vodka_base"), origin: i.originRegion ?? country };
    default: return { facts: [], origin: null };
  }
}

/** One line of defining facts per spirit, then the origin. Absent facts are omitted, never blank. Title Case is applied once, at the end. */
export function listDetails(input: DetailsInput): ListDetails {
  const picked = input.fieldGroup === "whiskey" ? whiskeyFacts(input) : otherFacts(input);
  const facts = picked.facts.filter((f): f is string => !blank(f)).map((f) => titleCase(f));
  return { facts, origin: blank(picked.origin) ? null : titleCase(picked.origin) };
}
