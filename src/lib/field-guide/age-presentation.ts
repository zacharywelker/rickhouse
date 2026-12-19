import { ageLabel } from "@/lib/expressions/display";
import { spiritAgeLabel } from "@/lib/expressions/spirit-details";
import type { CategoryKind } from "@/lib/expressions/rules";

type AgeFacts = Parameters<typeof ageLabel>[0];

// The age text a bottle page shows (before the whiskey-specific wording), including the categorical designations
// (tequila class, brandy grade, gin NAS). The page and the difference mark both use it so they cannot drift apart.
export function agePresentation(
  facts: AgeFacts,
  kind: CategoryKind | null,
  tequilaClass: string | null | undefined,
  brandyGrade: string | null | undefined,
  isNas: boolean | null | undefined,
  isGin: boolean,
): string | null {
  if (isGin && isNas) return "NAS";
  return (
    spiritAgeLabel(kind, tequilaClass, brandyGrade, ageLabel({ ...facts, ageStatement: null })) ??
    ageLabel(facts) ??
    (isNas ? "NAS" : null)
  );
}
