"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, bottles, expressions } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import type { ActionResult } from "@/lib/admin/types";
import { deleteBottleImageAction } from "@/app/(app)/bottles/actions";
import { removeLabelPhotoAction } from "@/app/(app)/expressions/photo-actions";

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
