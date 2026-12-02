"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { deleteStoredImage } from "@/lib/images";
import { db } from "@/db";
import { bottles, distilleries, expressions, expressionDistilleries, expressionMashbills, ingredients, mashbills, type IngredientKind } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { mapDbError } from "@/lib/db-errors";
import { slugify } from "@/lib/utils";
import type { ActionResult } from "@/lib/admin/types";
import { expressionSchema } from "@/lib/expressions/schema";
import { categoryKindsById } from "@/lib/expressions/queries";
import {
  LabelRejected,
  NotOwned,
  flavorMissing,
  attachPendingColas,
  fieldErrorsOf,
  labelValues,
  linksFrom,
  writeLabel,
} from "@/lib/expressions/save";
import { parseReleaseRows } from "@/lib/releases";
import { lockedLabelPhotoFiles } from "@/lib/expressions/label-photos";
import { deleteStoredPhotos, releasePhotosOfLabel, syncExpressionReleases, type StoredPhoto } from "@/lib/releases-store";
import { parseOtherNames } from "@/lib/other-names";
import { syncExpressionNames } from "@/lib/other-names-store";
import { pendingTtbIds } from "@/lib/cola/ids";
import { colaFilesForExpression, deleteColaFiles } from "@/lib/cola/store";
import type { IngredientChoice } from "@/lib/expressions/spirit-details";

export async function ingredientOptionsAction(kind: IngredientKind): Promise<IngredientChoice[]> {
  const user = await requireSession();
  if (!["maguey", "distillate", "rum_base", "botanical", "gin_base", "vodka_base", "flavor", "liqueur_base"].includes(kind)) return [];
  return db.select({ name: ingredients.name, family: ingredients.family, kind: ingredients.kind })
    .from(ingredients).where(and(eq(ingredients.ownerId, user.id), eq(ingredients.kind, kind)))
    .orderBy(ingredients.name);
}

/** Rank known distillery and recipe pairings by how many of the account's labels use them. */
export async function labelLinkSuggestionsAction(distilleryIds: number[], mashbillIds: number[]) {
  const user = await requireSession();
  const distilleryChoices = distilleryIds.filter((id) => Number.isInteger(id) && id > 0).slice(0, 100);
  const mashbillChoices = mashbillIds.filter((id) => Number.isInteger(id) && id > 0).slice(0, 100);
  if (!distilleryChoices.length && !mashbillChoices.length) return [];

  const uses = sql<number>`count(distinct ${expressionMashbills.expressionId})::int`;
  return db
    .select({ distilleryId: distilleries.id, mashbillId: mashbills.id, uses })
    .from(expressionDistilleries)
    .innerJoin(distilleries, eq(distilleries.id, expressionDistilleries.distilleryId))
    .innerJoin(expressions, eq(expressions.id, expressionDistilleries.expressionId))
    .innerJoin(expressionMashbills, and(
      eq(expressionMashbills.expressionId, expressions.id),
      or(
        eq(expressionMashbills.distilleryId, distilleries.id),
        and(isNull(expressionMashbills.distilleryId), sql`not exists (
          select 1 from expression_distilleries other
          where other.expression_id = ${expressions.id}
            and other.distillery_id <> ${distilleries.id}
        )`),
      ),
    ))
    .innerJoin(mashbills, eq(mashbills.id, expressionMashbills.mashbillId))
    .where(and(
      eq(expressions.ownerId, user.id),
      eq(distilleries.ownerId, user.id),
      eq(distilleries.disclosure, "named"),
      eq(mashbills.ownerId, user.id),
      or(
        distilleryChoices.length ? inArray(distilleries.id, distilleryChoices) : undefined,
        mashbillChoices.length ? inArray(mashbills.id, mashbillChoices) : undefined,
      ),
    ))
    .groupBy(distilleries.id, mashbills.id)
    .orderBy(sql`${uses} desc`, distilleries.id, mashbills.id);
}

/**
 * Scoped to the signed-in account throughout: another account's label id
 * matches nothing and reads as gone. Links to distilleries, mashbills and
 * finishes are held to the label's owner by a trigger in Postgres.
 */
export async function saveExpressionAction(
  id: number | null,
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSession();

  const parsed = expressionSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Please check the highlighted fields.",
      fieldErrors: fieldErrorsOf(parsed.error.issues),
    };
  }

  const input = parsed.data;
  const links = linksFrom({
    distilleryLinks: formData.get("distilleryLinks"),
    mashbillLinks: formData.get("mashbillLinks"),
    finishLinks: formData.get("finishLinks"),
    ingredientLinks: formData.get("ingredientLinks"),
  });
  const category = (await categoryKindsById())[input.categoryId] ?? "other";
  if (await flavorMissing(input.categoryId, category, links.ingredients)) {
    return { ok: false, error: "Add at least one flavor.", fieldErrors: { ingredientLinks: "Add at least one flavor." } };
  }

  // Only the label form sends this; the grids and Add bottle leave older names alone.
  const otherNames = formData.has("otherNames") ? parseOtherNames(String(formData.get("otherNames"))) : null;
  if (otherNames?.error) {
    return { ok: false, error: otherNames.error, fieldErrors: { otherNames: otherNames.error } };
  }

  const releases = formData.has("releases") ? parseReleaseRows(String(formData.get("releases"))) : null;
  if (releases?.error) {
    return { ok: false, error: releases.error, fieldErrors: { releases: releases.error } };
  }

  try {
    const values = await labelValues(input, user.id, id);
    let removedPhotos: StoredPhoto[] = [];
    const expressionId = await db.transaction(async (tx) => {
      const target = await writeLabel(tx, user.id, id, values, links);
      if (otherNames) await syncExpressionNames(tx, target, otherNames.names);
      if (releases) removedPhotos = await syncExpressionReleases(tx, target, releases.releases);
      return target;
    });
    // Files only once the rows are gone for good.
    await deleteStoredPhotos(removedPhotos);

    // Approvals picked on New Label (SPEC M11), attached once the label exists.
    const approvals = id === null ? await attachPendingColas(expressionId, user.id, pendingTtbIds(formData.get("ttbIds"))) : "";

    // "Create Label & Add Bottle": the label is already saved, so a failure
    // here leaves it in place and says so rather than failing the whole save.
    let bottleId: number | undefined;
    let bottleNote = "";
    if (id === null && formData.get("addBottle") === "1") {
      try {
        const [bottle] = await db
          .insert(bottles)
          .values({ expressionId, ownerId: user.id })
          .returning({ id: bottles.id });
        bottleId = bottle!.id;
        bottleNote = " Bottle added to your collection.";
      } catch {
        bottleNote = " The bottle could not be added; add it from the label's page.";
      }
    }

    revalidatePath("/expressions");
    revalidatePath("/bottles");
    revalidatePath("/");
    return {
      ok: true,
      message: id === null ? `Label created.${approvals}${bottleNote}` : "Label saved.",
      createdId: expressionId,
      ...(bottleId !== undefined ? { bottleId } : {}),
    };
  } catch (error: unknown) {
    if (error instanceof NotOwned) return { ok: false, error: "That label is gone." };
    if (error instanceof LabelRejected) return { ok: false, error: error.message, fieldErrors: { ingredientLinks: error.message } };
    return mapDbError(error, { singular: "Label" });
  }
}

export async function deleteExpressionAction(id: number): Promise<ActionResult> {
  const user = await requireSession();
  try {
    // COLA label images cascade in the database; the files on disk do not.
    const colaFiles = await colaFilesForExpression(id);
    const releasePhotos = await releasePhotosOfLabel(id);
    // The gallery's rows cascade with the label; its files, the hero's included, do not. The files are listed under the label's
    // row lock, in the transaction that deletes it, so a photo added meanwhile is listed or finds the label gone.
    const { deleted, galleryFiles } = await db.transaction(async (tx) => {
      const files = await lockedLabelPhotoFiles(tx, user.id, id);
      const rows = await tx
        .delete(expressions)
        .where(and(eq(expressions.id, id), eq(expressions.ownerId, user.id)))
        .returning({ id: expressions.id });
      return { deleted: rows, galleryFiles: files };
    });
    if (deleted.length === 0) return { ok: false, error: "That label is gone." };
    for (const file of galleryFiles) await deleteStoredImage(file.filePath, file.thumbPath);
    await deleteColaFiles(colaFiles);
    await deleteStoredPhotos(releasePhotos);
    revalidatePath("/expressions");
    return { ok: true, message: "Label deleted." };
  } catch (error: unknown) {
    return mapDbError(error, { singular: "Label" });
  }
}

/** Suggests a slug in the form as you type, so the field is never a surprise. */
export async function previewSlugAction(name: string, batch: string): Promise<string> {
  await requireSession();
  return slugify(`${name}${batch ? ` ${batch}` : ""}`);
}
