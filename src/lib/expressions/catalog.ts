import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bottles } from "@/db/schema";
import type { LinkedRow } from "@/components/expressions/ordered-picker";
import { ageLabel } from "./display";
import { loadLinks } from "./form-data";
import { listLabelPhotos } from "./label-photos";
import { expressionLinks, getExpression } from "./queries";
import type { IngredientChoice } from "./spirit-details";

export type CatalogLabel = {
  id: number;
  brand: string;
  name: string;
  category: string;
  proof: string | null;
  age: string | null;
  sizeMl: number;
  bottles: number;
  distilleries: Array<{ name: string; inferred: boolean }>;
  mashbills: Array<{ name: string; inferred: boolean }>;
  finishes: string[];
  /** The label row, for the label's fields when it is edited from the page. */
  values: Record<string, string | number | boolean | null>;
  links: { distilleries: LinkedRow[]; mashbills: LinkedRow[]; finishes: LinkedRow[]; ingredients: IngredientChoice[] };
  /** The label's photos, hero first: a bottle added to this label shows them too and can hide them. */
  photos: Array<{ id: number; filePath: string; thumbPath: string | null }>;
};

export async function loadCatalogLabel(id: number, ownerId: number): Promise<CatalogLabel | null> {
  const row = await getExpression(id, ownerId);
  if (!row) return null;
  const [linked, links, bottleCount, photos] = await Promise.all([
    expressionLinks(id),
    loadLinks(id),
    db.$count(bottles, and(eq(bottles.expressionId, id), eq(bottles.ownerId, ownerId))),
    listLabelPhotos(id, ownerId),
  ]);
  const e = row.expression;
  // Dates and other non-form columns stay behind; the form reads only its own fields.
  const values: CatalogLabel["values"] = {};
  for (const [key, value] of Object.entries(e)) {
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      values[key] = value;
    }
  }
  return {
    id,
    brand: row.brand.name,
    name: e.name,
    category: row.category.name,
    proof: e.proof,
    age: ageLabel(e),
    sizeMl: e.sizeMl,
    bottles: bottleCount,
    distilleries: linked.distilleries.map((d) => ({ name: d.name, inferred: d.inferred === true })),
    // `name` is the recipe for a public mashbill and the reference name for a Secret or Generic one.
    mashbills: linked.mashbills.map((m) => ({ name: m.name, inferred: m.inferred })),
    finishes: linked.finishes.map((f) => f.name),
    values,
    links,
    photos: photos.map(({ id: photoId, filePath, thumbPath }) => ({ id: photoId, filePath, thumbPath })),
  };
}

