"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, bottles, expressionPhotos, expressions } from "@/db/schema";
import { deleteBottleImageAction } from "@/app/(app)/bottles/actions";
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
export async function setLabelPhotoFromBottleImageAction(
  imageId: number,
  options: { hero?: boolean; removeFromBottle?: boolean } = {},
): Promise<ActionResult> {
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
    const added = await addLabelPhoto(user.id, row.expressionId, stored, { hero: options.hero ?? true });
    if (!added) {
      await deleteStoredImage(stored.filePath, stored.thumbPath);
      return { ok: false, error: "That label is gone." };
    }

    revalidatePath(`/expressions/${row.expressionId}`);
    revalidatePath(`/bottles/${row.bottleId}`);
    // A move: the copy is the label's now, so the bottle's own photo goes. If it cannot go, the copy is taken back out
    // (compensating, as the two writes are separate transactions), so the photo is never on both sides.
    if (options.removeFromBottle) {
      const deleted = await deleteBottleImageAction(imageId).catch((): null => null);
      // The delete removes the row before its later steps, so a failure can come after the row is gone. Then the copy is the only
      // photo left: keep it and answer ok (the move happened).
      if (!deleted?.ok && (await db.$count(bottleImages, eq(bottleImages.id, imageId)).catch(() => 1)) === 0) {
        return { ok: true, message: "Now the label's photo.", labelPhotoId: added.id };
      }
      if (!deleted?.ok) {
        const undone = await removeLabelPhoto(user.id, row.expressionId, added.id).catch((): null => null);
        if (undone?.orphan) await deleteStoredImage(undone.orphan.filePath, undone.orphan.thumbPath);
        return { ok: false, error: deleted && !deleted.ok ? deleted.error : "Could not move that photo." };
      }
      return { ...deleted, labelPhotoId: added.id };
    }
    return { ok: true, message: "Now the label's photo.", labelPhotoId: added.id };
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

/**
 * Moves one of a bottle's label's photos onto the bottle: a copy becomes the bottle's newest photo (its `imageId` is answered), then
 * the label's photo goes, and its file with it once nothing else names it.
 */
export async function moveLabelPhotoToBottleAction(bottleId: number, labelPhotoId: number): Promise<ActionResult> {
  const user = await requireSession();
  try {
    const [row] = await db
      .select({ filePath: expressionPhotos.filePath, expressionId: expressionPhotos.expressionId })
      .from(expressionPhotos)
      .innerJoin(bottles, eq(bottles.expressionId, expressionPhotos.expressionId))
      .where(and(eq(expressionPhotos.id, labelPhotoId), eq(bottles.id, bottleId), eq(bottles.ownerId, user.id)))
      .limit(1);
    if (!row) return { ok: false, error: "That photo is gone." };

    const stored = await copyStored(row.filePath);
    const [existing] = await db
      .select({ count: sql<number>`count(*)::int`, maxOrder: sql<number>`coalesce(max(${bottleImages.sortOrder}), -1)::int` })
      .from(bottleImages)
      .where(eq(bottleImages.bottleId, bottleId));
    const isFirst = (existing?.count ?? 0) === 0;
    let image: { id: number } | undefined;
    try {
      [image] = await db.insert(bottleImages).values({
        bottleId,
        filePath: stored.filePath,
        thumbPath: stored.thumbPath,
        isCutout: stored.isCutout,
        isPrimary: isFirst,
        kind: isFirst ? "catalog" : "life",
        sortOrder: (existing?.maxOrder ?? -1) + 1,
      }).returning({ id: bottleImages.id });
    } catch (error: unknown) {
      await deleteStoredImage(stored.filePath, stored.thumbPath);
      throw error;
    }

    // The removal has its own transaction, so a failure here is undone by deleting the new row and its copied file: the photo
    // stays on the label only.
    const removed = await removeLabelPhoto(user.id, row.expressionId, labelPhotoId).catch((): null => null);
    if (!removed) {
      await db.delete(bottleImages).where(eq(bottleImages.id, image!.id)).catch(() => {});
      await deleteStoredImage(stored.filePath, stored.thumbPath);
      return { ok: false, error: "Could not move that photo." };
    }
    if (removed.orphan) await deleteStoredImage(removed.orphan.filePath, removed.orphan.thumbPath);
    revalidatePath(`/expressions/${row.expressionId}`);
    revalidatePath(`/bottles/${bottleId}`);
    return { ok: true, message: "Now the bottle's photo.", imageId: image!.id };
  } catch (error: unknown) {
    return mapDbError(error, { singular: "Photo" });
  }
}
