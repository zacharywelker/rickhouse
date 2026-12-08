import "server-only";
import { and, eq } from "drizzle-orm";
import { expressions } from "@/db/schema";
import { expressionReleaseList } from "@/lib/releases-store";
import { ageTextOf, detailsInputOf, labelAgeFact, loadLabels, vintageAge } from "./list-queries";
import { listDetails } from "./list-details";
import { formatAgeRange, formatMsrpRange, formatProofRange, mergeRange } from "./list-ranges";

/** One vintage in the list's panel (spec 5.14): its own facts, never any bottle information. */
export type VintageRow = {
  id: number; name: string; note: string | null; detailsText: string; originText: string | null; proofText: string | null; msrpText: string | null;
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
    const ageText = ageTextOf(label, formatAgeRange(labelAgeFact(label), [vintageAge(release)]) ?? (release.ageStatement?.trim() || null));
    const input = { ...detailsInputOf(label, ageText), proof: release.proof ?? label.r.proof };
    const details = listDetails(input);
    return {
      id: release.id, name: release.name, note: release.notes?.trim() ? release.notes : null,
      detailsText: details.facts.join(" · "), originText: details.origin,
      proofText: formatProofRange(mergeRange(num(label.r.proof), [num(release.proof)])),
      msrpText: formatMsrpRange(mergeRange(num(label.r.msrp), [num(release.msrp)])),
      hasPhoto: release.photoPath !== null, photoThumbPath: release.photoThumbPath,
      overrides: { proof: release.proof !== null, msrp: release.msrp !== null },
    };
  });
  return { rows, more: Math.max(0, releases.length - VINTAGE_PANEL_LIMIT) };
}
