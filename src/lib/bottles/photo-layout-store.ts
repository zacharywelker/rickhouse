import "server-only";
import { and, eq, isNotNull, or } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, bottlePhotoLayout, bottles, expressionPhotos, expressionReleases } from "@/db/schema";
import { releaseLabel } from "@/lib/releases";
import { orderBottlePhotos, refKey, type BottlePhoto, type LabelPhotoItem, type LayoutRow, type OwnPhoto, type PhotoRef, type VintageItem } from "./photo-layout";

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
    if (row.releaseId !== null) return [{ ref: { kind: "vintage", id: row.releaseId }, position: row.position, hidden: row.hidden }];
    return [];
  });
  return { ownPhotos, labelPhotos, layoutRows };
}

/**
 * The photos of the owner's bottle in its order, and the label and vintage photos it hides: its own photos, then its vintage's (when
 * the bottle is from a vintage that has a photo), then its label's, unless the person chose another order. Null: not the owner's bottle.
 */
export async function bottlePhotosFor(bottleId: number, ownerId: number): Promise<{ shown: BottlePhoto[]; hidden: BottlePhoto[]; /** The bottle has layout rows: a photo added later comes after every placed one. */ savedLayout: boolean } | null> {
  const [bottle] = await db
    .select({ expressionId: bottles.expressionId, releaseId: bottles.releaseId })
    .from(bottles)
    .where(and(eq(bottles.id, bottleId), eq(bottles.ownerId, ownerId)))
    .limit(1);
  if (!bottle) return null;
  const [{ ownPhotos, labelPhotos, layoutRows }, releaseRows] = await Promise.all([
    loadPhotos(db, bottleId, bottle.expressionId),
    bottle.releaseId === null
      ? Promise.resolve([])
      : db
          .select({
            id: expressionReleases.id,
            name: expressionReleases.name,
            releaseYear: expressionReleases.releaseYear,
            filePath: expressionReleases.photoPath,
            thumbPath: expressionReleases.photoThumbPath,
            isCutout: expressionReleases.photoIsCutout,
          })
          .from(expressionReleases)
          .where(and(eq(expressionReleases.id, bottle.releaseId), eq(expressionReleases.expressionId, bottle.expressionId))),
  ]);
  const [release] = releaseRows;
  const vintage: VintageItem | null = release
    ? { id: release.id, name: releaseLabel({ name: release.name, releaseYear: release.releaseYear }), filePath: release.filePath, thumbPath: release.thumbPath, isCutout: release.isCutout }
    : null;
  return { ...orderBottlePhotos(ownPhotos, labelPhotos, layoutRows, vintage), savedLayout: layoutRows.length > 0 };
}

/**
 * Saves a bottle's photo order and hidden photos, replacing what was there. False, with nothing written, when the bottle is not the
 * owner's, or any photo is not this bottle's own, this bottle's label's, or the photo of the vintage the bottle is from (which must
 * have one), or is repeated, or a hidden photo is one of the bottle's own.
 * It also keeps the bottle's own photos in step for the phone app, which still reads them: each own photo's sort order is its index
 * among the own photos in `order`, and the first of them is the primary (the others are not).
 */
export async function saveBottlePhotoLayout(ownerId: number, bottleId: number, order: readonly PhotoRef[], hidden: readonly PhotoRef[]): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Two saves of one bottle take turns, and a photo added or removed meanwhile is seen below.
    const [bottle] = await tx
      .select({ expressionId: bottles.expressionId, releaseId: bottles.releaseId })
      .from(bottles)
      .where(and(eq(bottles.id, bottleId), eq(bottles.ownerId, ownerId)))
      .for("update");
    if (!bottle) return false;

    const [own, label, vintage] = await Promise.all([
      tx.select({ id: bottleImages.id }).from(bottleImages).where(eq(bottleImages.bottleId, bottleId)),
      tx.select({ id: expressionPhotos.id }).from(expressionPhotos).where(eq(expressionPhotos.expressionId, bottle.expressionId)),
      // The vintage's photo counts only for the vintage the bottle is from now, and only while that vintage has a photo.
      bottle.releaseId === null
        ? Promise.resolve([])
        : tx
            .select({ id: expressionReleases.id })
            .from(expressionReleases)
            .where(and(eq(expressionReleases.id, bottle.releaseId), eq(expressionReleases.expressionId, bottle.expressionId), or(isNotNull(expressionReleases.photoPath), isNotNull(expressionReleases.photoThumbPath)))),
    ]);
    const valid = new Set<string>([
      ...own.map((row) => refKey({ kind: "own", id: row.id })),
      ...label.map((row) => refKey({ kind: "label", id: row.id })),
      ...vintage.map((row) => refKey({ kind: "vintage", id: row.id })),
    ]);
    const seen = new Set<string>();
    for (const ref of [...order, ...hidden]) {
      const key = refKey(ref);
      if (!valid.has(key) || seen.has(key)) return false;
      seen.add(key);
    }
    // An own photo is removed, not hidden.
    if (hidden.some((ref) => ref.kind === "own")) return false;

    await tx.delete(bottlePhotoLayout).where(eq(bottlePhotoLayout.bottleId, bottleId));
    const rows = [
      ...order.map((ref, position) => ({ ref, position, hidden: false })),
      ...hidden.map((ref, index) => ({ ref, position: order.length + index, hidden: true })),
    ].map(({ ref, position, hidden: isHidden }) => ({
      bottleId,
      bottleImageId: ref.kind === "own" ? ref.id : null,
      labelPhotoId: ref.kind === "label" ? ref.id : null,
      releaseId: ref.kind === "vintage" ? ref.id : null,
      position,
      hidden: isHidden,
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
