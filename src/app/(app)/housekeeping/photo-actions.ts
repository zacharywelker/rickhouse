"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, bottles, expressionPhotos, expressions } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import type { ActionResult } from "@/lib/admin/types";
import { deleteBottleImageAction } from "@/app/(app)/bottles/actions";
import { removeLabelPhotoAction } from "@/app/(app)/expressions/photo-actions";
import { listLabelPhotos } from "@/lib/expressions/label-photos";
import { removeReleasePhotoAction } from "@/app/(app)/expressions/release-actions";
import { releaseById } from "@/lib/releases-store";

/**
 * Takes back a barrel photo just added from a Housekeeping card. When that upload also gave its label a copy, the copy
 * goes too, but only if the label still holds that exact copy: a photo someone set since is never touched.
 */
export async function undoBarrelPhotoAction(imageId: number, labelCopyThumb?: string): Promise<ActionResult> {
  const user = await requireSession();
  let labelId: number | null = null;
  let labelPhotoId: number | null = null;
  if (labelCopyThumb) {
    const [row] = await db
      .select({ expressionId: expressions.id, photoId: expressionPhotos.id })
      .from(bottleImages)
      .innerJoin(bottles, eq(bottles.id, bottleImages.bottleId))
      .innerJoin(expressions, eq(expressions.id, bottles.expressionId))
      .innerJoin(expressionPhotos, eq(expressionPhotos.expressionId, expressions.id))
      .where(
        and(
          eq(bottleImages.id, imageId),
          eq(bottles.ownerId, user.id),
          eq(expressions.ownerId, user.id),
          eq(expressionPhotos.thumbPath, labelCopyThumb),
        ),
      )
      .limit(1);
    labelId = row?.expressionId ?? null;
    labelPhotoId = row?.photoId ?? null;
  }
  const result = await deleteBottleImageAction(imageId);
  if (result.ok && labelId !== null && labelPhotoId !== null) return removeLabelPhotoAction(labelId, labelPhotoId);
  return result;
}

const CHANGED: ActionResult = { ok: false, error: "That photo has been replaced since, so it was left alone." };

/**
 * Takes back a label or vintage photo just added from a Housekeeping card, only while that record still holds the
 * photo the card saved. A replacement made elsewhere since is never deleted. (Check then remove: a replacement landing
 * between the two is a window of milliseconds on one person's data.)
 */
export async function undoPhotoAction(target: { kind: "label"; expressionId: number } | { kind: "vintage"; vintageId: number }, thumb: string): Promise<ActionResult> {
  const user = await requireSession();
  if (target.kind === "label") {
    const [row] = await db
      .select({ id: expressions.id })
      .from(expressions)
      .where(and(eq(expressions.id, target.expressionId), eq(expressions.ownerId, user.id)))
      .limit(1);
    if (!row) return { ok: false, error: "That label is gone." };
    // The photo this card saved, wherever it sits in the gallery now (another photo may have become the hero since).
    const saved = (await listLabelPhotos(target.expressionId, user.id)).find((photo) => photo.thumbPath === thumb);
    return saved ? removeLabelPhotoAction(target.expressionId, saved.id) : CHANGED;
  }
  const release = await releaseById(target.vintageId, user.id);
  if (!release) return { ok: false, error: "That vintage is gone." };
  return release.photoThumbPath === thumb ? removeReleasePhotoAction(target.vintageId) : CHANGED;
}
