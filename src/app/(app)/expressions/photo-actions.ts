"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, bottles, expressions } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { listLabelPhotos, removeLabelPhoto, setLabelHero, addLabelPhoto } from "@/lib/expressions/label-photos";
import { mapDbError } from "@/lib/db-errors";
import { contentTypeFor, deleteStoredImage, resolveUpload, storeBottleImageBytes } from "@/lib/images";
import { readFile } from "node:fs/promises";
import type { ActionResult } from "@/lib/admin/types";

/** Copies keep the two sides independent: deleting either never breaks the other. */
async function copyStored(relative: string) {
  return storeBottleImageBytes(await readFile(resolveUpload(relative)), contentTypeFor(relative));
}

/** Makes one of a bottle's photos the hero of its label: a copy joins the label's gallery and the old hero stays in it. */
export async function setLabelPhotoFromBottleImageAction(imageId: number): Promise<ActionResult> {
  const user = await requireSession();
  try {
    const [row] = await db
      .select({ filePath: bottleImages.filePath, expressionId: bottles.expressionId, bottleId: bottles.id })
      .from(bottleImages)
      .innerJoin(bottles, eq(bottles.id, bottleImages.bottleId))
      .where(and(eq(bottleImages.id, imageId), eq(bottles.ownerId, user.id)))
      .limit(1);
    if (!row) return { ok: false, error: "That image is already gone." };

    const stored = await copyStored(row.filePath);
    const added = await addLabelPhoto(user.id, row.expressionId, stored, { hero: true });
    if (!added) {
      await deleteStoredImage(stored.filePath, stored.thumbPath);
      return { ok: false, error: "That label is gone." };
    }

    revalidatePath(`/expressions/${row.expressionId}`);
    revalidatePath(`/bottles/${row.bottleId}`);
    return { ok: true, message: "Now the label's photo." };
  } catch (error: unknown) {
    return mapDbError(error, { singular: "Image" });
  }
}

/**
 * Removes one of a label's photos, and its file once nothing else names it. Without a photo id it removes the hero, which is
 * what "remove the label's photo" has always meant (the label page's Remove button and the phone API); the next photo, if any,
 * becomes the hero.
 */
export async function removeLabelPhotoAction(expressionId: number, photoId?: number): Promise<ActionResult> {
  const user = await requireSession();
  try {
    const target = photoId ?? (await listLabelPhotos(expressionId, user.id)).find((photo) => photo.isHero)?.id;
    const removed = target === undefined ? null : await removeLabelPhoto(user.id, expressionId, target);
    if (!removed) {
      // A label with no gallery photo is a label that is gone, or one with nothing to remove; the old action said so the same way.
      const [label] = await db.select({ id: expressions.id }).from(expressions).where(and(eq(expressions.id, expressionId), eq(expressions.ownerId, user.id))).limit(1);
      return label ? { ok: true, message: "Photo removed." } : { ok: false, error: "That label is gone." };
    }
    if (removed.orphan) await deleteStoredImage(removed.orphan.filePath, removed.orphan.thumbPath);
    revalidatePath(`/expressions/${expressionId}`);
    return { ok: true, message: "Photo removed." };
  } catch (error: unknown) {
    return mapDbError(error, { singular: "Label" });
  }
}

/** Makes one of a label's photos its hero. */
export async function setLabelHeroAction(expressionId: number, photoId: number): Promise<ActionResult> {
  const user = await requireSession();
  try {
    if (!(await setLabelHero(user.id, expressionId, photoId))) return { ok: false, error: "That photo is gone." };
    revalidatePath(`/expressions/${expressionId}`);
    return { ok: true, message: "Hero photo set." };
  } catch (error: unknown) {
    return mapDbError(error, { singular: "Label" });
  }
}
