import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { expressionIngredients, ingredients } from "@/db/schema";
import { REFERENCE_OPTION_LOADERS } from "@/lib/admin/registry";
import type { Option } from "@/lib/admin/types";
import { categoryFieldGroups, categoryKindsById, expressionLinks } from "./queries";
import { shareText } from "./links";
import type { LinkedRow } from "@/components/expressions/ordered-picker";

/** Everything the expression form needs to render, in one round of queries. */
/** `expressionId`, when given, must already be checked to belong to `ownerId`. */
export async function expressionFormData(expressionId: number | null, ownerId: number) {
  const [brands, cats, distilleries, mashbills, finishes, cooperages, categoryGroups, categoryKinds] = await Promise.all([
    REFERENCE_OPTION_LOADERS.brands(ownerId),
    REFERENCE_OPTION_LOADERS.categories(ownerId),
    REFERENCE_OPTION_LOADERS.distilleries(ownerId),
    REFERENCE_OPTION_LOADERS.mashbills(ownerId),
    REFERENCE_OPTION_LOADERS.finishes(ownerId),
    REFERENCE_OPTION_LOADERS.cooperages(ownerId),
    categoryFieldGroups(),
    categoryKindsById(),
  ]);

  const options: Record<string, Option[]> = {
    brandId: brands,
    categoryId: cats,
    distilleryLinks: distilleries,
    mashbillLinks: mashbills,
    finishLinks: finishes,
    cooperageId: cooperages,
  };

  const links =
    expressionId === null
      ? { distilleries: [] as LinkedRow[], mashbills: [] as LinkedRow[], finishes: [] as LinkedRow[], ingredients: [] as Array<{ name: string; family: string | null }> }
      : await loadLinks(expressionId);

  return { options, categoryGroups, categoryKinds, links };
}

/** A label's three lists as the form's pickers hold them. */
export async function loadLinks(expressionId: number) {
  const [linked, materials] = await Promise.all([
    expressionLinks(expressionId),
    db.select({ name: ingredients.name, family: ingredients.family, kind: ingredients.kind, isManual: expressionIngredients.isManual, share: expressionIngredients.sharePct })
      .from(expressionIngredients)
      .innerJoin(ingredients, eq(expressionIngredients.ingredientId, ingredients.id))
      .where(eq(expressionIngredients.expressionId, expressionId))
      .orderBy(asc(expressionIngredients.position)),
  ]);
  /** The total of the lines, or null while any line has no share. */
  const sumShares = (lines: Array<{ share: string | null }>) =>
    lines.some((line) => line.share === null) ? null : String(lines.reduce((sum, line) => sum + Number(line.share), 0));
  return {
    distilleries: linked.distilleries.map((row) => ({
      id: row.id,
      label: row.name,
      amount: shareText(row.amount),
      inferred: row.inferred === true,
      undisclosed: row.undisclosed === true,
    })),
    mashbills: linked.mashbills.map((row) => ({
      id: row.id,
      label: row.name,
      amount: shareText(row.amount),
      inferred: row.inferred,
      // Which of the label's distilleries made this recipe (issue #13); the
      // picker preselects this once there is more than one to choose from.
      distilleryId: row.distilleryId ?? null,
    })),
    finishes: [
      ...linked.finishes.map((row): LinkedRow => ({
        id: row.id,
        label: row.name,
        amount: row.amount === null ? "" : String(Number(row.amount)),
        share: shareText(row.share),
        mashbills: row.mashbills.map((line) => ({ id: line.mashbillId, share: shareText(line.share) })),
      })),
      ...(linked.unfinished.length > 0
        ? [{ id: 0, label: "No finish", amount: "", unfinished: true, share: shareText(sumShares(linked.unfinished)), mashbills: linked.unfinished.map((line) => ({ id: line.mashbillId, share: shareText(line.share) })) } satisfies LinkedRow]
        : []),
    ],
    ingredients: materials.map((row) => ({ ...row, share: row.share === null ? null : Number(row.share) })),
  };
}
