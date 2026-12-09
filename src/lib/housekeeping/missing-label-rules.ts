import type { FieldGroup, IngredientKind } from "@/db/schema";
import { ageFilled } from "@/lib/bottles/age";
import { hiddenFields, type CategoryKind } from "@/lib/expressions/rules";

export type AgeInput = {
  group: FieldGroup;
  kind: CategoryKind | null;
  slug: string | null;
  isAgedGin: boolean;
  values: {
    isAged?: boolean | null;
    isSolera?: boolean | null;
    tequilaClass?: string | null;
    ageYears?: unknown;
    ageMonths?: unknown;
    ageDays?: unknown;
    ageStatement?: unknown;
    isNas?: boolean | null;
  };
};

const blank = (value: unknown) => String(value ?? "").trim() === "";

/**
 * Whether the label form shows an age field this page can fill: years, months, or the NAS setting. A label whose form shows
 * only an age statement (or days) is not asked: the row would have nothing to type in.
 */
export function labelAsksForAge(input: AgeInput): boolean {
  const hidden = hiddenFields({ ...input, ginAged: input.isAgedGin });
  // A solera rum is aged as a range of years, which is edited on the label form, not here.
  if (!hidden.has("soleraLowYears")) return false;
  return ["ageYears", "ageMonths", "isNas"].some((field) => !hidden.has(field));
}

/** An age the form asks for is missing when neither an age nor NAS is given. */
export function labelLacksAge(input: AgeInput): boolean {
  return labelAsksForAge(input) && !ageFilled(input.values) && blank(input.values.ageStatement) && input.values.isNas !== true;
}

/** A label's blank is covered only when it has vintages and every one has a value. */
export function coveredByVintages(values: ReadonlyArray<unknown>): boolean {
  return values.length > 0 && values.every((value) => !blank(value));
}

/** Price and store are asked for only when the bottle was bought. */
export function asksForPurchaseDetails(acquisition: string | null | undefined): boolean {
  return ["purchase", "allocation", "lottery", "secondary"].some((value) => value === acquisition);
}

/** Bottle statuses left out of the Bottles tab entirely. */
export const BOTTLE_STATUSES_LEFT_OUT = ["wishlist", "sampled"] as const;

export type KeyFactInput = {
  slug: string; parentSlug: string | null; fieldGroup: FieldGroup; tequilaClass: string | null; mezcalProduction: string | null;
  brandyGrade: string | null; calvadosAppellation: string | null; ginStyle: string | null; amaroStyle: string | null; isAged: boolean | null; molassesOrCane: string | null;
  ingredientKinds: ReadonlySet<IngredientKind>;
};

/**
 * The one fact that identifies a spirit beyond its category (the Details column, spec 5.4): what a Class, Designation,
 * Style, Flavor, Base or Botanicals pill would ask for. Whiskey, apple brandy and the like have none. Shared with issue #485.
 */
export function keyFactName(input: KeyFactInput): "Class" | "Designation" | "Appellation" | "Style" | "Flavor" | "Base" | "Botanicals" | null {
  if (input.fieldGroup === "liqueur") return "Flavor";
  switch (input.slug) {
    case "tequila": case "mezcal": case "genever": return "Class";
    case "cognac": case "armagnac": return "Designation";
    case "calvados": return "Appellation";
    case "gin": case "amaro": return "Style";
    case "flavored-vodka": case "eau-de-vie": return "Flavor";
    case "vodka": case "shochu": case "rum": case "spiced-rum": return "Base";
    case "absinthe": case "akvavit": return "Botanicals";
    default: return null;
  }
}

export function labelLacksKeyFact(input: KeyFactInput): boolean {
  const has = (...kinds: IngredientKind[]) => kinds.some((kind) => input.ingredientKinds.has(kind));
  if (input.fieldGroup === "liqueur") return !has("flavor");
  switch (input.slug) {
    case "tequila": case "mezcal": return blank(input.tequilaClass);
    case "genever": case "gin": return blank(input.ginStyle);
    case "cognac": case "armagnac": return blank(input.brandyGrade);
    case "calvados": return blank(input.calvadosAppellation);
    case "amaro": return blank(input.amaroStyle);
    case "flavored-vodka": return !has("flavor");
    case "vodka": return !has("vodka_base", "flavor");
    // Agricole and cachaça are Cane Juice by definition, so only the others can lack a base.
    case "rum": case "spiced-rum": return blank(input.molassesOrCane) && !has("rum_base");
    case "shochu": return !has("vodka_base");
    case "eau-de-vie": return !has("distillate");
    case "absinthe": case "akvavit": return !has("botanical");
    default: return false;
  }
}
