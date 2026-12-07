import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { bottles, expressionReleases } from "@/db/schema";
import { variantLabel } from "@/lib/journal/variant";
import { provenanceOf } from "@/lib/provenance";

/** Provenance descriptions for the account's bottles, keyed by the real bottle id. */
export async function loadBottleVariants(ownerId: number): Promise<Map<number, string>> {
  const rows = await db
    .select({
      bottleId: bottles.id,
      isSingleBarrel: bottles.isSingleBarrel,
      isSingleBarrelPick: bottles.isSingleBarrelPick,
      pickName: bottles.pickName,
      pickedBy: bottles.pickedBy,
      barrelNumber: bottles.barrelNumber,
      releaseName: expressionReleases.name,
      bottleBatch: bottles.batch,
      releaseYear: bottles.releaseYear,
    })
    .from(bottles)
    .leftJoin(expressionReleases, eq(expressionReleases.id, bottles.releaseId))
    .where(eq(bottles.ownerId, ownerId));

  return new Map(rows.map(({ bottleId, ...input }) => [bottleId, variantLabel({ bottleId, provenance: provenanceOf(input) })]));
}
