import type { FieldGroup } from "@/db/schema";
import { describeAgeParts } from "./display";
import { compactAgeStatement } from "./whiskey-age";

export type AgeSources = {
  group: FieldGroup;
  statement: string | null;
  years: string | null;
  months: number | null;
  days: number | null;
  /** "derived" when `years` was worked out from the statement (src/lib/expressions/whiskey-age.ts), not entered. */
  source: "entered" | "derived";
  /** The years (or years range, or NAS) read across the label's vintages, by formatAgeRange. */
  ranged: string | null;
};

/**
 * The age the Details column shows, from what the old table showed: a whiskey's statement is authoritative (and for any spirit
 * the years derived from a statement are only a sorting value), an age kept in months or days is shown as recorded, and
 * otherwise the years or range read across vintages, else the statement as printed.
 */
export function resolveAgeText(a: AgeSources): string | null {
  const statement = a.statement?.trim() ?? "";
  const real = statement !== "" && !/^NAS$/i.test(statement);
  if (real && (a.group === "whiskey" || a.source === "derived")) return compactAgeStatement(statement);
  if ((a.months ?? 0) !== 0 || (a.days ?? 0) !== 0) return describeAgeParts(a.years, a.months, a.days);
  return a.ranged ?? (real ? statement : /^NAS$/i.test(statement) ? "NAS" : null);
}
