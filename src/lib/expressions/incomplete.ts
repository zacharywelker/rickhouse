import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, expressionIngredients, expressions, ingredients, type IngredientKind } from "@/db/schema";
import { labelLacksKeyFact } from "@/lib/housekeeping/missing-label-rules";
import { labelGapIds, type LabelField } from "@/lib/housekeeping/missing-record-queries";

/** What can be missing from a label, for the Incomplete filter and the "Missing N" pill (spec 5.10). */
export type GapKind = "photo" | "msrp" | "proof" | "age" | "mashbill" | "distillery" | "fact";
export const GAP_KINDS: readonly GapKind[] = ["photo", "msrp", "proof", "age", "mashbill", "distillery", "fact"];

const HOUSEKEEPING_KINDS: readonly LabelField[] = ["msrp", "proof", "age", "mashbill", "distillery"];

/**
 * Every label of the owner with at least one gap, and which. The five Housekeeping kinds reuse its own queries, so a label
 * left blank there stays out here; photo and the key fact have no "Leave blank" yet (the key fact joins Housekeeping in #485).
 */
export async function labelGaps(ownerId: number): Promise<Map<number, GapKind[]>> {
  const gaps = new Map<number, GapKind[]>();
  const add = (id: number, kind: GapKind) => gaps.set(id, [...(gaps.get(id) ?? []), kind]);

  const [photoless, ...housekeeping] = await Promise.all([
    db.select({ id: expressions.id }).from(expressions).where(and(eq(expressions.ownerId, ownerId), sql`coalesce(btrim(${expressions.photoPath}), '') = ''`)),
    ...HOUSEKEEPING_KINDS.map((field) => labelGapIds(ownerId, field)),
  ]);
  photoless.forEach((row) => add(row.id, "photo"));
  HOUSEKEEPING_KINDS.forEach((field, index) => housekeeping[index]!.forEach((id) => add(id, field)));

  const [rows, cats, links] = await Promise.all([
    db
      .select({
        id: expressions.id, categoryId: expressions.categoryId, tequilaClass: expressions.tequilaClass, mezcalProduction: expressions.mezcalProduction,
        brandyGrade: expressions.brandyGrade, calvadosAppellation: expressions.calvadosAppellation, ginStyle: expressions.ginStyle,
        amaroStyle: expressions.amaroStyle, isAged: expressions.isAged,
      })
      .from(expressions)
      .where(eq(expressions.ownerId, ownerId)),
    db.select({ id: categories.id, slug: categories.slug, parentId: categories.parentId, fieldGroup: categories.fieldGroup }).from(categories),
    db
      .select({ expressionId: expressionIngredients.expressionId, kind: ingredients.kind })
      .from(expressionIngredients)
      .innerJoin(ingredients, eq(expressionIngredients.ingredientId, ingredients.id))
      .innerJoin(expressions, eq(expressionIngredients.expressionId, expressions.id))
      .where(eq(expressions.ownerId, ownerId)),
  ]);
  const category = new Map(cats.map((c) => [c.id, c]));
  const kinds = new Map<number, Set<IngredientKind>>();
  for (const link of links) kinds.set(link.expressionId, (kinds.get(link.expressionId) ?? new Set()).add(link.kind as IngredientKind));
  for (const row of rows) {
    const cat = category.get(row.categoryId);
    if (!cat) continue;
    const lacks = labelLacksKeyFact({
      slug: cat.slug, parentSlug: cat.parentId === null ? null : (category.get(cat.parentId)?.slug ?? null), fieldGroup: cat.fieldGroup,
      tequilaClass: row.tequilaClass, mezcalProduction: row.mezcalProduction, brandyGrade: row.brandyGrade, calvadosAppellation: row.calvadosAppellation,
      ginStyle: row.ginStyle, amaroStyle: row.amaroStyle, isAged: row.isAged, ingredientKinds: kinds.get(row.id) ?? new Set(),
    });
    if (lacks) add(row.id, "fact");
  }
  return gaps;
}
