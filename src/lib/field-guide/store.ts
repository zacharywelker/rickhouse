import "server-only";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  bottles,
  brands,
  expressions,
  expressionReleases,
  tastingNotes,
} from "@/db/schema";
import {
  opinionScope,
  type OpinionBottle,
  type OpinionNote,
  type ShelfBottle,
} from "./model";

/** Every predicate includes the authenticated owner, including historical opinion records. */
export async function fieldGuideOpinion(
  ownerId: number,
  expressionId: number,
  bottle?: OpinionBottle,
  alwaysSingleBarrel = false,
) {
  const scope = opinionScope(bottle, alwaysSingleBarrel);
  const notes: OpinionNote[] = await db
    .select({
      id: tastingNotes.id,
      bottleId: tastingNotes.bottleId,
      tastedOn: tastingNotes.tastedOn,
      rating: tastingNotes.rating,
      tags: tastingNotes.tags,
      overall: tastingNotes.overall,
    })
    .from(tastingNotes)
    .where(
      and(
        eq(tastingNotes.ownerId, ownerId),
        eq(tastingNotes.expressionId, expressionId),
        scope === "bottle"
          ? eq(tastingNotes.bottleId, bottle!.id)
          : scope === "vintage"
            ? inArray(
                tastingNotes.bottleId,
                db
                  .select({ id: bottles.id })
                  .from(bottles)
                  .where(
                    and(
                      eq(bottles.ownerId, ownerId),
                      eq(bottles.expressionId, expressionId),
                      eq(bottles.releaseId, bottle!.releaseId!),
                    ),
                  ),
              )
            : undefined,
      ),
    )
    .orderBy(asc(tastingNotes.tastedOn), asc(tastingNotes.id));
  return { scope, notes };
}

/** Batched shelf facts. IDs express a recorded relationship, never a producer inference. */
export async function fieldGuideShelf(ownerId: number): Promise<ShelfBottle[]> {
  return db
    .select({
      id: bottles.id,
      expressionId: expressions.id,
      brand: brands.name,
      name: expressions.name,
      barrelNumber: bottles.barrelNumber,
      isBottledInBond: expressions.isBottledInBond,
      status: bottles.status,
      fillPct: bottles.fillPct,
      proof: sql<
        string | null
      >`coalesce(${bottles.proof}, ${expressionReleases.proof}, ${expressions.proof})`,
      average: sql<
        string | null
      >`(select round(avg(n.rating), 1)::text from tasting_notes n
      where n.owner_id = ${ownerId} and n.expression_id = ${expressions.id} and
      case when ${bottles.isSingleBarrel} or ${bottles.isSingleBarrelPick} or ${expressions.alwaysSingleBarrel}
        then n.bottle_id = ${bottles.id}
        when ${bottles.releaseId} is not null then n.bottle_id in
          (select ob.id from bottles ob where ob.owner_id = ${ownerId} and ob.expression_id = ${expressions.id} and ob.release_id = ${bottles.releaseId})
        else true end)`,
      distilleryIds: sql<
        number[]
      >`array(select ed.distillery_id from expression_distilleries ed where ed.expression_id = ${expressions.id})`,
      inferredDistilleryIds: sql<
        number[]
      >`array(select ed.distillery_id from expression_distilleries ed where ed.expression_id = ${expressions.id} and ed.is_inferred)`,
      mashbillIds: sql<
        number[]
      >`array(select em.mashbill_id from expression_mashbills em where em.expression_id = ${expressions.id})`,
      ingredientIds: sql<
        number[]
      >`array(select ei.ingredient_id from expression_ingredients ei where ei.expression_id = ${expressions.id})`,
      places: sql<
        string[]
      >`array(select concat_ws('|', nullif(lower(trim(d.state)), ''), nullif(lower(trim(d.country)), ''))
      from expression_distilleries ed join distilleries d on d.id = ed.distillery_id where ed.expression_id = ${expressions.id} and d.owner_id = ${ownerId})`,
    })
    .from(bottles)
    .innerJoin(expressions, eq(expressions.id, bottles.expressionId))
    .innerJoin(brands, eq(brands.id, expressions.brandId))
    .leftJoin(expressionReleases, eq(expressionReleases.id, bottles.releaseId))
    .where(
      and(
        eq(bottles.ownerId, ownerId),
        eq(expressions.ownerId, ownerId),
        inArray(bottles.status, ["owned", "open"]),
        gt(bottles.fillPct, 0),
      ),
    )
    .orderBy(asc(brands.name), asc(expressions.name), asc(bottles.id));
}
