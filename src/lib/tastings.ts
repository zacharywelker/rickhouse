import "server-only";
import { and, asc, avg, count, desc, eq, gt, gte, ilike, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { FieldGroup } from "@/db/schema";
import { db } from "@/db";
import { bottles, brands, categories, expressionReleases, expressions, tastingNotes } from "@/db/schema";
import type { tastingPatchSchema, tastingSchema } from "@/lib/expressions/schema";
import { unknownTags, WHEELS, type WheelId } from "@/lib/tasting-wheels";
import { wheelOfLabel } from "@/lib/tasting-wheel-for";
import { photoIsCutoutSql, photoPathSql } from "@/lib/journal-photo-sql";
import { likePattern } from "@/lib/journal/like";
import { LOGGABLE_STATUSES } from "@/lib/journal/loggable";
import { provenanceOf, type Provenance } from "@/lib/provenance";

export type TastingSort = "new" | "high" | "low";

export type TastingQuery = {
  page: number;
  size: number;
  q?: string;
  sort?: TastingSort;
  category?: string;
  minRating?: number;
  flavor?: string;
};

export type TastingRow = Pick<
  typeof tastingNotes.$inferSelect,
  "id" | "bottleId" | "source" | "tastedAt" | "tastedOn" | "rating" | "tags" | "nose" | "palate" | "finish" | "overall"
> & {
  expressionId: number;
  labelId: number;
  brand: string;
  name: string;
  category: string;
  categoryName: string;
  fieldGroup: FieldGroup;
  thumbPath: string | null;
  /** Whether that photo is a cutout (null: not yet known, drawn as one). */
  thumbIsCutout: boolean | null;
  provenance: Provenance | null;
  bottleIsOpen: boolean | null;
  fillPct: number | null;
  dateOpened: string | null;
};

/** The shared tasting row projection and joins; callers must scope it to the owner. */
function tastingSelect() {
  return db
    .select({
      id: tastingNotes.id,
      bottleId: tastingNotes.bottleId,
      expressionId: expressions.id,
      labelId: expressions.id,
      brand: brands.name,
      name: expressions.name,
      category: categories.name,
      categoryName: categories.name,
      fieldGroup: categories.fieldGroup,
      bottleIsOpen: bottles.isOpen,
      fillPct: bottles.fillPct,
      dateOpened: bottles.dateOpened,
      isSingleBarrel: bottles.isSingleBarrel,
      isSingleBarrelPick: bottles.isSingleBarrelPick,
      pickName: bottles.pickName,
      pickedBy: bottles.pickedBy,
      barrelNumber: bottles.barrelNumber,
      releaseName: expressionReleases.name,
      bottleBatch: bottles.batch,
      releaseYear: bottles.releaseYear,
      source: tastingNotes.source,
      tastedAt: tastingNotes.tastedAt,
      tastedOn: tastingNotes.tastedOn,
      rating: tastingNotes.rating,
      tags: tastingNotes.tags,
      nose: tastingNotes.nose,
      palate: tastingNotes.palate,
      finish: tastingNotes.finish,
      overall: tastingNotes.overall,
      // The bottle's own photo, then its release's, then its label's; the flag is that photo's.
      thumbPath: photoPathSql,
      thumbIsCutout: photoIsCutoutSql,
    })
    .from(tastingNotes)
    .innerJoin(expressions, eq(expressions.id, tastingNotes.expressionId))
    .innerJoin(brands, eq(brands.id, expressions.brandId))
    .innerJoin(categories, eq(categories.id, expressions.categoryId))
    .leftJoin(bottles, eq(bottles.id, tastingNotes.bottleId))
    .leftJoin(expressionReleases, eq(expressionReleases.id, bottles.releaseId));
}

function tastingRows(rows: Awaited<ReturnType<typeof tastingSelect>>): TastingRow[] {
  return rows.map(({ isSingleBarrel, isSingleBarrelPick, pickName, pickedBy, barrelNumber, releaseName, bottleBatch, releaseYear, ...row }) => ({
    ...row,
    provenance: row.bottleId === null ? null : provenanceOf({ isSingleBarrel, isSingleBarrelPick, pickName, pickedBy, barrelNumber, releaseName, bottleBatch, releaseYear }),
  }));
}

/** The filters of the history list, scoped to the owner; `queryTastings` and `tastingPage` must agree on them. */
function historyWhere(ownerId: number, query: TastingQuery) {
  const mine = eq(tastingNotes.ownerId, ownerId);
  // Every word must match somewhere (brand, label, a text, the place or a flavor word), so "weller 12" finds Weller 12 Year.
  const words = (query.q ?? "").split(/\s+/).filter(Boolean).slice(0, 8);
  return and(
    mine,
    ...words.map((word) => {
      const pattern = likePattern(word);
      return or(
        ilike(brands.name, pattern),
        ilike(expressions.name, pattern),
        ilike(tastingNotes.nose, pattern),
        ilike(tastingNotes.palate, pattern),
        ilike(tastingNotes.finish, pattern),
        ilike(tastingNotes.overall, pattern),
        ilike(tastingNotes.tastedAt, pattern),
        sql`exists (select 1 from unnest(${tastingNotes.tags}) t where regexp_replace(t, '^.*/', '') ilike ${pattern})`,
      );
    }),
    query.category ? eq(categories.name, query.category) : undefined,
    query.minRating !== undefined ? gte(tastingNotes.rating, String(query.minRating)) : undefined,
    query.flavor ? sql`exists (select 1 from unnest(${tastingNotes.tags}) t where regexp_replace(t, '^.*/', '') = ${query.flavor})` : undefined,
  );
}

const NEWEST = [desc(tastingNotes.tastedOn), desc(tastingNotes.id)];

/** The history list's order: rating sorts put unrated pours last, and every sort ends newest first. */
function historyOrder(sort: TastingSort | undefined) {
  return sort === "high"
    ? [sql`${tastingNotes.rating} desc nulls last`, ...NEWEST]
    : sort === "low"
      ? [sql`${tastingNotes.rating} asc nulls last`, ...NEWEST]
      : NEWEST;
}

/**
 * The owner's filtered, sorted tasting history, with each label and (when it has one) its bottle. A
 * tasting belongs to a label, so a pour of a bottle the owner does not have is here too (SPEC M9).
 */
export async function queryTastings(
  ownerId: number,
  query: TastingQuery,
): Promise<{ total: number; pageCount: number; page: number; rows: TastingRow[] }> {
  const where = historyWhere(ownerId, query);
  const [counted] = await db.select({ total: count() })
    .from(tastingNotes)
    .innerJoin(expressions, eq(expressions.id, tastingNotes.expressionId))
    .innerJoin(brands, eq(brands.id, expressions.brandId))
    .innerJoin(categories, eq(categories.id, expressions.categoryId))
    .where(where);
  const total = counted?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / query.size));
  const page = Math.max(1, Math.min(query.page, pageCount));
  const order = historyOrder(query.sort);

  const rows = await tastingSelect()
    .where(where)
    .orderBy(...order)
    .limit(query.size)
    .offset((page - 1) * query.size);

  return {
    total, pageCount, page,
    rows: tastingRows(rows),
  };
}

/**
 * The 1-based page of the history list that holds a tasting, under the same filters, sort and page size as `queryTastings`: how many
 * rows sort before it, divided by the page size. Null when it is not in the filtered set (or is not the owner's).
 */
export async function tastingPage(ownerId: number, id: number, query: TastingQuery): Promise<number | null> {
  const where = historyWhere(ownerId, query);
  const from = () => db.select({ n: count() }).from(tastingNotes)
    .innerJoin(expressions, eq(expressions.id, tastingNotes.expressionId))
    .innerJoin(brands, eq(brands.id, expressions.brandId))
    .innerJoin(categories, eq(categories.id, expressions.categoryId));
  const [target] = await db.select({ tastedOn: tastingNotes.tastedOn, rating: tastingNotes.rating }).from(tastingNotes)
    .innerJoin(expressions, eq(expressions.id, tastingNotes.expressionId))
    .innerJoin(brands, eq(brands.id, expressions.brandId))
    .innerJoin(categories, eq(categories.id, expressions.categoryId))
    .where(and(where, eq(tastingNotes.id, id)));
  if (!target) return null;

  // Rows that sort before it: first by rating (when the sort has one), then newest first with the id as the last word.
  const newerThanIt = or(
    gt(tastingNotes.tastedOn, target.tastedOn),
    and(eq(tastingNotes.tastedOn, target.tastedOn), gt(tastingNotes.id, id)),
  );
  const rated = target.rating !== null;
  const ahead = query.sort === "high"
    ? (rated ? or(gt(tastingNotes.rating, target.rating!), and(eq(tastingNotes.rating, target.rating!), newerThanIt)) : or(isNotNull(tastingNotes.rating), and(isNull(tastingNotes.rating), newerThanIt)))
    : query.sort === "low"
      ? (rated ? or(lt(tastingNotes.rating, target.rating!), and(eq(tastingNotes.rating, target.rating!), newerThanIt)) : or(isNotNull(tastingNotes.rating), and(isNull(tastingNotes.rating), newerThanIt)))
      : newerThanIt;
  const [before] = await from().where(and(where, ahead));
  return Math.floor((before?.n ?? 0) / query.size) + 1;
}

/** The owner's pours of a label, newest first, capped at 500. */
export async function queryLabelTastings(ownerId: number, labelId: number): Promise<TastingRow[]> {
  const rows = await tastingSelect()
    .where(and(eq(tastingNotes.ownerId, ownerId), eq(tastingNotes.expressionId, labelId)))
    .orderBy(desc(tastingNotes.tastedOn), desc(tastingNotes.id))
    .limit(500);
  return tastingRows(rows);
}

/** Up to four distinct requested pours, in request order, omitting other owners' pours. */
export async function queryTastingsByIds(ownerId: number, ids: number[]): Promise<TastingRow[]> {
  const selected = [...new Set(ids)].slice(0, 4);
  if (selected.length === 0) return [];
  const rows = await tastingSelect()
    .where(and(eq(tastingNotes.ownerId, ownerId), inArray(tastingNotes.id, selected)));
  const byId = new Map(tastingRows(rows).map((row) => [row.id, row]));
  return selected.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

/** How many tastings the owner has, with no filters. */
export async function countTastings(ownerId: number): Promise<number> {
  const [row] = await db.select({ total: count() }).from(tastingNotes).where(eq(tastingNotes.ownerId, ownerId));
  return row?.total ?? 0;
}

/** The distinct category names of the owner's tastings, sorted. */
export async function tastingCategories(ownerId: number): Promise<string[]> {
  const rows = await db
    .selectDistinct({ name: categories.name })
    .from(tastingNotes)
    .innerJoin(expressions, eq(expressions.id, tastingNotes.expressionId))
    .innerJoin(categories, eq(categories.id, expressions.categoryId))
    .where(eq(tastingNotes.ownerId, ownerId))
    .orderBy(asc(categories.name));
  return rows.map((row) => row.name);
}

/** All pours since the inclusive date, with the category leading by rated average. */
export async function queryWeekSummary(
  ownerId: number,
  sinceIso: string,
): Promise<{ count: number; leader: { category: string; average: number } | null }> {
  const where = and(eq(tastingNotes.ownerId, ownerId), gte(tastingNotes.tastedOn, sinceIso));
  const [counted] = await db.select({ count: count() }).from(tastingNotes).where(where);
  const average = avg(tastingNotes.rating);
  const [leader] = await db.select({ category: categories.name, average })
    .from(tastingNotes)
    .innerJoin(expressions, eq(expressions.id, tastingNotes.expressionId))
    .innerJoin(categories, eq(categories.id, expressions.categoryId))
    .where(and(where, isNotNull(tastingNotes.rating)))
    .groupBy(categories.name)
    .orderBy(desc(average), desc(count()), asc(categories.name))
    .limit(1);
  return {
    count: counted?.count ?? 0,
    leader: leader ? { category: leader.category, average: Number(leader.average) } : null,
  };
}

export type TastingResult =
  /** `bottleId` is the tasting's own bottle (stored one on update), which callers must use for any bottle follow-up. */
  | { ok: true; id: number; bottleId: number | null }
  | { ok: false; status: 404 | 422; message: string; fields?: Record<string, string> };

const gone = (message: string): TastingResult => ({ ok: false, status: 404, message });

/** A 422 when a tasting's flavor keys are not on the label's wheel; with no wheel, any key is. */
function tagProblem(wheel: WheelId | null, tags: string[]): TastingResult | null {
  const bad = unknownTags(wheel, tags);
  if (bad.length === 0) return null;
  const message =
    wheel === null
      ? "There is no flavor list for this kind of spirit yet."
      : `Not a flavor on the ${WHEELS[wheel].name}: ${bad.slice(0, 3).join(", ")}.`;
  return { ok: false, status: 422, message, fields: { tags: message } };
}

/**
 * Logs a tasting of one of the owner's labels. A bottle, when given, must be the owner's bottle of that label, and
 * makes the source "owned". Flavors must be on the label's wheel.
 */
export async function createTasting(ownerId: number, input: z.infer<typeof tastingSchema>): Promise<TastingResult> {
  const label = await wheelOfLabel(input.expressionId, ownerId);
  if (!label) return gone("That label is gone.");

  if (input.bottleId !== null) {
    const own = await db.$count(
      bottles,
      and(eq(bottles.id, input.bottleId), eq(bottles.ownerId, ownerId), eq(bottles.expressionId, input.expressionId)),
    );
    if (own === 0) {
      const message = "That isn't one of your bottles of this label.";
      return { ok: false, status: 422, message, fields: { bottleId: message } };
    }
  }
  const problem = tagProblem(label.wheel, input.tags);
  if (problem) return problem;

  const { expressionId, bottleId, source, ...rest } = input;
  const [row] = await db
    .insert(tastingNotes)
    .values({ ownerId, expressionId, bottleId, source: bottleId === null ? source : "owned", ...rest })
    .returning({ id: tastingNotes.id });
  return { ok: true, id: row!.id, bottleId };
}

/**
 * Changes a tasting of the owner's; its label stays. `bottleId` absent keeps its bottle; a number must be the owner's bottle of the
 * same label (then the source is "owned"); null removes the bottle and stores the posted source, which must be a remote one.
 */
export async function updateTasting(ownerId: number, id: number, input: z.infer<typeof tastingPatchSchema>): Promise<TastingResult> {
  const [note] = await db
    .select({ expressionId: tastingNotes.expressionId, bottleId: tastingNotes.bottleId })
    .from(tastingNotes)
    .where(and(eq(tastingNotes.id, id), eq(tastingNotes.ownerId, ownerId)))
    .limit(1);
  if (!note) return gone("That tasting is gone.");

  const { bottleId: asked, source, ...rest } = input;
  if (asked !== undefined && asked !== null) {
    // Fail closed: anything but a number that is the owner's bottle of this label is refused, whatever its type.
    const own = typeof asked === "number" && Number.isInteger(asked) && asked > 0 && asked <= 2_147_483_647
      ? await db.$count(bottles, and(eq(bottles.id, asked), eq(bottles.ownerId, ownerId), eq(bottles.expressionId, note.expressionId)))
      : 0;
    if (own === 0) {
      const message = "That isn't one of your bottles of this label.";
      return { ok: false, status: 422, message, fields: { bottleId: message } };
    }
  } else if (asked === null && source === "owned") {
    const message = "Pick where it was tasted.";
    return { ok: false, status: 422, message, fields: { source: message } };
  }

  const label = await wheelOfLabel(note.expressionId, ownerId);
  const problem = tagProblem(label?.wheel ?? null, input.tags);
  if (problem) return problem;

  const bottleId = asked === undefined ? note.bottleId : asked;
  await db
    .update(tastingNotes)
    .set({ ...rest, ...(asked === undefined ? {} : { bottleId }), source: bottleId === null ? source : "owned" })
    .where(and(eq(tastingNotes.id, id), eq(tastingNotes.ownerId, ownerId)));
  return { ok: true, id, bottleId };
}

/** The deleted tasting's label and bottle (for refreshing their pages), or null when it is not the owner's. */
export async function deleteTastingReturning(ownerId: number, id: number): Promise<{ labelId: number; bottleId: number | null } | null> {
  const rows = await db
    .delete(tastingNotes)
    .where(and(eq(tastingNotes.id, id), eq(tastingNotes.ownerId, ownerId)))
    .returning({ labelId: tastingNotes.expressionId, bottleId: tastingNotes.bottleId });
  return rows[0] ?? null;
}

/** False when the tasting is not the owner's. */
export async function deleteTasting(ownerId: number, id: number): Promise<boolean> {
  return (await deleteTastingReturning(ownerId, id)) !== null;
}

/** The label and id of one of the owner's shelf bottles (owned or open, what the composer can choose), or null otherwise. */
export async function ownedBottleTarget(ownerId: number, bottleId: number): Promise<{ labelId: number; bottleId: number } | null> {
  const [row] = await db.select({ labelId: bottles.expressionId }).from(bottles).where(and(eq(bottles.id, bottleId), eq(bottles.ownerId, ownerId), inArray(bottles.status, [...LOGGABLE_STATUSES]))).limit(1);
  return row ? { labelId: row.labelId, bottleId } : null;
}
