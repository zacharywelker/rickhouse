import type { FieldGroup } from "@/db/schema";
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
