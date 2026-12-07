import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, bottles, expressionReleases, expressions } from "@/db/schema";
import { variantLabel } from "@/lib/journal/variant";
import { provenanceOf } from "@/lib/provenance";
import type { PickPhotos } from "./journal-pick";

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

/**
 * Photo paths for the account's labels and bottles. A bottle uses its own primary photo, then its release's, then its label's (the same order
 * as a history row's); a label its own. Scoped to the owner; a thumbnail is preferred to the full file.
 */
export async function loadPickPhotos(ownerId: number): Promise<PickPhotos> {
  const [labelRows, bottleRows] = await Promise.all([
    db
      .select({ id: expressions.id, path: sql<string | null>`coalesce(${expressions.photoThumbPath}, ${expressions.photoPath})` })
      .from(expressions)
      .where(eq(expressions.ownerId, ownerId)),
    db
      .select({
        id: bottles.id,
        path: sql<string | null>`coalesce((
          select coalesce(${bottleImages.thumbPath}, ${bottleImages.filePath}) from ${bottleImages}
          where ${bottleImages.bottleId} = ${bottles.id}
          order by ${bottleImages.isPrimary} desc, ${bottleImages.sortOrder}, ${bottleImages.id}
          limit 1
        ), ${expressionReleases.photoThumbPath}, ${expressionReleases.photoPath}, ${expressions.photoThumbPath}, ${expressions.photoPath})`,
      })
      .from(bottles)
      .innerJoin(expressions, eq(expressions.id, bottles.expressionId))
      .leftJoin(expressionReleases, eq(expressionReleases.id, bottles.releaseId))
      .where(eq(bottles.ownerId, ownerId)),
  ]);
  const keep = (rows: { id: number; path: string | null }[]) => new Map(rows.flatMap(({ id, path }) => (path === null ? [] : [[id, path] as const])));
  return { labels: keep(labelRows), bottles: keep(bottleRows) };
}
