import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { bottles, expressionReleases, expressions } from "@/db/schema";
import { photoIsCutoutSql, photoPathSql } from "@/lib/journal-photo-sql";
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
 * Photos for the given labels (the picker's hits) and their owned bottles: a bottle uses its own primary photo, then its release's, then its
 * label's (the same order as a history row's); a label its own. Each carries whether it is a cutout. Scoped to the owner and to those labels only.
 */
export async function loadPickPhotos(ownerId: number, labelIds: number[]): Promise<PickPhotos> {
  if (labelIds.length === 0) return { labels: new Map(), bottles: new Map() };
  const [labelRows, bottleRows] = await Promise.all([
    db
      .select({
        id: expressions.id,
        path: sql<string | null>`coalesce(${expressions.photoThumbPath}, ${expressions.photoPath})`,
        isCutout: expressions.photoIsCutout,
      })
      .from(expressions)
      .where(and(eq(expressions.ownerId, ownerId), inArray(expressions.id, labelIds))),
    db
      .select({ id: bottles.id, path: photoPathSql, isCutout: photoIsCutoutSql })
      .from(bottles)
      .innerJoin(expressions, eq(expressions.id, bottles.expressionId))
      .leftJoin(expressionReleases, eq(expressionReleases.id, bottles.releaseId))
      .where(and(eq(bottles.ownerId, ownerId), inArray(bottles.expressionId, labelIds))),
  ]);
  const keep = (rows: { id: number; path: string | null; isCutout: boolean | null }[]) =>
    new Map(rows.flatMap(({ id, path, isCutout }) => (path === null ? [] : [[id, { path, isCutout }] as const])));
  return { labels: keep(labelRows), bottles: keep(bottleRows) };
}
