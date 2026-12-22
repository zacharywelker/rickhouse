import { ageLabel } from "@/lib/expressions/display";
import { spiritAgeLabel } from "@/lib/expressions/spirit-details";
import type { CategoryKind } from "@/lib/expressions/rules";
import { whiskeyAge } from "@/lib/expressions/whiskey-age";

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

type WhiskeyFlags = { isStraight: boolean; isNas: boolean; isBottledInBond: boolean };

// What the page DISPLAYS as the age, before its "show nothing" rules: whiskey wording for whiskey, the shared presentation
// otherwise. Both sides of the difference mark use it, so a statement-only change is seen as the difference it looks like.
export function displayedAge(
  group: string,
  facts: AgeFacts,
  kind: CategoryKind | null,
  tequilaClass: string | null | undefined,
  brandyGrade: string | null | undefined,
  isNas: boolean | null | undefined,
  isGin: boolean,
  whiskey: WhiskeyFlags,
): string | null {
  const text = group === "whiskey" ? whiskeyAge({ ...facts, ...whiskey }, kind ?? "other").text : null;
  return text ?? agePresentation(facts, kind, tequilaClass, brandyGrade, isNas, isGin);
}
