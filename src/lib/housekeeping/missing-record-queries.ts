import "server-only";
import { and, asc, count, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { ACQUISITIONS, type FieldGroup, bottles, brands, categories, distilleries, expressionDistilleries, expressionMashbills, expressionReleases, expressions, mashbillGrains, mashbills, stores } from "@/db/schema";
import { categoryFieldGroups, categoryKindsById, categorySlugById } from "@/lib/expressions/queries";
import { hiddenFields, isSingleMaltCategory, type CategoryKind } from "@/lib/expressions/rules";
import { describeMashbill, mashbillTitle, recipeKey } from "@/lib/mashbills";
import { listDismissed } from "./dismissals";
import { BOTTLE_STATUSES_LEFT_OUT, asksForPurchaseDetails, coveredByVintages, labelLacksAge, type AgeInput } from "./missing-label-rules";
import { labelNeedsDistillery, labelNeedsMashbill } from "./missing-link-rules";
import { missingScope } from "./missing-rules";
import { evidenceLine, mostCommonId, siblingAgreement, type Agreement } from "./missing-suggestions";

/**
 * Labels and bottles that lack something the Missing details section can fill in (spec 2026-11-17, "Labels" and "Bottles").
 * Each pill's queue is its ordered list of ids (brand, name, id): cheap for a home collection, one answer for the count, the
 * tab's distinct total, the page of rows and the stale-page check. Owner-scoped, minus what was left blank.
 */

export type LabelField = "msrp" | "proof" | "age" | "mashbill" | "distillery";
export type BottleField = "price" | "store" | "date";

/** The ids the owner marked "Leave blank" for this pill. */
async function skipped(ownerId: number, tab: "labels" | "bottles", field: string): Promise<Set<number>> {
  return new Set([...(await listDismissed(ownerId, missingScope(tab, field as never)))].map(Number).filter((id) => Number.isSafeInteger(id)));
}

const isBlank = (value: unknown) => value === null || value === undefined || (typeof value === "string" && value.trim() === "");

/**
 * Labels lacking MSRP, proof or an age, in brand, name, id order. A label whose vintages all carry the value is not
 * lacking it (a vintage can override its label's own); a label with no vintages, or a vintage that lacks it, is. An age is
 * only asked for where the label form asks for one (`labelLacksAge`, built on the form's own `hiddenFields`).
 */
export async function labelGapIds(ownerId: number, field: LabelField, onlyId?: number): Promise<number[]> {
  if (field === "mashbill" || field === "distillery") return linkGapIds(ownerId, field, onlyId);
  const skip = await skipped(ownerId, "labels", field);
  const blankAge = and(
    isNull(expressions.ageYears),
    isNull(expressions.ageMonths),
    isNull(expressions.ageDays),
    sql`coalesce(btrim(${expressions.ageStatement}), '') = ''`,
    eq(expressions.isNas, false),
    // A solera rum states its age as a range of years.
    isNull(expressions.soleraLowYears),
    isNull(expressions.soleraHighYears),
  );
  const candidates = await db
    .select({
      id: expressions.id,
      categoryId: expressions.categoryId,
      isAged: expressions.isAged,
      isSolera: expressions.isSolera,
      isAgedGin: expressions.isAgedGin,
      tequilaClass: expressions.tequilaClass,
    })
    .from(expressions)
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .where(and(eq(expressions.ownerId, ownerId), onlyId === undefined ? undefined : eq(expressions.id, onlyId), field === "msrp" ? isNull(expressions.msrp) : field === "proof" ? isNull(expressions.proof) : blankAge))
    .orderBy(asc(brands.name), asc(expressions.name), asc(expressions.id));
  const open = candidates.filter((row) => !skip.has(row.id));
  if (open.length === 0) return [];

  // What each candidate's vintages say about the field, grouped in code from one query.
  const releases = await db
    .select({
      expressionId: expressionReleases.expressionId,
      msrp: expressionReleases.msrp,
      proof: expressionReleases.proof,
      ageYears: expressionReleases.ageYears,
      ageMonths: expressionReleases.ageMonths,
      ageDays: expressionReleases.ageDays,
      ageStatement: expressionReleases.ageStatement,
    })
    .from(expressionReleases)
    .innerJoin(expressions, eq(expressionReleases.expressionId, expressions.id))
    .where(and(eq(expressions.ownerId, ownerId), onlyId === undefined ? undefined : eq(expressions.id, onlyId)));
  const given = new Map<number, unknown[]>();
  for (const release of releases) {
    const has =
      field === "msrp" ? release.msrp : field === "proof" ? release.proof : [release.ageYears, release.ageMonths, release.ageDays, release.ageStatement].find((value) => !isBlank(value)) ?? null;
    given.set(release.expressionId, [...(given.get(release.expressionId) ?? []), has]);
  }
  const uncovered = open.filter((row) => !coveredByVintages(given.get(row.id) ?? []));
  if (field !== "age") return uncovered.map((row) => row.id);

  const [groups, kinds, slugs] = await Promise.all([categoryFieldGroups(), categoryKindsById(), categorySlugById()]);
  return uncovered
    .filter((row) =>
      labelLacksAge({
        group: groups[row.categoryId] ?? "other",
        kind: kinds[row.categoryId] ?? null,
        slug: slugs[row.categoryId] ?? null,
        isAgedGin: row.isAgedGin,
        values: { isAged: row.isAged, isSolera: row.isSolera, tequilaClass: row.tequilaClass, ageYears: null, ageMonths: null, ageDays: null, ageStatement: null, isNas: false },
      }),
    )
    .map((row) => row.id);
}

/**
 * Labels with no distillery, or no mashbill, in brand, name, id order. A distillery is asked of every label whose brand is a
 * distiller (not a non-distiller producer); a mashbill only where the category's form has a mashbill picker, and not where
 * the label's distillery is an undisclosed placeholder. The "has one" sets come from grouped queries joined in code.
 */
async function linkGapIds(ownerId: number, field: "mashbill" | "distillery", onlyId?: number): Promise<number[]> {
  const skip = await skipped(ownerId, "labels", field);
  const only = onlyId === undefined ? undefined : eq(expressions.id, onlyId);
  const labels = await db
    .select({ id: expressions.id, categoryId: expressions.categoryId, isNdp: brands.isNdp })
    .from(expressions)
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .where(and(eq(expressions.ownerId, ownerId), only))
    .orderBy(asc(brands.name), asc(expressions.name), asc(expressions.id));
  const open = labels.filter((row) => !skip.has(row.id));
  if (open.length === 0) return [];

  if (field === "distillery") {
    const have = new Set(
      (await db.selectDistinct({ id: expressionDistilleries.expressionId }).from(expressionDistilleries).innerJoin(expressions, eq(expressionDistilleries.expressionId, expressions.id)).where(and(eq(expressions.ownerId, ownerId), only))).map((row) => row.id),
    );
    return open.filter((row) => labelNeedsDistillery({ isNdp: row.isNdp, hasDistillery: have.has(row.id) })).map((row) => row.id);
  }

  const [have, undisclosed, groups, slugs, kinds] = await Promise.all([
    db.selectDistinct({ id: expressionMashbills.expressionId }).from(expressionMashbills).innerJoin(expressions, eq(expressionMashbills.expressionId, expressions.id)).where(and(eq(expressions.ownerId, ownerId), only)),
    db
      .selectDistinct({ id: expressionDistilleries.expressionId })
      .from(expressionDistilleries)
      .innerJoin(distilleries, eq(expressionDistilleries.distilleryId, distilleries.id))
      .innerJoin(expressions, eq(expressionDistilleries.expressionId, expressions.id))
      .where(and(eq(expressions.ownerId, ownerId), eq(distilleries.disclosure, "undisclosed"), only)),
    categoryFieldGroups(),
    categorySlugById(),
    categoryKindsById(),
  ]);
  const haveSet = new Set(have.map((row) => row.id));
  const undisclosedSet = new Set(undisclosed.map((row) => row.id));
  return open
    .filter((row) =>
      labelNeedsMashbill({
        fieldGroup: groups[row.categoryId] ?? "other",
        kind: kinds[row.categoryId] ?? null,
        singleMalt: isSingleMaltCategory(slugs[row.categoryId] ?? null),
        hasMashbill: haveSet.has(row.id),
        anyUndisclosed: undisclosedSet.has(row.id),
      }),
    )
    .map((row) => row.id);
}

/** What a row says about a suggestion: the evidence line, and whether there is something to accept. */
export type Suggestion = { evidence: string; accept: boolean };

type Resolved = { agreement: Agreement; brand: string; valueText?: string; distilleryIds?: number[]; mashbillIds?: number[] };

/**
 * For each of these labels, what its siblings (the other labels of the same brand AND category) say. A sibling with no value
 * is ignored; a placeholder distillery gives nothing to infer; a recipe is the same recipe whichever mashbill row carries
 * it (`recipeKey`), and a mashbill with no recipe is only itself. The saved ids come from here too, so Accept never takes
 * an id from the page.
 */
async function resolveSuggestions(ownerId: number, field: "mashbill" | "distillery", ids: number[]): Promise<Map<number, Resolved>> {
  const out = new Map<number, Resolved>();
  if (ids.length === 0) return out;
  const targets = await db
    .select({ id: expressions.id, brandId: expressions.brandId, categoryId: expressions.categoryId, brand: brands.name })
    .from(expressions)
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .where(and(eq(expressions.ownerId, ownerId), inArray(expressions.id, ids)));
  if (targets.length === 0) return out;
  const siblings = await db
    .select({ id: expressions.id, brandId: expressions.brandId, categoryId: expressions.categoryId })
    .from(expressions)
    .where(and(eq(expressions.ownerId, ownerId), inArray(expressions.brandId, [...new Set(targets.map((row) => row.brandId))])));
  const siblingIds = siblings.map((row) => row.id);

  // Each sibling's value as a list of keys, and what a key stands for.
  const keysOf = new Map<number, string[]>();
  const names = new Map<string, string>();
  const idsOfKey = new Map<string, number[]>();
  if (field === "distillery") {
    const rows = await db
      .select({ expressionId: expressionDistilleries.expressionId, id: distilleries.id, name: distilleries.name })
      .from(expressionDistilleries)
      .innerJoin(distilleries, eq(expressionDistilleries.distilleryId, distilleries.id))
      .where(and(inArray(expressionDistilleries.expressionId, siblingIds), eq(distilleries.ownerId, ownerId), eq(distilleries.disclosure, "named")))
      .orderBy(asc(expressionDistilleries.position));
    for (const row of rows) {
      keysOf.set(row.expressionId, [...(keysOf.get(row.expressionId) ?? []), String(row.id)]);
      names.set(String(row.id), row.name);
    }
  } else {
    const links = await db
      .select({ expressionId: expressionMashbills.expressionId, mashbillId: mashbills.id, name: mashbills.name, isSecret: mashbills.isSecret, isGeneric: mashbills.isGeneric })
      .from(expressionMashbills)
      .innerJoin(mashbills, eq(expressionMashbills.mashbillId, mashbills.id))
      .where(and(inArray(expressionMashbills.expressionId, siblingIds), eq(mashbills.ownerId, ownerId)))
      .orderBy(asc(expressionMashbills.position));
    const grains = links.length === 0 ? [] : await db.select().from(mashbillGrains).where(inArray(mashbillGrains.mashbillId, [...new Set(links.map((row) => row.mashbillId))]));
    const grainsOf = new Map<number, typeof grains>();
    for (const grain of grains) grainsOf.set(grain.mashbillId, [...(grainsOf.get(grain.mashbillId) ?? []), grain]);
    for (const link of links) {
      const recipe = grainsOf.get(link.mashbillId) ?? [];
      const key = recipe.length > 0 ? recipeKey(recipe) : `id:${link.mashbillId}`;
      keysOf.set(link.expressionId, [...(keysOf.get(link.expressionId) ?? []), key]);
      idsOfKey.set(key, [...(idsOfKey.get(key) ?? []), link.mashbillId]);
      // A generic mashbill ("High Rye") has no grains: it is named by its style, as everywhere else. One with neither a recipe nor a name still gets words.
      if (!names.has(key)) names.set(key, mashbillTitle({ isSecret: link.isSecret, isGeneric: link.isGeneric, name: link.name }, describeMashbill(recipe)).trim() || "a mashbill with no recipe");
    }
  }

  const byPair = new Map<string, number[]>();
  for (const row of siblings) byPair.set(`${row.brandId}:${row.categoryId}`, [...(byPair.get(`${row.brandId}:${row.categoryId}`) ?? []), row.id]);
  for (const target of targets) {
    const others = (byPair.get(`${target.brandId}:${target.categoryId}`) ?? []).filter((id) => id !== target.id);
    const agreement = siblingAgreement(others.map((id) => keysOf.get(id) ?? []));
    const resolved: Resolved = { agreement, brand: target.brand };
    if (agreement.kind === "agree") {
      // Order is meaningful in these lists: the first agreeing sibling's own order, not the sorted one.
      const agreed = new Set(agreement.value);
      const first = others.map((id) => [...new Set(keysOf.get(id) ?? [])]).find((keys) => keys.length === agreed.size && keys.every((key) => agreed.has(key)));
      const ordered = first ?? agreement.value;
      resolved.valueText = ordered.map((key) => names.get(key) || key).join(", ");
      if (field === "distillery") resolved.distilleryIds = ordered.map(Number);
      else {
        // The mashbill row to link for each recipe: the most common among the siblings that carry it.
        const picked = ordered.map((key) => mostCommonId(idsOfKey.get(key) ?? []));
        if (picked.every((id): id is number => id !== null)) resolved.mashbillIds = picked;
      }
    }
    out.set(target.id, resolved);
  }
  return out;
}

/** The suggestion each of these labels shows. */
export async function labelSuggestions(ownerId: number, field: "mashbill" | "distillery", ids: number[]): Promise<Map<number, Suggestion>> {
  const thing = field;
  const resolved = await resolveSuggestions(ownerId, field, ids);
  return new Map(
    [...resolved].map(([id, item]) => [
      id,
      {
        evidence: evidenceLine(item.agreement, { brand: item.brand, thing, valueText: item.valueText ?? "" }),
        accept: item.agreement.kind === "agree" && (field === "distillery" ? (item.distilleryIds?.length ?? 0) > 0 : (item.mashbillIds?.length ?? 0) > 0),
      },
    ]),
  );
}

/** The rows to link if the owner accepts this label's suggestion, worked out again here; null when there is none. */
export async function suggestionToAccept(ownerId: number, field: "mashbill" | "distillery", id: number): Promise<{ distilleryIds?: number[]; mashbillIds?: number[] } | null> {
  const item = (await resolveSuggestions(ownerId, field, [id])).get(id);
  if (!item || item.agreement.kind !== "agree") return null;
  if (field === "distillery") return item.distilleryIds?.length ? { distilleryIds: item.distilleryIds } : null;
  return item.mashbillIds?.length ? { mashbillIds: item.mashbillIds } : null;
}

/** The acquisitions a price and a store are asked of, from the one rule. */
const PURCHASED = ACQUISITIONS.filter((kind) => asksForPurchaseDetails(kind));

/** Bottles lacking a price paid, a store or an acquisition date, in brand, label, id order; wishlist and sampled left out. */
export async function bottleGapIds(ownerId: number, field: BottleField, onlyId?: number): Promise<number[]> {
  const skip = await skipped(ownerId, "bottles", field);
  const lacks = field === "price" ? isNull(bottles.pricePaid) : field === "store" ? isNull(bottles.storeId) : isNull(bottles.dateAcquired);
  const rows = await db
    .select({ id: bottles.id })
    .from(bottles)
    .innerJoin(expressions, eq(bottles.expressionId, expressions.id))
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .where(
      and(
        eq(bottles.ownerId, ownerId),
        onlyId === undefined ? undefined : eq(bottles.id, onlyId),
        notInArray(bottles.status, [...BOTTLE_STATUSES_LEFT_OUT]),
        lacks,
        field === "date" ? undefined : inArray(bottles.acquisition, PURCHASED),
      ),
    )
    .orderBy(asc(brands.name), asc(expressions.name), asc(bottles.id));
  return rows.map((row) => row.id).filter((id) => !skip.has(id));
}

/** Which age boxes the label form has for a label: years, months, and the NAS button. */
export type AgeBoxes = { years: boolean; months: boolean; nas: boolean };

export type RecordRow = { id: number; name: string; meta: string; acquisition: string | null; age?: AgeBoxes; suggestion?: Suggestion };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Display rows for a page of label ids, in the order given. The age pill's rows say which age boxes the label has (the form's own rule). */
export async function labelRows(ownerId: number, ids: number[], field?: LabelField): Promise<RecordRow[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: expressions.id,
      brand: brands.name,
      name: expressions.name,
      category: categories.name,
      categoryId: expressions.categoryId,
      isAged: expressions.isAged,
      isSolera: expressions.isSolera,
      isAgedGin: expressions.isAgedGin,
      tequilaClass: expressions.tequilaClass,
    })
    .from(expressions)
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .innerJoin(categories, eq(expressions.categoryId, categories.id))
    .where(and(eq(expressions.ownerId, ownerId), inArray(expressions.id, ids)));
  const counts = new Map(
    (await db.select({ id: bottles.expressionId, n: count() }).from(bottles).where(and(eq(bottles.ownerId, ownerId), inArray(bottles.expressionId, ids))).groupBy(bottles.expressionId)).map((row) => [row.id, row.n]),
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const [groups, kinds, slugs] = field === "age" ? await Promise.all([categoryFieldGroups(), categoryKindsById(), categorySlugById()]) : [{}, {}, {}];
  const suggestions = field === "mashbill" || field === "distillery" ? await labelSuggestions(ownerId, field, ids) : new Map<number, Suggestion>();
  return ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const suggestion = suggestions.get(id);
    const base = { id, name: `${row.brand} ${row.name}`, meta: `${row.category} · ${plural(counts.get(id) ?? 0, "bottle", "bottles")}`, acquisition: null, ...(suggestion ? { suggestion } : {}) };
    if (field !== "age") return [base];
    const hidden = hiddenFields({
      group: (groups as Record<number, FieldGroup>)[row.categoryId] ?? "other",
      kind: (kinds as Record<number, CategoryKind>)[row.categoryId] ?? null,
      slug: (slugs as Record<number, string>)[row.categoryId] ?? null,
      values: { isAged: row.isAged, isSolera: row.isSolera, tequilaClass: row.tequilaClass },
      ginAged: row.isAgedGin,
    });
    return [{ ...base, age: { years: !hidden.has("ageYears"), months: !hidden.has("ageMonths"), nas: !hidden.has("isNas") } }];
  });
}

/** Display rows for a page of bottle ids, in the order given: the label, and what identifies this bottle. */
export async function bottleRows(ownerId: number, ids: number[]): Promise<RecordRow[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: bottles.id,
      brand: brands.name,
      name: expressions.name,
      sizeMl: bottles.sizeMl,
      acquisition: bottles.acquisition,
      batch: bottles.batch,
      pickName: bottles.pickName,
      barrelNumber: bottles.barrelNumber,
    })
    .from(bottles)
    .innerJoin(expressions, eq(bottles.expressionId, expressions.id))
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .where(and(eq(bottles.ownerId, ownerId), inArray(bottles.id, ids)));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const meta = [row.sizeMl ? `${row.sizeMl} ml` : null, row.batch ? `batch ${row.batch}` : null, row.pickName, row.barrelNumber ? `barrel ${row.barrelNumber}` : null, row.acquisition]
      .filter(Boolean)
      .join(" · ");
    return [{ id, name: `${row.brand} ${row.name}`, meta, acquisition: row.acquisition }];
  });
}

/** The owner's stores, for the store picker on a bottle row. */
export async function storeOptions(ownerId: number): Promise<Array<{ id: number; name: string }>> {
  return db.select({ id: stores.id, name: stores.name }).from(stores).where(eq(stores.ownerId, ownerId)).orderBy(asc(stores.name), asc(stores.id));
}

/** Whether the owner has this label (or bottle): an action checks before it saves anything. */
export async function recordBelongsTo(ownerId: number, tab: "labels" | "bottles", id: number): Promise<boolean> {
  const [row] =
    tab === "labels"
      ? await db.select({ id: expressions.id }).from(expressions).where(and(eq(expressions.id, id), eq(expressions.ownerId, ownerId))).limit(1)
      : await db.select({ id: bottles.id }).from(bottles).where(and(eq(bottles.id, id), eq(bottles.ownerId, ownerId))).limit(1);
  return row !== undefined;
}

/** What the label form's own rules need to say which age boxes a label has: its category and its aged toggles. Null when it is not the owner's. */
export async function labelAgeContext(ownerId: number, id: number): Promise<Omit<AgeInput, "values"> & { values: AgeInput["values"] } | null> {
  const [row] = await db
    .select({ categoryId: expressions.categoryId, isAgedGin: expressions.isAgedGin, isAged: expressions.isAged, isSolera: expressions.isSolera, tequilaClass: expressions.tequilaClass })
    .from(expressions)
    .where(and(eq(expressions.id, id), eq(expressions.ownerId, ownerId)))
    .limit(1);
  if (!row) return null;
  const [groups, kinds, slugs] = await Promise.all([categoryFieldGroups(), categoryKindsById(), categorySlugById()]);
  return {
    group: groups[row.categoryId] ?? "other",
    kind: kinds[row.categoryId] ?? null,
    slug: slugs[row.categoryId] ?? null,
    isAgedGin: row.isAgedGin,
    values: { isAged: row.isAged, isSolera: row.isSolera, tequilaClass: row.tequilaClass },
  };
}
