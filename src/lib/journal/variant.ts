import { provenanceTags } from "@/lib/provenance";
import type { TastingRow } from "@/lib/tastings";

/** Keep the first two telling provenance parts in their original tag order. */
export function variantLabel(row: Pick<TastingRow, "bottleId" | "provenance">): string {
  if (row.bottleId === null) return "Elsewhere";
  const provenance = row.provenance;
  if (provenance === null) return "Standard";

  const tags = provenanceTags(provenance);
  const parts: string[] = [];
  for (const tag of tags) {
    if (tag.startsWith("Picked by ")) {
      parts.push(`${tag.slice("Picked by ".length)} pick`);
    } else if (
      tag.startsWith("Barrel ") ||
      tag === provenance.vintage ||
      (provenance.releaseYear !== null && tag === String(provenance.releaseYear))
    ) {
      parts.push(tag);
    } else if (tag === "Single barrel" && !provenance.barrelNumber) {
      parts.push(tag);
    } else if (tag === "Private selection" && !provenance.pickedBy) {
      parts.push(tag);
    }
  }
  return parts.slice(0, 2).join(" · ") || tags[0] || "Standard";
}
