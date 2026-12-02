import type { FieldGroup } from "@/db/schema";
import { isGinKind } from "./gin-details";
import type { CategoryKind } from "./rules";

/** Whether the spirit has ingredient pickers (botanicals, bases, flavors), as the label form decides it. */
export const hasIngredientPickers = (fieldGroup: FieldGroup, kind: CategoryKind | null) =>
  (fieldGroup === "gin" && isGinKind(kind)) || ["vodka", "amaro", "liqueur", "agave", "rum", "brandy"].includes(fieldGroup);

/**
 * Whether the spirit has a mashbill picker at all: gin and the ingredient spirits do not, and a single malt is always 100% malted barley.
 * Absinthe, akvavit and shochu (in the "other" group) use ingredients too, so the picker draws nothing for them: pass the category's kind
 * to leave them out (callers that do not know it keep the old answer).
 */
export const hasMashbillPicker = (fieldGroup: FieldGroup, singleMalt: boolean, kind: CategoryKind | null = null) =>
  !(fieldGroup === "other" && (kind === "absinthe" || kind === "akvavit" || kind === "shochu")) &&
  !(fieldGroup === "gin" || fieldGroup === "rum" || fieldGroup === "agave" || fieldGroup === "brandy" || fieldGroup === "vodka" || fieldGroup === "amaro" || fieldGroup === "liqueur" || singleMalt);
