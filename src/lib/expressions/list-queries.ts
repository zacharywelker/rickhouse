import "server-only";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { bottles, brands, categories, distilleries, expressionDistilleries, expressionIngredients, expressionMashbills, expressionReleases, expressions, ingredients, mashbillGrains, type IngredientKind } from "@/db/schema";
import { labelGaps } from "./incomplete";
import { labelClauses } from "./queries";
import { categorySortRank, listCategory, type ListCategory } from "./list-category";
import { resolveAgeText } from "./list-age";
import { piscoCountry, piscoStyle } from "./spirit-details";
import { listDetails, mainGrain, type DetailsInput } from "./list-details";
import { buildLetterRail, buildValueRail, railBucket, railCaption } from "./list-rail";
import { formatAgeRange, formatProofRange, mergeRange, rangeSortValue, type AgeFact } from "./list-ranges";
import { GAP_KINDS, type GapKind, type LabelListGroup, type LabelListPage, type LabelListRow, type LabelListState, type RailItem } from "./list-types";

/**
 * The labels list (spec 5): the whole filtered set is read once, then ordered, grouped and paged here. A home collection is a few
 * hundred labels, and Details, ranges and category rank are worked out in code, so sorting in SQL would only duplicate them.
 */

const num = (value: string | null | undefined): number | null => (value === null || value === undefined || value === "" ? null : Number(value));

/** "Single Malt Scotch Whisky" -> "Single Malt"; the root Scotch and Irish categories have no subtype. */
function subtypeFor(slug: string, name: string, parentSlug: string | null): string | null {
  if (parentSlug !== "scotch" && parentSlug !== "irish-whiskey") return null;
  const short = name.replace(/\s+(Scotch Whisky|Irish Whiskey)$/i, "").trim();
  if (slug === "pot-still-irish-whiskey" || short === "Pot Still") return "Single Pot Still";
  return short === "" ? null : short;
}

function compareNullsLast(a: number | string | null, b: number | string | null, desc: boolean): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const order = typeof a === "string" || typeof b === "string" ? String(a).localeCompare(String(b), "en", { sensitivity: "base", numeric: true }) : a - b;
  return desc ? -order : order;
}

type Item = LabelListRow & { rank: number; proofKey: { asc: number | null; desc: number | null }; msrpKey: { asc: number | null; desc: number | null } };

/** One label with everything Details and the ranges need, read in a handful of queries for a whole set. */
export async function loadLabels(clauses: SQL[], ownerId: number) {
  const parent = alias(categories, "parent_category");
  const rows = await db
    .select({
      id: expressions.id, name: expressions.name, brand: brands.name, brandId: expressions.brandId,
      categoryName: categories.name, categorySlug: categories.slug, fieldGroup: categories.fieldGroup, parentSlug: parent.slug, parentName: parent.name,
      proof: expressions.proof, msrp: expressions.msrp, ageYears: expressions.ageYears, ageMonths: expressions.ageMonths, ageDays: expressions.ageDays, ageYearsSource: expressions.ageYearsSource, ageStatement: expressions.ageStatement, isNas: expressions.isNas, isAged: expressions.isAged, isAgedGin: expressions.isAgedGin, alwaysSingleBarrel: expressions.alwaysSingleBarrel,
      isBottledInBond: expressions.isBottledInBond, isCaskStrength: expressions.isCaskStrength, peatStatus: expressions.peatStatus,
      tequilaClass: expressions.tequilaClass, mezcalProduction: expressions.mezcalProduction, brandyGrade: expressions.brandyGrade,
      brandyVintageYear: expressions.brandyVintageYear, calvadosAppellation: expressions.calvadosAppellation, ginStyle: expressions.ginStyle,
      amaroStyle: expressions.amaroStyle, molassesOrCane: expressions.molassesOrCane, regions: expressions.regions,
      originCountry: expressions.originCountry, originRegion: expressions.originRegion,
    })
    .from(expressions)
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .innerJoin(categories, eq(expressions.categoryId, categories.id))
    .leftJoin(parent, eq(categories.parentId, parent.id))
    .where(and(...clauses));

  const ids = rows.map((r) => r.id);
  const [releases, owned, links, grains, places] = ids.length === 0 ? [[], [], [], [], []] : await Promise.all([
    db.select({ expressionId: expressionReleases.expressionId, proof: expressionReleases.proof, msrp: expressionReleases.msrp, ageYears: expressionReleases.ageYears, ageMonths: expressionReleases.ageMonths, ageDays: expressionReleases.ageDays, ageStatement: expressionReleases.ageStatement })
      .from(expressionReleases).where(inArray(expressionReleases.expressionId, ids)),
    db.select({ expressionId: bottles.expressionId, count: sql<number>`count(*)::int`, singleBarrel: sql<boolean>`bool_or(${bottles.isSingleBarrel})` })
      .from(bottles).where(and(eq(bottles.ownerId, ownerId), inArray(bottles.expressionId, ids))).groupBy(bottles.expressionId),
    db.select({ expressionId: expressionIngredients.expressionId, kind: ingredients.kind, name: ingredients.name, family: ingredients.family })
      .from(expressionIngredients).innerJoin(ingredients, eq(expressionIngredients.ingredientId, ingredients.id))
      .where(inArray(expressionIngredients.expressionId, ids)).orderBy(asc(expressionIngredients.position)),
    db.select({ expressionId: expressionMashbills.expressionId, mashbillId: expressionMashbills.mashbillId, position: expressionMashbills.position, grain: mashbillGrains.grain, percent: mashbillGrains.percent })
      .from(expressionMashbills).innerJoin(mashbillGrains, eq(mashbillGrains.mashbillId, expressionMashbills.mashbillId))
      .where(inArray(expressionMashbills.expressionId, ids)).orderBy(asc(expressionMashbills.position), asc(mashbillGrains.position)),
    db.select({ expressionId: expressionDistilleries.expressionId, state: distilleries.state, region: distilleries.region, country: distilleries.country })
      .from(expressionDistilleries).innerJoin(distilleries, eq(expressionDistilleries.distilleryId, distilleries.id))
      .where(inArray(expressionDistilleries.expressionId, ids)).orderBy(asc(expressionDistilleries.position)),
  ]);

  const releasesOf = new Map<number, typeof releases>();
  for (const r of releases) releasesOf.set(r.expressionId, [...(releasesOf.get(r.expressionId) ?? []), r]);
  const ownedOf = new Map(owned.map((o) => [o.expressionId, o]));
  const ingredientsOf = new Map<number, Array<{ kind: IngredientKind; name: string }>>();
  for (const l of links) ingredientsOf.set(l.expressionId, [...(ingredientsOf.get(l.expressionId) ?? []), { kind: l.kind as IngredientKind, name: l.name }]);
  const grapesOf = new Map<number, number>();
  for (const l of links) if (l.kind === "distillate" && l.family === "grape") grapesOf.set(l.expressionId, (grapesOf.get(l.expressionId) ?? 0) + 1);
  // Where a label is made, from its distilleries in link order (the label's own fields, where its form has them, win in detailsInputOf).
  const placesOf = new Map<number, { states: string[]; regions: string[]; countries: string[] }>();
  const distinct = (list: string[], value: string | null) => (value && value.trim() !== "" && !list.includes(value) ? [...list, value] : list);
  for (const d of places) {
    const have = placesOf.get(d.expressionId) ?? { states: [], regions: [], countries: [] };
    placesOf.set(d.expressionId, { states: distinct(have.states, d.state), regions: distinct(have.regions, d.region), countries: distinct(have.countries, d.country) });
  }
  const grainsOf = new Map<number, Array<{ grain: string; percent: number }>>();
  const firstBill = new Map<number, number>();
  for (const g of grains) {
    if (!firstBill.has(g.expressionId)) firstBill.set(g.expressionId, g.mashbillId);
    if (firstBill.get(g.expressionId) === g.mashbillId) grainsOf.set(g.expressionId, [...(grainsOf.get(g.expressionId) ?? []), { grain: g.grain, percent: Number(g.percent) }]);
  }

  return rows.map((r) => ({
    r,
    vintages: releasesOf.get(r.id) ?? [],
    owned: ownedOf.get(r.id),
    ingredients: ingredientsOf.get(r.id) ?? [],
    grains: grainsOf.get(r.id) ?? [],
    grapes: grapesOf.get(r.id) ?? 0,
    places: placesOf.get(r.id) ?? { states: [], regions: [], countries: [] },
  }));
}
export type LoadedLabel = Awaited<ReturnType<typeof loadLabels>>[number];

/** The vintage's age facts: a blank vintage inherits the label's, so it is null here. */
export const vintageAge = (v: { ageYears: string | null; ageMonths: number | null; ageDays: number | null; ageStatement: string | null }): AgeFact | null => {
  const years = num(v.ageYears);
  const blank = years === null && v.ageMonths === null && v.ageDays === null && (v.ageStatement ?? "").trim() === "";
  return blank ? null : { years, isNas: false };
};

export function detailsInputOf(l: LoadedLabel, ageText: string | null): DetailsInput {
  const { r } = l;
  return {
    slug: r.categorySlug, parentSlug: r.parentSlug, fieldGroup: r.fieldGroup, proof: r.proof,
    isBottledInBond: r.isBottledInBond, isCaskStrength: r.isCaskStrength, singleBarrel: r.alwaysSingleBarrel || (l.owned?.singleBarrel ?? false), peatStatus: r.peatStatus,
    isNas: r.isNas, ageText, isAged: r.fieldGroup === "gin" ? r.isAgedGin : r.isAged, tequilaClass: r.tequilaClass, mezcalProduction: r.mezcalProduction,
    brandyGrade: r.brandyGrade, brandyVintageYear: r.brandyVintageYear, calvadosAppellation: r.calvadosAppellation, ginStyle: r.ginStyle,
    amaroStyle: r.amaroStyle, molassesOrCane: r.molassesOrCane, scotchRegions: r.regions && r.regions.length > 0 ? r.regions : l.places.regions.length > 0 ? l.places.regions : null,
    originCountry: r.originCountry ?? (l.places.countries.join(", ") || null), originRegion: r.originRegion ?? ((l.places.states.length > 0 ? l.places.states : l.places.regions).join(", ") || null),
    piscoStyle: r.categorySlug === "pisco" ? piscoStyle(piscoCountry(l.places.countries), l.grapes, r.proof ? Number(r.proof) / 2 : null) : null,
    ingredients: l.ingredients, mainGrain: mainGrain(l.grains), subtypeName: subtypeFor(r.categorySlug, r.categoryName, r.parentSlug),
  };
}

/**
 * What the Details age fact reads for the label. When its vintages carry ages of their own, the label's own statement and
 * months are not allowed to hide them.
 */
export const ageTextOf = (l: LoadedLabel, ranged: string | null, vintagesHaveAges = false): string | null =>
  resolveAgeText({
    group: l.r.fieldGroup, statement: vintagesHaveAges ? null : l.r.ageStatement, years: l.r.ageYears,
    months: vintagesHaveAges ? null : l.r.ageMonths, days: vintagesHaveAges ? null : l.r.ageDays, source: l.r.ageYearsSource, ranged,
  });

export const labelAgeFact = (l: LoadedLabel): AgeFact => ({ years: num(l.r.ageYears), isNas: l.r.isNas });


export async function queryLabelList(state: LabelListState, ownerId: number): Promise<LabelListPage> {
  const gaps = await labelGaps(ownerId);
  const gapCounts = Object.fromEntries(GAP_KINDS.map((kind) => [kind, 0])) as Record<GapKind, number>;
  for (const kinds of gaps.values()) for (const kind of kinds) gapCounts[kind] += 1;

  const clauses = await labelClauses(state, ownerId);
  if (state.incomplete !== null) {
    const wanted = state.incomplete;
    const ids = [...gaps].filter(([, kinds]) => wanted === "any" || kinds.some((k) => wanted.includes(k))).map(([id]) => id);
    clauses.push(ids.length > 0 ? inArray(expressions.id, ids) : sql`false`);
  }

  const loaded = await loadLabels(clauses, ownerId);

  const items: Item[] = loaded.map((l) => {
    const { r, vintages } = l;
    const proof = mergeRange(num(r.proof), vintages.map((v) => num(v.proof)));
    const msrp = mergeRange(num(r.msrp), vintages.map((v) => num(v.msrp)));
    const category: ListCategory = listCategory({ name: r.categoryName, slug: r.categorySlug, parentSlug: r.parentSlug, parentName: r.parentName });
    const input = detailsInputOf(l, ageTextOf(l, formatAgeRange(labelAgeFact(l), vintages.map(vintageAge)), vintages.some((v) => vintageAge(v) !== null)));
    const groupKey = state.group === "brand" ? `brand:${r.brandId}` : state.group === "category" ? `category:${category.slug}` : null;
    return {
      id: r.id, groupKey, brand: r.brand, brandId: r.brandId, name: r.name, category, details: listDetails(input),
      proofText: formatProofRange(proof), msrp, bottleCount: l.owned?.count ?? 0, vintageCount: vintages.length,
      gaps: gaps.get(r.id) ?? [], rank: categorySortRank(category),
      proofKey: { asc: rangeSortValue(proof, false), desc: rangeSortValue(proof, true) }, msrpKey: { asc: rangeSortValue(msrp, false), desc: rangeSortValue(msrp, true) },
    };
  });

  const desc = state.desc;
  const inside = (a: Item, b: Item): number => {
    let order = 0;
    switch (state.sort) {
      case "brand": order = state.group === "brand" ? compareNullsLast(a.name, b.name, desc) : compareNullsLast(a.brand, b.brand, desc) || compareNullsLast(a.name, b.name, desc); break;
      case "name": order = compareNullsLast(a.name, b.name, desc); break;
      case "category": order = compareNullsLast(a.rank, b.rank, desc) || compareNullsLast(a.category.name, b.category.name, desc); break;
      case "details": order = compareNullsLast(a.rank, b.rank, desc) || compareNullsLast(`${a.details.facts.join(" ")} ${a.details.origin ?? ""}`.trim(), `${b.details.facts.join(" ")} ${b.details.origin ?? ""}`.trim(), desc); break;
      case "proof": order = compareNullsLast(desc ? a.proofKey.desc : a.proofKey.asc, desc ? b.proofKey.desc : b.proofKey.asc, desc); break;
      case "msrp": order = compareNullsLast(desc ? a.msrpKey.desc : a.msrpKey.asc, desc ? b.msrpKey.desc : b.msrpKey.asc, desc); break;
      case "bottles": order = compareNullsLast(a.bottleCount, b.bottleCount, desc); break;
    }
    // A stable tiebreak so paging never reshuffles.
    return order || a.brand.localeCompare(b.brand, "en", { sensitivity: "base" }) || a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }) || a.id - b.id;
  };
  const outer = (a: Item, b: Item): number =>
    state.group === "brand" ? a.brand.localeCompare(b.brand, "en", { sensitivity: "base" }) || a.brandId - b.brandId
    : state.group === "category" ? a.rank - b.rank || a.category.name.localeCompare(b.category.name)
    : 0;
  items.sort((a, b) => outer(a, b) || inside(a, b));

  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / state.pageSize));
  const page = Math.min(state.page, pageCount);
  const start = (page - 1) * state.pageSize;
  const slice = items.slice(start, start + state.pageSize);

  const totals = new Map<string, number>();
  for (const item of items) if (item.groupKey) totals.set(item.groupKey, (totals.get(item.groupKey) ?? 0) + 1);
  const groups: LabelListGroup[] = [];
  slice.forEach((item, index) => {
    if (item.groupKey === null || groups.some((g) => g.key === item.groupKey)) return;
    groups.push({
      key: item.groupKey, name: state.group === "brand" ? item.brand : item.category.name, paletteKey: state.group === "category" ? item.category.paletteKey : null,
      total: totals.get(item.groupKey) ?? 0, continued: index === 0 && start > 0 && items[start - 1]!.groupKey === item.groupKey,
    });
  });

  return {
    rows: slice.map(({ rank: _rank, proofKey: _p, msrpKey: _m, ...row }) => row), groups, total, pageCount, page,
    rail: { caption: railCaption(state), items: buildRail(state, items) }, gapCounts, gapAny: gaps.size,
  };
}


/** The jump rail over the whole ordered list (spec 5.11): letters for text order, value ticks for proof or MSRP, nothing otherwise. */
function buildRail(state: LabelListState, items: Item[]): RailItem[] {
  const caption = railCaption(state);
  if (caption === null) return [];
  if (caption === "Proof" || caption === "MSRP") {
    const key = (item: Item) => (caption === "Proof" ? item.proofKey : item.msrpKey)[state.desc ? "desc" : "asc"];
    const values = items.map(key).filter((v): v is number => v !== null);
    if (values.length === 0) return [];
    return buildValueRail(caption === "Proof" ? "proof" : "msrp", Math.min(...values), Math.max(...values), (tick) => {
      const index = items.findIndex((item) => {
        const v = key(item);
        return v !== null && (state.desc ? v <= tick : v >= tick);
      });
      return index < 0 ? null : { before: index, rowId: items[index]!.id };
    }, state.pageSize, state.desc);
  }
  const text = (item: Item) => (state.group === "brand" || caption === "Brand" ? item.brand : item.name);
  const first = new Map<string, { bucket: string; firstRowId: number; firstGroupKey: string | null; before: number }>();
  items.forEach((item, index) => {
    const bucket = railBucket(text(item));
    if (!first.has(bucket)) first.set(bucket, { bucket, firstRowId: item.id, firstGroupKey: item.groupKey, before: index });
  });
  // Brand grouping keeps brands A–Z whatever the label sort direction.
  return buildLetterRail([...first.values()], state.pageSize, state.group === "brand" ? false : state.desc);
}

/** Unfiltered counts for the Category and Brand lists (spec 5.12), so a chip's list does not shrink as filters apply. */
export async function labelFacets(ownerId: number): Promise<{
  /** One entry per displayed category; a broad one (Scotch Whisky) carries the ids of all its subtypes, so one checkbox filters them all. */
  categories: Array<{ id: number; ids: number[]; category: ListCategory; count: number }>;
  brands: Array<{ id: number; name: string; count: number }>;
}> {
  const parent = alias(categories, "parent_category");
  const [byCategory, byBrand] = await Promise.all([
    db.select({ id: categories.id, name: categories.name, slug: categories.slug, parentSlug: parent.slug, parentName: parent.name, count: sql<number>`count(*)::int` })
      .from(expressions).innerJoin(categories, eq(expressions.categoryId, categories.id)).leftJoin(parent, eq(categories.parentId, parent.id))
      .where(eq(expressions.ownerId, ownerId)).groupBy(categories.id, parent.slug, parent.name),
    db.select({ id: brands.id, name: brands.name, count: sql<number>`count(*)::int` })
      .from(expressions).innerJoin(brands, eq(expressions.brandId, brands.id)).where(eq(expressions.ownerId, ownerId)).groupBy(brands.id),
  ]);
  return {
    categories: [...byCategory
      .map((c) => ({ id: c.id, category: listCategory({ name: c.name, slug: c.slug, parentSlug: c.parentSlug, parentName: c.parentName }), count: c.count }))
      .reduce((merged, c) => {
        const have = merged.get(c.category.slug);
        if (have) {
          have.ids.push(c.id);
          have.count += c.count;
        } else merged.set(c.category.slug, { id: c.id, ids: [c.id], category: c.category, count: c.count });
        return merged;
      }, new Map<string, { id: number; ids: number[]; category: ListCategory; count: number }>())
      .values()]
      .sort((a, b) => categorySortRank(a.category) - categorySortRank(b.category) || a.category.name.localeCompare(b.category.name)),
    brands: byBrand.sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" })),
  };
}
