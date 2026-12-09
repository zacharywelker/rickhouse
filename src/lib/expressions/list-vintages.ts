import "server-only";
import { and, eq } from "drizzle-orm";
import { expressions } from "@/db/schema";
import { expressionReleaseList } from "@/lib/releases-store";
import { ageTextOf, detailsInputOf, labelAgeFact, loadLabels, vintageAge } from "./list-queries";
import { resolveAgeText } from "./list-age";
import { piscoCountry, piscoStyle } from "./spirit-details";
import { listDetails } from "./list-details";
import { formatAgeRange, formatProofRange, mergeRange } from "./list-ranges";

/** One vintage in the list's panel (spec 5.14): its own facts, never any bottle information. */
export type VintageRow = {
  id: number; name: string; note: string | null; detailsText: string; originText: string | null; proofText: string | null; msrp: number | null;
  hasPhoto: boolean; photoThumbPath: string | null; overrides: { proof: boolean; msrp: boolean };
};

export const VINTAGE_PANEL_LIMIT = 4;

const num = (v: string | null) => (v === null || v === "" ? null : Number(v));

/** Up to four vintages of one of the owner's labels, each with the label's Details line using that vintage's age; `more` is the rest. */
export async function vintageRowsFor(ownerId: number, expressionId: number): Promise<{ rows: VintageRow[]; more: number }> {
  const [label] = await loadLabels([and(eq(expressions.id, expressionId), eq(expressions.ownerId, ownerId))!], ownerId);
  if (!label) return { rows: [], more: 0 };
  const releases = await expressionReleaseList(expressionId);
  const rows = releases.slice(0, VINTAGE_PANEL_LIMIT).map((release): VintageRow => {
    const own = vintageAge(release) !== null;
    const ranged = formatAgeRange(labelAgeFact(label), [vintageAge(release)]);
    // A vintage with an age of its own is read from its fields; a blank one inherits the label's.
    const ageText = own
      ? resolveAgeText({ group: label.r.fieldGroup, statement: release.ageStatement, years: release.ageYears, months: release.ageMonths, days: release.ageDays, source: release.ageYearsSource, ranged })
      : ageTextOf(label, ranged);
    const proof = release.proof ?? label.r.proof;
    const input = {
      ...detailsInputOf(label, ageText), proof,
      // A Chilean pisco's class follows the strength, which a vintage may set for itself.
      piscoStyle: label.r.categorySlug === "pisco" ? piscoStyle(piscoCountry(label.places.countries), label.grapes, proof ? Number(proof) / 2 : null) : null,
    };
    const details = listDetails(input);
    return {
      id: release.id, name: release.name, note: release.notes?.trim() ? release.notes : null,
      detailsText: details.facts.join(" · "), originText: details.origin,
      proofText: formatProofRange(mergeRange(num(label.r.proof), [num(release.proof)])),
      msrp: mergeRange(num(label.r.msrp), [num(release.msrp)]).min,
      hasPhoto: release.photoPath !== null, photoThumbPath: release.photoThumbPath,
      overrides: { proof: release.proof !== null, msrp: release.msrp !== null },
    };
  });
  return { rows, more: Math.max(0, releases.length - VINTAGE_PANEL_LIMIT) };
}
