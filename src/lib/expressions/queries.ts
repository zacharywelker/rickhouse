import "server-only";
import { and, asc, asc as sqlAsc, desc, desc as sqlDesc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import type { TabBottle } from "@/lib/bottles/tab-title";
import { readAssignment, type Assignment } from "@/lib/mashbill-styles/catalog";
import { describeMashbill, mashbillTitle } from "@/lib/mashbills";
import { shareText } from "./links";
import { categoryKinds, type CategoryKind, type LabelDates } from "./rules";
import {
  bottleImages,
  bottles,
  brands,
  categories,
  cooperages,
  distilleries,
  expressionDistilleries,
  expressionFinishes,
  expressionFinishMashbills,
  expressionIngredients,
  expressionMashbills,
  expressionReleases,
  expressions,
  finishes,
  ingredients,
  mashbillGrains,
  mashbills,
  stores,
  tastingNotes,
  type FieldGroup,
} from "@/db/schema";
import { styleClause } from "@/lib/mashbill-styles/filter-query";
import type { LabelFilters } from "@/lib/expressions/filters";
import { matchingLabelIds } from "@/lib/expressions/label-search";
import { loadLabelDocs } from "@/lib/expressions/label-search-docs";
import type { LinkedRow } from "@/components/expressions/ordered-picker";

/** One line of a finish: the mashbill it went on and that combination's share of the label. */
export type PairLine = { mashbillId: number; share: string | null };
/** A finish with its own share (the sum of its lines, once every line has one) and the mashbills it went on. */
export type LinkedFinish = LinkedEntity & { share: string | null; mashbills: PairLine[]; finishType?: string };

export type LinkedEntity = {
  id: number;
  name: string;
  slug: string | null;
  amount: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  /** Distilleries and mashbills: worked out by the owner, not stated on the label. */
  inferred?: boolean;
  /** Distilleries only: an "Undisclosed (…)" placeholder. */
  undisclosed?: boolean;
};

/**
 * A mashbill carries its recipe, and on a blend, whose recipe it is — "78%
 * Corn" means nothing across three distilleries without that. `distilleryId`
 * is the raw link (only ever set when the label has more than one
 * distillery), for the edit form to preselect; `attribution` is it resolved
 * to a name for display, including the automatic case where the label has
 * exactly one distillery.
 */
export type LinkedMashbill = LinkedEntity & {
  inferred: boolean;
  recipe: string;
  grains?: Array<{ grain: string; percent: string }>;
  isSecret?: boolean;
  isGeneric?: boolean;
  isPartial?: boolean;
  assigned?: Assignment;
  distilleryId?: number | null;
  attribution?: string;
  attributionSlug?: string | null;
};

export async function expressionLinks(expressionId: number): Promise<{
  distilleries: LinkedEntity[];
  mashbills: LinkedMashbill[];
  finishes: LinkedFinish[];
  /** The part of the blend that was not finished, one line per mashbill. */
  unfinished: PairLine[];
  ingredients: Array<{ id: number; name: string; kind: string; family: string | null; isManual: boolean; share: number | null; slug: null; amount: string | null }>;
}> {
  const [d, m, f, materials, pairs] = await Promise.all([
    db
      .select({
        id: distilleries.id,
        name: distilleries.name,
        nomNumber: distilleries.nomNumber,
        country: distilleries.country,
        city: distilleries.city,
        state: distilleries.state,
        slug: distilleries.slug,
        amount: expressionDistilleries.sharePct,
        inferred: expressionDistilleries.isInferred,
        disclosure: distilleries.disclosure,
      })
      .from(expressionDistilleries)
      .innerJoin(distilleries, eq(expressionDistilleries.distilleryId, distilleries.id))
      .where(eq(expressionDistilleries.expressionId, expressionId))
      .orderBy(asc(expressionDistilleries.position)),
    db
      .select({
        id: mashbills.id,
        name: mashbills.name,
        isSecret: mashbills.isSecret,
        isGeneric: mashbills.isGeneric,
        isPartial: mashbills.isPartial,
        styleFamily: mashbills.styleFamily,
        styleLevel: mashbills.styleLevel,
        amount: expressionMashbills.sharePct,
        inferred: expressionMashbills.isInferred,
        // Which distillery's recipe this is, as picked on this label — a
        // mashbill has no distillery of its own (issue #13). Surfaced on a
        // blend, where "78% corn" means nothing without knowing whose it is
        // (SPEC M7).
        distilleryId: expressionMashbills.distilleryId,
        distillery: distilleries.name,
        distillerySlug: distilleries.slug,
        recipe: sql<string | null>`(
          select string_agg(g.grain || ':' || g.percent, '|' order by g.position)
            from ${mashbillGrains} g where g.mashbill_id = ${mashbills.id}
        )`,
      })
      .from(expressionMashbills)
      .innerJoin(mashbills, eq(expressionMashbills.mashbillId, mashbills.id))
      .leftJoin(distilleries, eq(expressionMashbills.distilleryId, distilleries.id))
      .where(eq(expressionMashbills.expressionId, expressionId))
      .orderBy(asc(expressionMashbills.position), asc(expressionMashbills.mashbillId)),
    db
      .select({
        id: finishes.id,
        name: finishes.name,
        finishType: finishes.finishType,
        slug: finishes.slug,
        amount: sql<string | null>`${expressionFinishes.months}::text`,
        share: expressionFinishes.sharePct,
      })
      .from(expressionFinishes)
      .innerJoin(finishes, eq(expressionFinishes.finishId, finishes.id))
      .where(eq(expressionFinishes.expressionId, expressionId))
      .orderBy(asc(expressionFinishes.position)),
    db.select({ id: ingredients.id, name: ingredients.name, kind: ingredients.kind, family: ingredients.family, isManual: expressionIngredients.isManual, share: expressionIngredients.sharePct })
      .from(expressionIngredients)
      .innerJoin(ingredients, eq(expressionIngredients.ingredientId, ingredients.id))
      .where(eq(expressionIngredients.expressionId, expressionId))
      .orderBy(asc(expressionIngredients.position)),
    db.select({ mashbillId: expressionFinishMashbills.mashbillId, finishId: expressionFinishMashbills.finishId, share: expressionFinishMashbills.sharePct })
      .from(expressionFinishMashbills)
      .where(eq(expressionFinishMashbills.expressionId, expressionId))
      .orderBy(asc(expressionFinishMashbills.position)),
  ]);
  const lines = (finishId: number | null): PairLine[] => pairs.filter((pair) => pair.finishId === finishId).map(({ mashbillId, share }) => ({ mashbillId, share }));

  // On a blend, whose recipe it is matters and has to be picked; on a
  // single-distillery label there is only one possible answer, so it is
  // automatic (issue #13) rather than something to record per mashbill.
  const solo = d.length === 1 ? d[0]! : null;
  const blended = d.length > 1;

  return {
    distilleries: d.map(({ disclosure, nomNumber, country, ...row }) => ({
      ...row,
      country,
      name: nomNumber && ["mx", "mexico", "méxico"].includes((country ?? "").trim().toLocaleLowerCase())
        ? `NOM-${nomNumber.replace(/^NOM-?/i, "")}: ${row.name}` : row.name,
      undisclosed: disclosure === "undisclosed",
    })),
    mashbills: m.map((row) => ({
      id: row.id,
      name: mashbillTitle(row, describeRecipe(row.recipe)),
      slug: null,
      amount: row.amount,
      inferred: row.inferred,
      recipe: describeRecipe(row.recipe),
      grains: (row.recipe ?? "").split("|").filter(Boolean).map((entry) => { const [grain = "", percent = "0"] = entry.split(":"); return { grain, percent }; }),
      isSecret: row.isSecret,
      isGeneric: row.isGeneric,
      isPartial: row.isPartial,
      assigned: readAssignment(row.styleFamily, row.styleLevel),
      distilleryId: solo ? solo.id : blended ? row.distilleryId : null,
      ...(solo
        ? { attribution: solo.name, attributionSlug: solo.slug }
        : blended && row.distillery
          ? { attribution: row.distillery, attributionSlug: row.distillerySlug }
          : {}),
    })),
    finishes: f.map((row) => ({ ...row, mashbills: lines(row.id) })),
    unfinished: lines(null),
    ingredients: materials.map((item) => ({ ...item, share: item.share === null ? null : Number(item.share), slug: null, amount: item.share === null ? null : String(Number(item.share)) })),
  };
}

/** Unpacks the "Corn:70|Wheat:16" aggregate the queries above build. */
export function describeRecipe(packed: string | null): string {
  const grains = (packed ?? "")
    .split("|")
    .filter(Boolean)
    .map((part) => {
      const [grain = "", percent = "0"] = part.split(":");
      return { grain, percent };
    });
  return describeMashbill(grains) || "No recipe recorded";
}

/** Null unless the label belongs to `ownerId`. */
export async function getExpression(id: number, ownerId: number) {
  const [row] = await db
    .select({
      expression: expressions,
      brand: { id: brands.id, name: brands.name, slug: brands.slug },
      category: { id: categories.id, name: categories.name, slug: categories.slug, fieldGroup: categories.fieldGroup },
      cooperage: cooperages.name,
    })
    .from(expressions)
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .innerJoin(categories, eq(expressions.categoryId, categories.id))
    .leftJoin(cooperages, eq(expressions.cooperageId, cooperages.id))
    .where(and(eq(expressions.id, id), eq(expressions.ownerId, ownerId)))
    .limit(1);
  return row ?? null;
}

export { LABEL_SORTS, parseLabelSort, type LabelSort } from "@/lib/expressions/filters";

/**
 * The WHERE clauses shared by the labels list and the Bulk editor: this owner's labels, matched word by word by the same
 * search as add-bottle ("Pursuit Double Oak" finds what it finds there), narrowed by brand and category.
 */
export async function labelClauses(filters: Pick<LabelFilters, "q" | "brandIds" | "categoryIds" | "styles">, ownerId: number) {
  const clauses = [eq(expressions.ownerId, ownerId)];
  if (filters.q) {
    const ids = matchingLabelIds(await loadLabelDocs(ownerId), filters.q);
    clauses.push(ids.length > 0 ? inArray(expressions.id, ids) : sql`false`);
  }
  if (filters.brandIds.length > 0) clauses.push(inArray(expressions.brandId, filters.brandIds));
  if (filters.categoryIds.length > 0) clauses.push(inArray(expressions.categoryId, filters.categoryIds));
  const style = styleClause(expressions.id, filters.styles ?? []);
  if (style) clauses.push(style);
  return clauses;
}

/**
 * The labels list: filtered, sorted and paged in Postgres like the bottle
 * grid is (src/lib/bottles/grid.ts). With hundreds of labels, an unpaged
 * table shipping every row every load stops scaling long before the row
 * count actually gets large.
 *
 * Batch and the single-barrel flags moved to the bottle in M7, so a label no
 * longer knows whether it is a pick — its bottles do. "Picks" counts them,
 * which is the question worth answering here anyway: how many of these did I
 * buy as store picks.
 */
export async function queryExpressions(filters: LabelFilters, ownerId: number): Promise<{
  rows: ExpressionRow[];
  total: number;
  pageCount: number;
  page: number;
}> {
  const bottleCount = sql<number>`(select count(*)::int from ${bottles} where ${bottles.expressionId} = ${expressions.id})`;
  const pickCount = sql<number>`CASE WHEN ${categories.fieldGroup} IN ('vodka', 'amaro', 'liqueur') THEN 0 ELSE (select count(*)::int from ${bottles} where ${bottles.expressionId} = ${expressions.id} and (${bottles.isSingleBarrel} or ${bottles.isSingleBarrelPick})) END`;
  const ageForSort = sql<number | null>`CASE WHEN ${categories.fieldGroup} = 'vodka' OR (${categories.fieldGroup} IN ('amaro', 'liqueur', 'rum') AND NOT ${expressions.isAged}) THEN NULL ELSE coalesce(
    CASE WHEN ${expressions.ageYears} IS NOT NULL OR ${expressions.ageMonths} IS NOT NULL OR ${expressions.ageDays} IS NOT NULL
      THEN coalesce(${expressions.ageYears}, 0)::numeric + coalesce(${expressions.ageMonths}, 0)::numeric / 12 + coalesce(${expressions.ageDays}, 0)::numeric / 365 END,
    nullif(substring(${expressions.ageStatement} from '([0-9]{1,3}(\\.[0-9])?)[[:space:]]*(to|[-–—])[[:space:]]*[0-9]{1,3}(\\.[0-9])?[[:space:]]*(years?|yrs?)'), '')::numeric,
    nullif(substring(${expressions.ageStatement} from '([0-9]{1,3}(\\.[0-9])?)[[:space:]]*(years?|yrs?)'), '')::numeric,
    CASE WHEN nullif(trim(${expressions.ageStatement}), '') IS NULL OR upper(trim(${expressions.ageStatement})) = 'NAS' THEN CASE
      WHEN (${categories.slug} = 'american-whiskey' OR (SELECT slug FROM categories WHERE id = ${categories.parentId}) = 'american-whiskey') AND ${expressions.isBottledInBond} THEN 4
      WHEN (${categories.slug} = 'american-whiskey' OR (SELECT slug FROM categories WHERE id = ${categories.parentId}) = 'american-whiskey') AND ${expressions.isStraight} AND ${expressions.isNas} THEN 4
      WHEN (${categories.slug} = 'american-whiskey' OR (SELECT slug FROM categories WHERE id = ${categories.parentId}) = 'american-whiskey') AND ${expressions.isStraight} THEN 2
      WHEN ${categories.slug} IN ('canadian-whisky', 'irish-whiskey', 'scotch') OR (SELECT slug FROM categories WHERE id = ${categories.parentId}) IN ('irish-whiskey', 'scotch') THEN 3
      ELSE NULL END ELSE NULL END
  ) END`;

  const columns = {
    brand: sql`${brands.name}`,
    name: sql`${expressions.name}`,
    category: sql`${categories.name}`,
    proof: sql`${expressions.proof}`,
    age: ageForSort,
    msrp: sql`${expressions.msrp}`,
    bottles: bottleCount,
  } as const;

  const direction = filters.desc ? sqlDesc(columns[filters.sort]) : sqlAsc(columns[filters.sort]);

  const where = and(...(await labelClauses(filters, ownerId)));

  const [{ total } = { total: 0 }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(expressions)
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .innerJoin(categories, eq(expressions.categoryId, categories.id))
    .where(where);

  const pageCount = Math.max(1, Math.ceil(total / filters.pageSize));
  const page = Math.min(filters.page, pageCount);

  const rows = await db
    .select({
      id: expressions.id,
      name: expressions.name,
      slug: expressions.slug,
      description: expressions.description,
      brand: brands.name,
      brandId: expressions.brandId,
      category: categories.name,
      categorySlug: categories.slug,
      categoryId: expressions.categoryId,
      fieldGroup: categories.fieldGroup,
      proof: expressions.proof,
      abv: expressions.abv,
      ageStatement: expressions.ageStatement,
      tequilaClass: expressions.tequilaClass,
      brandyGrade: expressions.brandyGrade,
      ginStyle: expressions.ginStyle,
      isAgedGin: expressions.isAgedGin,
      cooperageId: expressions.cooperageId,
      ageYearsSource: expressions.ageYearsSource,
      isAged: expressions.isAged,
      amaroStyle: expressions.amaroStyle,
      peatStatus: expressions.peatStatus,
      originCountry: expressions.originCountry,
      originRegion: expressions.originRegion,
      originCountryManual: expressions.originCountryManual,
      originRegionManual: expressions.originRegionManual,
      regions: expressions.regions,
      dairyStatus: expressions.dairyStatus,
      isNonChillFiltered: expressions.isNonChillFiltered,
      ageYears: expressions.ageYears,
      ageMonths: expressions.ageMonths,
      ageDays: expressions.ageDays,
      isCaskStrength: expressions.isCaskStrength,
      alwaysSingleBarrel: expressions.alwaysSingleBarrel,
      isStillProof: expressions.isStillProof,
      barrelFilledOn: expressions.barrelFilledOn,
      bottledOn: expressions.bottledOn,
      isStraight: expressions.isStraight,
      isNas: expressions.isNas,
      isBottledInBond: expressions.isBottledInBond,
      entryProof: expressions.entryProof,
      isChillFiltered: expressions.isChillFiltered,
      colorAdded: expressions.colorAdded,
      charLevel: expressions.charLevel,
      stillType: expressions.stillType,
      estate: expressions.estate,
      marque: expressions.marque,
      molassesOrCane: expressions.molassesOrCane,
      esterGl: expressions.esterGl,
      sugarGPerL: expressions.sugarGPerL,
      tropicalYears: expressions.tropicalYears,
      continentalYears: expressions.continentalYears,
      isSolera: expressions.isSolera,
      soleraRange: expressions.soleraRange,
      soleraLowYears: expressions.soleraLowYears,
      soleraHighYears: expressions.soleraHighYears,
      calvadosAppellation: expressions.calvadosAppellation,
      mezcalProduction: expressions.mezcalProduction,
      mezcalFlavorMethod: expressions.mezcalFlavorMethod,
      brandyVintageYear: expressions.brandyVintageYear,
      isMostoVerde: expressions.isMostoVerde,
      agaveType: expressions.agaveType,
      agaveRegion: expressions.agaveRegion,
      cookingMethod: expressions.cookingMethod,
      extraction: expressions.extraction,
      isAdditiveFree: expressions.isAdditiveFree,
      msrp: expressions.msrp,
      sizeMl: expressions.sizeMl,
      upc: expressions.upc,
      bottleCount,
      pickCount,
    })
    .from(expressions)
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .innerJoin(categories, eq(expressions.categoryId, categories.id))
    .where(where)
    // NULLS LAST both ways, and a stable tiebreak so paging never reshuffles.
    .orderBy(sql`${direction} NULLS LAST`, asc(brands.name), asc(expressions.name))
    .limit(filters.pageSize)
    .offset((page - 1) * filters.pageSize);

  const links = await linksFor(rows.map((row) => row.id));
  return { rows: rows.map((row) => ({ ...row, links: links.get(row.id)! })), total, pageCount, page };
}

export type LabelLinks = { distilleries: LinkedRow[]; mashbills: LinkedRow[]; finishes: LinkedRow[]; ingredients?: Array<{ name: string; family: string | null; kind: string; isManual: boolean; share?: number | null }> };

/**
 * The ordered links for a page of labels, in three queries rather than three
 * per row — shaped exactly as the form's pickers take them, so the unlocked
 * grid can edit them in place.
 */
async function linksFor(ids: number[]): Promise<Map<number, LabelLinks>> {
  const byId = new Map<number, LabelLinks>(ids.map((id) => [id, { distilleries: [], mashbills: [], finishes: [], ingredients: [] }]));
  if (ids.length === 0) return byId;

  const amount = shareText;
  const [d, m, f, material] = await Promise.all([
    db
      .select({
        expressionId: expressionDistilleries.expressionId,
        id: distilleries.id,
        name: distilleries.name,
        amount: expressionDistilleries.sharePct,
        inferred: expressionDistilleries.isInferred,
        disclosure: distilleries.disclosure,
      })
      .from(expressionDistilleries)
      .innerJoin(distilleries, eq(expressionDistilleries.distilleryId, distilleries.id))
      .where(inArray(expressionDistilleries.expressionId, ids))
      .orderBy(asc(expressionDistilleries.position)),
    db
      .select({
        expressionId: expressionMashbills.expressionId,
        id: mashbills.id,
        name: mashbills.name,
        isSecret: mashbills.isSecret,
        isGeneric: mashbills.isGeneric,
        amount: expressionMashbills.sharePct,
        inferred: expressionMashbills.isInferred,
        distilleryId: expressionMashbills.distilleryId,
        recipe: sql<string | null>`(
          select string_agg(g.grain || ':' || g.percent, '|' order by g.position)
            from ${mashbillGrains} g where g.mashbill_id = ${mashbills.id}
        )`,
      })
      .from(expressionMashbills)
      .innerJoin(mashbills, eq(expressionMashbills.mashbillId, mashbills.id))
      .where(inArray(expressionMashbills.expressionId, ids))
      .orderBy(asc(expressionMashbills.position), asc(expressionMashbills.mashbillId)),
    db
      .select({
        expressionId: expressionFinishes.expressionId,
        id: finishes.id,
        name: finishes.name,
        months: expressionFinishes.months,
      })
      .from(expressionFinishes)
      .innerJoin(finishes, eq(expressionFinishes.finishId, finishes.id))
      .where(inArray(expressionFinishes.expressionId, ids))
      .orderBy(asc(expressionFinishes.position)),
    db.select({ expressionId: expressionIngredients.expressionId, name: ingredients.name, family: ingredients.family, kind: ingredients.kind, isManual: expressionIngredients.isManual, share: expressionIngredients.sharePct })
      .from(expressionIngredients)
      .innerJoin(ingredients, eq(expressionIngredients.ingredientId, ingredients.id))
      .where(inArray(expressionIngredients.expressionId, ids))
      .orderBy(asc(expressionIngredients.position)),
  ]);

  for (const row of d) {
    byId
      .get(row.expressionId)
      ?.distilleries.push({
        id: row.id,
        label: row.name,
        amount: amount(row.amount),
        inferred: row.inferred,
        undisclosed: row.disclosure === "undisclosed",
      });
  }
  for (const row of m) {
    byId.get(row.expressionId)?.mashbills.push({
      id: row.id,
      label: mashbillTitle(row, describeRecipe(row.recipe)),
      amount: amount(row.amount),
      inferred: row.inferred,
      distilleryId: row.distilleryId,
    });
  }
  for (const row of f) {
    byId.get(row.expressionId)?.finishes.push({
      id: row.id,
      label: row.name,
      amount: row.months === null ? "" : String(row.months),
    });
  }
  for (const row of material) byId.get(row.expressionId)?.ingredients?.push({ name: row.name, family: row.family, kind: row.kind, isManual: row.isManual, share: row.share === null ? null : Number(row.share) });
  return byId;
}

export type ExpressionRow = {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  brand: string;
  brandId: number;
  category: string;
  /** The stable identifier behind the category's name (a single malt has no mashbill to pick). */
  categorySlug?: string;
  categoryId: number;
  fieldGroup: FieldGroup;
  proof: string | null;
  abv: string | null;
  ageStatement: string | null;
  /** Who made the casks, when known. */
  cooperageId?: number | null;
  /** Whether the age in years was typed or worked out from the age statement (whiskey). */
  ageYearsSource?: "entered" | "derived";
  isAgedGin?: boolean;
  isAged?: boolean;
  amaroStyle?: string | null;
  peatStatus?: string;
  originCountry?: string | null;
  originRegion?: string | null;
  /** Typed by the owner, so a linked distillery's place does not overwrite it. */
  originCountryManual?: boolean;
  originRegionManual?: boolean;
  /** Scotch regions. */
  regions?: string[] | null;
  dairyStatus?: string;
  isNonChillFiltered?: boolean;
  tequilaClass?: string | null;
  brandyGrade?: string | null;
  ageYears: string | null;
  ageMonths: number | null;
  ageDays: number | null;
  isCaskStrength: boolean;
  alwaysSingleBarrel: boolean;
  isStillProof: boolean;
  barrelFilledOn: string | null;
  bottledOn: string | null;
  isStraight: boolean;
  isNas: boolean;
  isBottledInBond: boolean;
  entryProof: string | null;
  isChillFiltered: boolean | null;
  colorAdded: boolean | null;
  charLevel: string | null;
  stillType: string | null;
  estate: string | null;
  marque: string | null;
  molassesOrCane: string | null;
  esterGl: string | null;
  sugarGPerL: string | null;
  tropicalYears: string | null;
  continentalYears: string | null;
  isSolera: boolean | null;
  soleraRange: string | null;
  soleraLowYears: string | null;
  soleraHighYears: string | null;
  calvadosAppellation: string | null;
  mezcalProduction: string | null;
  mezcalFlavorMethod: string | null;
  brandyVintageYear: number | null;
  isMostoVerde: boolean;
  agaveType: string | null;
  agaveRegion: string | null;
  cookingMethod: string | null;
  extraction: string | null;
  isAdditiveFree: boolean | null;
  msrp: string | null;
  sizeMl: number;
  upc: string | null;
  bottleCount: number;
  pickCount: number;
  links: LabelLinks;
};

/** Options for the bottle form's expression picker. */
export async function expressionOptions(ownerId: number) {
  const rows = await db
    .select({
      value: expressions.id,
      name: expressions.name,
      brand: brands.name,
      proof: expressions.proof,
      categoryId: expressions.categoryId,
      tequilaClass: expressions.tequilaClass,
      brandyGrade: expressions.brandyGrade,
      isAgedGin: expressions.isAgedGin,
      alwaysSingleBarrel: expressions.alwaysSingleBarrel,
      isAged: expressions.isAged,
      isNas: expressions.isNas,
    })
    .from(expressions)
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .where(eq(expressions.ownerId, ownerId))
    .orderBy(asc(brands.name), asc(expressions.name));
  return rows.map((r) => ({
    value: r.value,
    label: `${r.brand} ${r.name}`,
    ...(r.proof ? { hint: `${Number(r.proof)} proof` } : {}),
    categoryId: r.categoryId,
    tequilaClass: r.tequilaClass,
    brandyGrade: r.brandyGrade,
    isAgedGin: r.isAgedGin,
    alwaysSingleBarrel: r.alwaysSingleBarrel,
    isAged: r.isAged,
    isNas: r.isNas,
  }));
}

/** categoryId -> field group, so a grid can tell which sections apply to a row without a round trip. */
export async function categoryFieldGroups(query: Pick<typeof db, "select"> = db): Promise<Record<number, FieldGroup>> {
  const rows = await query.select({ id: categories.id, fieldGroup: categories.fieldGroup }).from(categories);
  return Object.fromEntries(rows.map((row) => [row.id, row.fieldGroup]));
}

/** Which whiskey each category is (American, Scotch, other), by category id. */
export async function categoryKindsById(query: Pick<typeof db, "select"> = db): Promise<Record<number, CategoryKind>> {
  const rows = await query.select({ id: categories.id, slug: categories.slug, parentId: categories.parentId }).from(categories);
  return categoryKinds(rows);
}

/** Each category's own slug, by category id (peat for American Single Malt is keyed by it). */
export async function categorySlugById(query: Pick<typeof db, "select"> = db): Promise<Record<number, string>> {
  const rows = await query.select({ id: categories.id, slug: categories.slug }).from(categories);
  return Object.fromEntries(rows.map((row) => [row.id, row.slug]));
}

export async function categoryKindForExpression(expressionId: number): Promise<CategoryKind> {
  const [row] = await db.select({ categoryId: expressions.categoryId }).from(expressions)
    .where(eq(expressions.id, expressionId)).limit(1);
  return row ? (await categoryKindsById())[row.categoryId] ?? "other" : "other";
}

export async function bottleSpiritForExpression(expressionId: number): Promise<{ kind: CategoryKind; ginAged: boolean; group: FieldGroup }> {
  const [row] = await db.select({ categoryId: expressions.categoryId, isAgedGin: expressions.isAgedGin }).from(expressions)
    .where(eq(expressions.id, expressionId)).limit(1);
  return row
    ? { kind: (await categoryKindsById())[row.categoryId] ?? "other", ginAged: row.isAgedGin, group: (await categoryFieldGroups())[row.categoryId] ?? "other" }
    : { kind: "other", ginAged: false, group: "other" };
}

export async function fieldGroupForCategory(categoryId: number, query: Pick<typeof db, "select"> = db): Promise<FieldGroup> {
  const [row] = await query
    .select({ fieldGroup: categories.fieldGroup })
    .from(categories)
    .where(eq(categories.id, categoryId))
    .limit(1);
  return row?.fieldGroup ?? "other";
}

/**
 * Null unless the bottle belongs to `ownerId`. Callers use this as the
 * ownership check before loading its photos, notes or label links.
 */
export async function getBottle(id: number, ownerId: number) {
  const [row] = await db
    .select({
      bottle: bottles,
      expression: expressions,
      brand: { id: brands.id, name: brands.name, slug: brands.slug },
      category: { id: categories.id, name: categories.name, slug: categories.slug, fieldGroup: categories.fieldGroup },
      cooperage: cooperages.name,
      store: { id: stores.id, name: stores.name, slug: stores.slug },
    })
    .from(bottles)
    .innerJoin(expressions, eq(bottles.expressionId, expressions.id))
    .innerJoin(brands, eq(expressions.brandId, brands.id))
    .innerJoin(categories, eq(expressions.categoryId, categories.id))
    .leftJoin(cooperages, eq(expressions.cooperageId, cooperages.id))
    .leftJoin(stores, eq(bottles.storeId, stores.id))
    .where(and(eq(bottles.id, id), eq(bottles.ownerId, ownerId)))
    .limit(1);
  return row ?? null;
}

export async function bottleImagesFor(bottleId: number) {
  return db
    .select()
    .from(bottleImages)
    .where(eq(bottleImages.bottleId, bottleId))
    .orderBy(desc(bottleImages.isPrimary), asc(bottleImages.sortOrder), asc(bottleImages.id));
}

export async function tastingNotesFor(bottleId: number) {
  return db
    .select()
    .from(tastingNotes)
    .where(eq(tastingNotes.bottleId, bottleId))
    .orderBy(desc(tastingNotes.tastedOn), desc(tastingNotes.id));
}

/**
 * Every bottle of a label, for the label's page: what tells one bottle of
 * the same product from another (batch, barrel, pick), and where each is in
 * its life. Proof is the bottle's own override only; blank means it reads
 * as the label's.
 */
/** A label's bottles; with `releaseId`, only that release's. */
export async function bottlesOfLabel(expressionId: number, ownerId: number, releaseId?: number) {
  return db
    .select({
      id: bottles.id,
      // A chosen release clears the bottle's own batch and year (see
      // settleLabelChoices), so both come from the release when there is one.
      batch: bottles.batch,
      releaseName: expressionReleases.name,
      releaseYear: sql<number | null>`coalesce(${expressionReleases.releaseYear}, ${bottles.releaseYear})`,
      barrelNumber: bottles.barrelNumber,
      pickName: bottles.pickName,
      pickedBy: bottles.pickedBy,
      isSingleBarrel: bottles.isSingleBarrel,
      isSingleBarrelPick: bottles.isSingleBarrelPick,
      proof: sql<string | null>`coalesce(${bottles.proof}, ${expressionReleases.proof})`,
      ageStatement: bottles.ageStatement,
      pricePaid: bottles.pricePaid,
      dateAcquired: bottles.dateAcquired,
      dateOpened: bottles.dateOpened,
      fillPct: bottles.fillPct,
      status: bottles.status,
      isOpen: bottles.isOpen,
      store: { name: stores.name, slug: stores.slug },
      // A bottle with no photo of its own shows its release's, then its label's.
      thumbPath: sql<string | null>`coalesce((
        select coalesce(${bottleImages.thumbPath}, ${bottleImages.filePath}) from ${bottleImages}
        where ${bottleImages.bottleId} = ${bottles.id}
        order by ${bottleImages.isPrimary} desc, ${bottleImages.sortOrder}, ${bottleImages.id}
        limit 1
      ), ${expressionReleases.photoThumbPath}, ${expressionReleases.photoPath}, ${expressions.photoThumbPath}, ${expressions.photoPath})`,
      filePath: sql<string | null>`coalesce((
        select ${bottleImages.filePath} from ${bottleImages}
        where ${bottleImages.bottleId} = ${bottles.id}
        order by ${bottleImages.isPrimary} desc, ${bottleImages.sortOrder}, ${bottleImages.id}
        limit 1
      ), ${expressionReleases.photoPath}, ${expressions.photoPath})`,
    })
    .from(bottles)
    .innerJoin(expressions, eq(expressions.id, bottles.expressionId))
    .leftJoin(stores, eq(bottles.storeId, stores.id))
    .leftJoin(expressionReleases, eq(expressionReleases.id, bottles.releaseId))
    .where(
      and(
        eq(bottles.expressionId, expressionId),
        eq(bottles.ownerId, ownerId),
        releaseId === undefined ? undefined : eq(bottles.releaseId, releaseId),
      ),
    )
    .orderBy(sql`${bottles.dateAcquired} desc nulls last`, desc(bottles.id));
}

/**
 * Every label of the owner, A to Z by brand then name, with what the phone's label index shows: how many bottles
 * of it they have, how many tastings, the average of the scored ones (unscored tastings count, but don't drag the
 * average), and the newest tasting date.
 */
export async function labelIndex(ownerId: number) {
  // ponytail: the whole catalog in one answer; page it if a collection reaches thousands of labels.
  return db
    .select({
      id: expressions.id,
      brand: brands.name,
      name: expressions.name,
      category: categories.name,
      proof: expressions.proof,
      bottleCount: sql<number>`(select count(*) from ${bottles} where ${bottles.expressionId} = ${expressions.id} and ${bottles.ownerId} = ${ownerId})`.mapWith(Number),
      tastingCount: sql<number>`(select count(*) from ${tastingNotes} where ${tastingNotes.expressionId} = ${expressions.id} and ${tastingNotes.ownerId} = ${ownerId})`.mapWith(Number),
      averageRating: sql<string | null>`(select round(avg(${tastingNotes.rating}), 1)::text from ${tastingNotes} where ${tastingNotes.expressionId} = ${expressions.id} and ${tastingNotes.ownerId} = ${ownerId})`,
      lastTastedOn: sql<string | null>`(select max(${tastingNotes.tastedOn})::text from ${tastingNotes} where ${tastingNotes.expressionId} = ${expressions.id} and ${tastingNotes.ownerId} = ${ownerId})`,
    })
    .from(expressions)
    .innerJoin(brands, eq(brands.id, expressions.brandId))
    .innerJoin(categories, eq(categories.id, expressions.categoryId))
    .where(eq(expressions.ownerId, ownerId))
    .orderBy(sql`lower(${brands.name})`, sql`lower(${expressions.name})`, asc(expressions.id));
}

/**
 * Every tasting of a label, newest first: those on its bottles and (unless a release is asked for) pours of bottles
 * the owner does not have. Each knows its bottle, when it has one.
 */
export async function tastingNotesForLabel(expressionId: number, ownerId: number, releaseId?: number) {
  return db
    .select({
      id: tastingNotes.id,
      bottleId: tastingNotes.bottleId,
      source: tastingNotes.source,
      tastedAt: tastingNotes.tastedAt,
      tastedOn: tastingNotes.tastedOn,
      rating: tastingNotes.rating,
      tags: tastingNotes.tags,
      nose: tastingNotes.nose,
      palate: tastingNotes.palate,
      finish: tastingNotes.finish,
      overall: tastingNotes.overall,
      barrelNumber: bottles.barrelNumber,
      pickName: bottles.pickName,
      pickedBy: bottles.pickedBy,
      isSingleBarrel: bottles.isSingleBarrel,
      isSingleBarrelPick: bottles.isSingleBarrelPick,
      releaseName: sql<string | null>`${expressionReleases.name}::text`,
      bottleBatch: bottles.batch,
      releaseYear: bottles.releaseYear,
    })
    .from(tastingNotes)
    .leftJoin(bottles, eq(tastingNotes.bottleId, bottles.id))
    .leftJoin(expressionReleases, eq(expressionReleases.id, bottles.releaseId))
    .where(
      and(
        eq(tastingNotes.expressionId, expressionId),
        eq(tastingNotes.ownerId, ownerId),
        releaseId === undefined ? undefined : eq(bottles.releaseId, releaseId),
      ),
    )
    .orderBy(desc(tastingNotes.tastedOn), desc(tastingNotes.id));
}

/**
 * The proofs a label's bottles carry, their own or their release's: what a cask-strength label varies across,
 * since its own proof is not one number.
 */
export async function labelBottleProofs(expressionId: number, ownerId: number): Promise<string[]> {
  const rows = await db
    .select({ proof: sql<string | null>`coalesce(${bottles.proof}, ${expressionReleases.proof})` })
    .from(bottles)
    .leftJoin(expressionReleases, eq(expressionReleases.id, bottles.releaseId))
    .where(and(eq(bottles.expressionId, expressionId), eq(bottles.ownerId, ownerId)));
  return rows.map((row) => row.proof).filter((proof): proof is string => proof !== null);
}

export async function labelBottles(expressionId: number, ownerId: number): Promise<TabBottle[]> {
  return db
    .select({
      id: bottles.id,
      pickName: bottles.pickName,
      barrelNumber: bottles.barrelNumber,
      batch: bottles.batch,
      storeName: stores.name,
      pricePaid: bottles.pricePaid,
    })
    .from(bottles)
    .leftJoin(stores, eq(bottles.storeId, stores.id))
    .where(and(eq(bottles.expressionId, expressionId), eq(bottles.ownerId, ownerId)))
    .orderBy(desc(bottles.id));
}

/** The dates a bottle inherits from its label, by label id: only labels with a date appear. */
export async function labelDateChoices(ownerId: number): Promise<Record<number, LabelDates>> {
  const rows = await db
    .select({ id: expressions.id, barrelFilledOn: expressions.barrelFilledOn, bottledOn: expressions.bottledOn })
    .from(expressions)
    .where(and(eq(expressions.ownerId, ownerId), or(isNotNull(expressions.barrelFilledOn), isNotNull(expressions.bottledOn))));
  return Object.fromEntries(rows.map((row) => [row.id, { barrelFilledOn: row.barrelFilledOn, bottledOn: row.bottledOn }]));
}
