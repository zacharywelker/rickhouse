import { categoryKindsById } from "@/lib/expressions/queries";
import "server-only";
import { and, asc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  bottles,
  bottleList,
  brands,
  expressions,
  expressionReleases,
  finishes,
  stores,
  tastingNotes,
} from "@/db/schema";
import { isEffectivelyOpen } from "@/lib/bottles/opened-rules";
import type { SiblingBottle } from "./bottle-names";
import type { CompareComponent } from "./compare";
import {
  opinionScope,
  comparisonAge,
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
      nose: tastingNotes.nose,
      palate: tastingNotes.palate,
      finish: tastingNotes.finish,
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
  return shelfRows(ownerId, {
    onShelfOnly: true,
  });
}

/** One of the owner's own bottles in the shelf shape, on the shelf or not, so a finished bottle can still be compared. */
export async function fieldGuideFocus(
  ownerId: number,
  bottleId: number,
): Promise<ShelfBottle | null> {
  return (await shelfRows(ownerId, { bottleId }))[0] ?? null;
}

/** Finish names by id for the owner, for naming the finishes of compared bottles. */
export async function fieldGuideFinishNames(
  ownerId: number,
): Promise<Record<number, string>> {
  const rows = await db
    .select({ id: finishes.id, name: finishes.name })
    .from(finishes)
    .where(eq(finishes.ownerId, ownerId));
  return Object.fromEntries(rows.map((r) => [r.id, r.name]));
}

async function shelfRows(
  ownerId: number,
  scope: { onShelfOnly: true } | { bottleId: number },
): Promise<ShelfBottle[]> {
  const kinds = await categoryKindsById();
  const rows = await db
    .select({
      id: bottles.id,
      pricePaid: bottleList.pricePaid,
      components: sql<CompareComponent[]>`coalesce((select jsonb_agg(jsonb_build_object(
        'distilleryId', coalesce(em.distillery_id,
          case when (select count(*) from expression_distilleries x where x.expression_id = ${expressions.id}) = 1
            then (select x.distillery_id from expression_distilleries x where x.expression_id = ${expressions.id}) end),
        'grains', case when m.is_generic or m.is_partial or m.is_secret then null else
          (select jsonb_agg(jsonb_build_object('grain', g.grain, 'percent', g.percent) order by g.position, g.id)
           from mashbill_grains g where g.mashbill_id = m.id) end) order by em.position)
        from expression_mashbills em join mashbills m on m.id = em.mashbill_id
        where em.expression_id = ${expressions.id}), '[]'::jsonb)`,
      finishIds: sql<
        number[]
      >`array(select ef.finish_id from expression_finishes ef where ef.expression_id = ${expressions.id} order by ef.position, ef.finish_id)`,
      ageFacts: {
        ageYears: bottleList.ageYears,
        ageMonths: bottleList.ageMonths,
        ageDays: bottleList.ageDays,
        ageStatement: bottleList.ageStatement,
        isStraight: expressions.isStraight,
        isNas: sql<boolean>`case when ${bottleList.fieldGroup} = 'gin' then coalesce(${bottles.ginIsNas}, ${expressions.isNas}) else ${expressions.isNas} end`,
        isBottledInBond: expressions.isBottledInBond,
      },
      categoryId: bottleList.categoryId,
      fieldGroup: bottleList.fieldGroup,
      isAged: expressions.isAged,
      isAgedGin: expressions.isAgedGin,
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
    .innerJoin(bottleList, eq(bottleList.id, bottles.id))
    .leftJoin(expressionReleases, eq(expressionReleases.id, bottles.releaseId))
    .where(
      and(
        eq(bottles.ownerId, ownerId),
        eq(expressions.ownerId, ownerId),
        "bottleId" in scope
          ? eq(bottles.id, scope.bottleId)
          : and(
              inArray(bottles.status, ["owned", "open"]),
              gt(bottles.fillPct, 0),
            ),
      ),
    )
    .orderBy(asc(brands.name), asc(expressions.name), asc(bottles.id));
  return rows.map(
    ({ ageFacts, categoryId, fieldGroup, isAged, isAgedGin, pricePaid, ...bottle }) => ({
      ...bottle,
      pricePaid: pricePaid === null ? null : Number(pricePaid),
      ageMonths: ageToMonths(ageFacts),
      age:
        fieldGroup === "vodka" ||
        (fieldGroup === "gin" && !isAgedGin) ||
        (["rum", "amaro", "liqueur"].includes(fieldGroup) && !isAged)
          ? null
          : comparisonAge(ageFacts, kinds[categoryId] ?? "other", fieldGroup),
    }),
  );
}

/** Recorded age as one number of months (null when none is recorded); a recorded age is a point, not a range. */
function ageToMonths(f: {
  ageYears: string | null;
  ageMonths: number | null;
  ageDays: number | null;
}): { min: number; max: number } | null {
  if (f.ageYears === null && f.ageMonths === null && f.ageDays === null)
    return null;
  const m =
    Math.round(
      (Number(f.ageYears ?? 0) * 12 + (f.ageMonths ?? 0) + (f.ageDays ?? 0) / 30) * 100,
    ) / 100;
  return { min: m, max: m };
}

/** All of the owner's bottles of one label, for the bottle switcher. Wishlist entries are not bottles. */
export async function siblingBottles(
  ownerId: number,
  expressionId: number,
): Promise<SiblingBottle[]> {
  const rows = await db
    .select({
      id: bottles.id,
      status: bottles.status,
      isOpen: bottles.isOpen,
      fillPct: bottles.fillPct,
      dateOpened: bottles.dateOpened,
      dateKilled: bottles.dateKilled,
      pickName: bottles.pickName,
      pickedBy: bottles.pickedBy,
      barrelNumber: bottles.barrelNumber,
      batch: bottles.batch,
      dateAcquired: bottles.dateAcquired,
      storeName: stores.name,
      pricePaid: bottles.pricePaid,
      location: bottles.location,
    })
    .from(bottles)
    .leftJoin(stores, and(eq(stores.id, bottles.storeId), eq(stores.ownerId, ownerId)))
    .where(
      and(
        eq(bottles.ownerId, ownerId),
        eq(bottles.expressionId, expressionId),
        ne(bottles.status, "wishlist"),
      ),
    )
    .orderBy(asc(bottles.id));
  return rows.map(({ status, isOpen, dateKilled, pricePaid, ...r }) => ({
    ...r,
    state: ["killed", "sold", "traded", "sampled"].includes(status)
      ? "finished"
      : isEffectivelyOpen({ status, isOpen, dateOpened: r.dateOpened, dateKilled, fillPct: r.fillPct })
        ? "open"
        : "sealed",
    pricePaid: pricePaid === null ? null : Number(pricePaid),
  }));
}
