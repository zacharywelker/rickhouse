import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, bottlePhotoLayout, bottles, expressionPhotos, expressionReleases } from "@/db/schema";
import { orderBottlePhotos, pickHero, refKey, type BottleHero, type BottlePhoto, type LabelPhotoItem, type LayoutRow, type OwnPhoto, type PhotoRef, type VintagePhoto } from "./photo-layout";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A bottle's own photos, its label's gallery and its layout rows, as the pure model takes them. */
async function loadPhotos(tx: Tx | typeof db, bottleId: number, expressionId: number) {
  const [own, label, layout] = await Promise.all([
    tx.select().from(bottleImages).where(eq(bottleImages.bottleId, bottleId)),
    tx.select().from(expressionPhotos).where(eq(expressionPhotos.expressionId, expressionId)),
    tx.select().from(bottlePhotoLayout).where(eq(bottlePhotoLayout.bottleId, bottleId)),
  ]);
  const ownPhotos: OwnPhoto[] = own.map((row) => ({
    id: row.id,
    filePath: row.filePath,
    thumbPath: row.thumbPath,
    isCutout: row.isCutout,
    isPrimary: row.isPrimary,
    sortOrder: row.sortOrder,
    caption: row.caption,
    photoKind: row.kind,
  }));
  const labelPhotos: LabelPhotoItem[] = label.map((row) => ({
    id: row.id,
    filePath: row.filePath,
    thumbPath: row.thumbPath,
    isCutout: row.isCutout,
    isHero: row.isHero,
    sortOrder: row.sortOrder,
    caption: row.caption,
  }));
  const layoutRows: LayoutRow[] = layout.flatMap((row): LayoutRow[] => {
    if (row.bottleImageId !== null) return [{ ref: { kind: "own", id: row.bottleImageId }, position: row.position, hidden: row.hidden }];
    if (row.labelPhotoId !== null) return [{ ref: { kind: "label", id: row.labelPhotoId }, position: row.position, hidden: row.hidden }];
    return [];
  });
  return { ownPhotos, labelPhotos, layoutRows };
}

/**
 * The photos of the owner's bottle in its order, the label photos it hides, and its hero (what its card shows: that can be its
 * vintage's photo, which is not in the list). Null: not the owner's bottle.
 */
export async function bottlePhotosFor(bottleId: number, ownerId: number): Promise<{ shown: BottlePhoto[]; hidden: BottlePhoto[]; hero: BottleHero } | null> {
  const [bottle] = await db
    .select({ expressionId: bottles.expressionId, releaseId: bottles.releaseId })
    .from(bottles)
    .where(and(eq(bottles.id, bottleId), eq(bottles.ownerId, ownerId)))
    .limit(1);
  if (!bottle) return null;
  const [{ ownPhotos, labelPhotos, layoutRows }, vintageRows] = await Promise.all([
    loadPhotos(db, bottleId, bottle.expressionId),
    bottle.releaseId === null
      ? Promise.resolve([])
      : db
          .select({ filePath: expressionReleases.photoPath, thumbPath: expressionReleases.photoThumbPath, isCutout: expressionReleases.photoIsCutout })
          .from(expressionReleases)
          .where(and(eq(expressionReleases.id, bottle.releaseId), eq(expressionReleases.expressionId, bottle.expressionId))),
  ]);
  const vintage: VintagePhoto | null = vintageRows[0] ?? null;
  const ordered = orderBottlePhotos(ownPhotos, labelPhotos, layoutRows);
  return { ...ordered, hero: pickHero(ordered.shown, layoutRows, vintage) };
}

/**
 * Saves a bottle's photo order and hidden label photos, replacing what was there. False, with nothing written, when the bottle is
 * not the owner's or any photo is not this bottle's own or this bottle's label's, is repeated, or a hidden id is not a label photo.
 * It also keeps the bottle's own photos in step for the phone app, which still reads them: each own photo's sort order is its index
 * among the own photos in `order`, and the first of them is the primary (the others are not).
 */
export async function saveBottlePhotoLayout(ownerId: number, bottleId: number, order: readonly PhotoRef[], hiddenLabelPhotoIds: readonly number[]): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Two saves of one bottle take turns, and a photo added or removed meanwhile is seen below.
    const [bottle] = await tx
      .select({ expressionId: bottles.expressionId })
      .from(bottles)
      .where(and(eq(bottles.id, bottleId), eq(bottles.ownerId, ownerId)))
      .for("update");
    if (!bottle) return false;

    const [own, label] = await Promise.all([
      tx.select({ id: bottleImages.id }).from(bottleImages).where(eq(bottleImages.bottleId, bottleId)),
      tx.select({ id: expressionPhotos.id }).from(expressionPhotos).where(eq(expressionPhotos.expressionId, bottle.expressionId)),
    ]);
    const valid = new Set<string>([...own.map((row) => refKey({ kind: "own", id: row.id })), ...label.map((row) => refKey({ kind: "label", id: row.id }))]);
    const hiddenRefs: PhotoRef[] = hiddenLabelPhotoIds.map((id) => ({ kind: "label", id }));
    const seen = new Set<string>();
    for (const ref of [...order, ...hiddenRefs]) {
      const key = refKey(ref);
      if (!valid.has(key) || seen.has(key)) return false;
      seen.add(key);
    }

    await tx.delete(bottlePhotoLayout).where(eq(bottlePhotoLayout.bottleId, bottleId));
    const rows = [
      ...order.map((ref, position) => ({ ref, position, hidden: false })),
      ...hiddenRefs.map((ref, index) => ({ ref, position: order.length + index, hidden: true })),
    ].map(({ ref, position, hidden }) => ({
      bottleId,
      bottleImageId: ref.kind === "own" ? ref.id : null,
      labelPhotoId: ref.kind === "label" ? ref.id : null,
      position,
      hidden,
    }));
    if (rows.length > 0) await tx.insert(bottlePhotoLayout).values(rows);

    // The one-primary-per-bottle index means the old primary steps down before the new one is set.
    // A layout that names none of the bottle's own photos leaves them as they are: it has no order to give them, and clearing the
    // primary would leave a bottle with photos and no primary.
    const ownOrder = order.flatMap((ref) => (ref.kind === "own" ? [ref.id] : []));
    if (ownOrder.length > 0) await tx.update(bottleImages).set({ isPrimary: false, kind: "life" }).where(eq(bottleImages.bottleId, bottleId));
    for (const [index, id] of ownOrder.entries()) {
      await tx
        .update(bottleImages)
        .set(index === 0 ? { sortOrder: index, isPrimary: true, kind: "catalog" } : { sortOrder: index })
        .where(and(eq(bottleImages.id, id), eq(bottleImages.bottleId, bottleId)));
    }
    return true;
  });
}
