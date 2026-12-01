"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, bottles, expressions } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import type { ActionResult } from "@/lib/admin/types";
import { deleteBottleImageAction } from "@/app/(app)/bottles/actions";
import { removeLabelPhotoAction } from "@/app/(app)/expressions/photo-actions";
import { removeReleasePhotoAction } from "@/app/(app)/expressions/release-actions";
import { releaseById } from "@/lib/releases-store";

/**
 * Takes back a barrel photo just added from a Housekeeping card. When that upload also gave its label a copy, the copy
 * goes too, but only if the label still holds that exact copy: a photo someone set since is never touched.
 */
export async function undoBarrelPhotoAction(imageId: number, labelCopyThumb?: string): Promise<ActionResult> {
  const user = await requireSession();
  let labelId: number | null = null;
  if (labelCopyThumb) {
    const [row] = await db
      .select({ expressionId: expressions.id })
      .from(bottleImages)
      .innerJoin(bottles, eq(bottles.id, bottleImages.bottleId))
      .innerJoin(expressions, eq(expressions.id, bottles.expressionId))
      .where(
        and(
          eq(bottleImages.id, imageId),
          eq(bottles.ownerId, user.id),
          eq(expressions.ownerId, user.id),
          eq(expressions.photoThumbPath, labelCopyThumb),
        ),
      )
      .limit(1);
    labelId = row?.expressionId ?? null;
  }
  const result = await deleteBottleImageAction(imageId);
  if (result.ok && labelId !== null) return removeLabelPhotoAction(labelId);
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
      .select({ thumb: expressions.photoThumbPath })
      .from(expressions)
      .where(and(eq(expressions.id, target.expressionId), eq(expressions.ownerId, user.id)))
      .limit(1);
    if (!row) return { ok: false, error: "That label is gone." };
    return row.thumb === thumb ? removeLabelPhotoAction(target.expressionId) : CHANGED;
  }
  const release = await releaseById(target.vintageId, user.id);
  if (!release) return { ok: false, error: "That vintage is gone." };
  return release.photoThumbPath === thumb ? removeReleasePhotoAction(target.vintageId) : CHANGED;
}
