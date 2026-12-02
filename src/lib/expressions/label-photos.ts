import "server-only";
import { and, asc, desc, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { bottleImages, expressionPhotos, expressionReleases, expressions } from "@/db/schema";

/**
 * A label's photo gallery (phase 5B). The photos live in `expression_photos`, one of them the hero. The three
 * `expressions.photo_*` columns stay as a pointer to the hero's file (the same path, not a copy) so everything that reads a
 * label's photo keeps working until the phone app reads the gallery. `syncHero` is the only code that writes them: every
 * add, hero change and removal here ends by calling it, inside the same transaction.
 */

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type LabelPhoto = {
  id: number;
  filePath: string;
  thumbPath: string | null;
  isCutout: boolean | null;
  caption: string | null;
  isHero: boolean;
  sortOrder: number;
};

export type StoredFile = { filePath: string; thumbPath: string | null; isCutout: boolean | null };

const columns = {
  id: expressionPhotos.id,
  filePath: expressionPhotos.filePath,
  thumbPath: expressionPhotos.thumbPath,
  isCutout: expressionPhotos.isCutout,
  caption: expressionPhotos.caption,
  isHero: expressionPhotos.isHero,
  sortOrder: expressionPhotos.sortOrder,
};

/** Points the label's own photo columns at its hero, or clears them when it has none. */
export async function syncHero(tx: Tx, expressionId: number): Promise<void> {
  const [hero] = await tx
    .select({ filePath: expressionPhotos.filePath, thumbPath: expressionPhotos.thumbPath, isCutout: expressionPhotos.isCutout })
    .from(expressionPhotos)
    .where(and(eq(expressionPhotos.expressionId, expressionId), eq(expressionPhotos.isHero, true)))
    .limit(1);
  await tx
    .update(expressions)
    .set({ photoPath: hero?.filePath ?? null, photoThumbPath: hero?.thumbPath ?? null, photoIsCutout: hero?.isCutout ?? null })
    .where(eq(expressions.id, expressionId));
}

/** Locks the owner's label row, so two writers of one label's gallery take turns. Null: not the owner's. */
async function lockLabel(tx: Tx, ownerId: number, expressionId: number): Promise<boolean> {
  const rows = await tx
    .select({ id: expressions.id })
    .from(expressions)
    .where(and(eq(expressions.id, expressionId), eq(expressions.ownerId, ownerId)))
    .for("update");
  return rows.length > 0;
}

/** The label's photos, hero first. Empty when the label is not the owner's. */
export async function listLabelPhotos(expressionId: number, ownerId: number): Promise<LabelPhoto[]> {
  return db
    .select(columns)
    .from(expressionPhotos)
    .innerJoin(expressions, eq(expressions.id, expressionPhotos.expressionId))
    .where(and(eq(expressionPhotos.expressionId, expressionId), eq(expressions.ownerId, ownerId)))
    .orderBy(desc(expressionPhotos.isHero), asc(expressionPhotos.sortOrder), asc(expressionPhotos.id));
}

/**
 * Every file the owner's label's gallery holds, for deleting the label: call it first thing in the transaction that deletes it.
 * It takes the label's row lock, the one every gallery write takes, so a photo being added waits and is either listed here or
 * finds the label gone (and removes its own file); none is cascade-deleted with its file left on disk. Empty when the label is not
 * the owner's.
 */
export async function lockedLabelPhotoFiles(tx: Tx, ownerId: number, expressionId: number): Promise<{ filePath: string; thumbPath: string | null }[]> {
  if (!(await lockLabel(tx, ownerId, expressionId))) return [];
  return tx
    .select({ filePath: expressionPhotos.filePath, thumbPath: expressionPhotos.thumbPath })
    .from(expressionPhotos)
    .where(eq(expressionPhotos.expressionId, expressionId));
}

/**
 * Adds a stored file to the label's gallery. It becomes the hero when the label has none, or when `opts.hero` asks for it.
 * Null when the label is not the owner's (the caller then deletes what it stored).
 */
export async function addLabelPhoto(
  ownerId: number,
  expressionId: number,
  stored: StoredFile,
  opts: { hero?: boolean } = {},
): Promise<LabelPhoto | null> {
  return db.transaction(async (tx) => {
    if (!(await lockLabel(tx, ownerId, expressionId))) return null;
    const existing = await tx
      .select({ isHero: expressionPhotos.isHero, sortOrder: expressionPhotos.sortOrder })
      .from(expressionPhotos)
      .where(eq(expressionPhotos.expressionId, expressionId));
    const hasHero = existing.some((photo) => photo.isHero);
    const hero = opts.hero === true || !hasHero;
    // One hero per label is a unique index, so the old one steps down before the new one is written.
    if (hero && hasHero) {
      await tx.update(expressionPhotos).set({ isHero: false }).where(and(eq(expressionPhotos.expressionId, expressionId), eq(expressionPhotos.isHero, true)));
    }
    const next = existing.reduce((max, photo) => Math.max(max, photo.sortOrder), -1) + 1;
    const [row] = await tx
      .insert(expressionPhotos)
      .values({ expressionId, filePath: stored.filePath, thumbPath: stored.thumbPath, isCutout: stored.isCutout, isHero: hero, sortOrder: next })
      .returning(columns);
    await syncHero(tx, expressionId);
    return row ?? null;
  });
}

/** Makes one of the label's photos its hero. False when the photo is not on that owner's label. */
export async function setLabelHero(ownerId: number, expressionId: number, photoId: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (!(await lockLabel(tx, ownerId, expressionId))) return false;
    const [photo] = await tx
      .select({ isHero: expressionPhotos.isHero })
      .from(expressionPhotos)
      .where(and(eq(expressionPhotos.id, photoId), eq(expressionPhotos.expressionId, expressionId)))
      .limit(1);
    if (!photo) return false;
    if (photo.isHero) return true;
    await tx.update(expressionPhotos).set({ isHero: false }).where(and(eq(expressionPhotos.expressionId, expressionId), eq(expressionPhotos.isHero, true)));
    await tx.update(expressionPhotos).set({ isHero: true }).where(eq(expressionPhotos.id, photoId));
    await syncHero(tx, expressionId);
    return true;
  });
}

/** Whether any other record still names one of these paths. */
async function inUse(tx: Tx, paths: string[]): Promise<boolean> {
  if (paths.length === 0) return false;
  const named = (file: Parameters<typeof eq>[0], thumb: Parameters<typeof eq>[0]) =>
    or(...paths.flatMap((path) => [eq(file, path), eq(thumb, path)]));
  const checks = [
    tx.$count(expressionPhotos, named(expressionPhotos.filePath, expressionPhotos.thumbPath)),
    tx.$count(expressions, named(expressions.photoPath, expressions.photoThumbPath)),
    tx.$count(expressionReleases, named(expressionReleases.photoPath, expressionReleases.photoThumbPath)),
    tx.$count(bottleImages, named(bottleImages.filePath, bottleImages.thumbPath)),
  ];
  return (await Promise.all(checks)).some((count) => count > 0);
}

/**
 * Removes one photo. `orphan` is the file to delete from disk, or null when something else still names it: a caller
 * deletes a non-null `orphan` and never a file in use. When the hero goes, the next photo takes over. Null: not found.
 */
export async function removeLabelPhoto(
  ownerId: number,
  expressionId: number,
  photoId: number,
): Promise<{ removed: true; orphan: { filePath: string; thumbPath: string | null } | null } | null> {
  return db.transaction(async (tx) => {
    if (!(await lockLabel(tx, ownerId, expressionId))) return null;
    const [gone] = await tx
      .delete(expressionPhotos)
      .where(and(eq(expressionPhotos.id, photoId), eq(expressionPhotos.expressionId, expressionId)))
      .returning({ filePath: expressionPhotos.filePath, thumbPath: expressionPhotos.thumbPath, isHero: expressionPhotos.isHero });
    if (!gone) return null;
    if (gone.isHero) {
      const [next] = await tx
        .select({ id: expressionPhotos.id })
        .from(expressionPhotos)
        .where(eq(expressionPhotos.expressionId, expressionId))
        .orderBy(asc(expressionPhotos.sortOrder), asc(expressionPhotos.id))
        .limit(1);
      if (next) await tx.update(expressionPhotos).set({ isHero: true }).where(eq(expressionPhotos.id, next.id));
    }
    await syncHero(tx, expressionId);
    const paths = [gone.filePath, gone.thumbPath].filter((path): path is string => path !== null);
    return { removed: true as const, orphan: (await inUse(tx, paths)) ? null : { filePath: gone.filePath, thumbPath: gone.thumbPath } };
  });
}

