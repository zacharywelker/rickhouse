import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { bottles, expressionColas, expressionNames, expressionPhotos, expressionReleases, expressions } from "@/db/schema";
import { colaFilesForCola, deleteColaFiles } from "@/lib/cola/store";
import { syncHero } from "@/lib/expressions/label-photos";
import { deleteStoredPhotos, type StoredPhoto } from "@/lib/releases-store";

/**
 * Merging one label into another (spec 2026-10-08-edit-facts-design.md, section 4):
 * the first label's bottles, tastings, older names, releases and approvals move to
 * the second, the second keeps its own facts unless `keepMine` says otherwise, and
 * the first is removed. One transaction, and not undoable.
 */

/** The facts the removed label may carry over. The rest are always the surviving label's. */
export const KEEPABLE_FACTS = ["categoryId", "proof", "ageYears", "ageStatement", "sizeMl", "msrp", "upc"] as const;
export type KeepableFact = (typeof KEEPABLE_FACTS)[number];

/** `same`: a label cannot merge into itself. `gone`: one of them is not the caller's, or does not exist. */
export class MergeError extends Error {
  constructor(readonly code: "same" | "gone") {
    super(code);
  }
}

/** What moved, for callers that record the merge. `names` counts the removed label's own name when it was carried over. */
export type MergeResult = { intoId: number; bottles: number; tastings: number; names: number; releases: number; approvals: number; kept: KeepableFact[] };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type MergeOptions = {
  /** Runs inside the merge's transaction, after the rows are moved: a failure here rolls the whole merge back. */
  inside?: (tx: Tx, done: MergeResult & { sourceName: string; targetName: string }) => Promise<void>;
  /** Carries a kept fact over only when the removed label has a value for it, so a stale choice cannot blank the survivor's. */
  onlyFilled?: boolean;
  /** Keeping the age takes the fields that describe it with it (months, days, whether it was entered or derived). */
  withCompanions?: boolean;
};

export async function mergeLabels(
  ownerId: number,
  sourceId: number,
  intoId: number,
  keepMine: KeepableFact[],
  options: MergeOptions = {},
): Promise<MergeResult> {
  if (sourceId === intoId) throw new MergeError("same");

  // Files are removed only once the rows are gone for good.
  const orphans = { releasePhotos: [] as StoredPhoto[], colaFiles: [] as Awaited<ReturnType<typeof colaFilesForCola>> };

  const result = await db.transaction(async (tx) => {
    // Locked in id order, so two merges touching the same pair cannot wait on each other.
    const locked = await tx
      .select()
      .from(expressions)
      .where(and(inArray(expressions.id, [sourceId, intoId]), eq(expressions.ownerId, ownerId)))
      .orderBy(asc(expressions.id))
      .for("update");
    const source = locked.find((row) => row.id === sourceId);
    const target = locked.find((row) => row.id === intoId);
    if (!source || !target) throw new MergeError("gone");

    // Facts: the surviving label's, except those the caller chose to keep from the other.
    const facts: Partial<typeof expressions.$inferInsert> = {};
    const kept: KeepableFact[] = [];
    for (const key of keepMine) {
      const value = source[key];
      const filled = (v: unknown) => !(v === null || v === undefined || (typeof v === "string" && v.trim() === ""));
      // An age counts as given when any of years, months or days is (an agave age may be months only).
      const given = key === "ageYears" ? [source.ageYears, source.ageMonths, source.ageDays].some(filled) : filled(value);
      if (options.onlyFilled && !given) continue;
      Object.assign(facts, { [key]: value });
      kept.push(key);
    }
    if (options.withCompanions && kept.includes("ageYears")) {
      Object.assign(facts, { ageMonths: source.ageMonths, ageDays: source.ageDays, ageYearsSource: source.ageYearsSource });
    }
    if (Object.keys(facts).length > 0) await tx.update(expressions).set(facts).where(eq(expressions.id, intoId));

    // The photos: every one of the other label's joins the survivor's gallery, after its own. The survivor's hero stays the
    // hero; the other's is the hero only when the survivor had none. Nothing is deleted, so no file is orphaned.
    const [ownPhotos] = await tx
      .select({ next: sql<number>`coalesce(max(${expressionPhotos.sortOrder}), -1)::int + 1`, hasHero: sql<boolean>`coalesce(bool_or(${expressionPhotos.isHero}), false)` })
      .from(expressionPhotos)
      .where(eq(expressionPhotos.expressionId, intoId));
    await tx
      .update(expressionPhotos)
      .set({
        expressionId: intoId,
        sortOrder: sql`${expressionPhotos.sortOrder} + ${ownPhotos?.next ?? 0}`,
        isHero: ownPhotos?.hasHero ? false : sql`${expressionPhotos.isHero}`,
      })
      .where(eq(expressionPhotos.expressionId, sourceId));
    await syncHero(tx, intoId);

    // Older names. A name the survivor already has is reused, and the bottles that pointed at the other's are re-pointed.
    const targetNames = await tx.select().from(expressionNames).where(eq(expressionNames.expressionId, intoId));
    const nameIds = new Map(targetNames.map((row) => [row.name.toLowerCase(), row.id]));
    let namesMoved = 0;
    let namePosition = targetNames.reduce((next, row) => Math.max(next, row.position + 1), 0);
    const sourceNames = await tx
      .select()
      .from(expressionNames)
      .where(eq(expressionNames.expressionId, sourceId))
      .orderBy(asc(expressionNames.position));
    for (const name of sourceNames) {
      const same = nameIds.get(name.name.toLowerCase());
      if (same !== undefined) {
        await tx
          .update(bottles)
          .set({ expressionNameId: same })
          .where(and(eq(bottles.expressionId, sourceId), eq(bottles.expressionNameId, name.id)));
      } else {
        await tx.update(expressionNames).set({ expressionId: intoId, position: namePosition++ }).where(eq(expressionNames.id, name.id));
        namesMoved += 1;
        nameIds.set(name.name.toLowerCase(), name.id);
      }
    }
    // The removed label's own name becomes an older name of the survivor, so its bottles still read as what they were bought as.
    if (source.name.toLowerCase() !== target.name.toLowerCase()) {
      let carried = nameIds.get(source.name.toLowerCase());
      if (carried === undefined) {
        const [row] = await tx
          .insert(expressionNames)
          .values({ expressionId: intoId, name: source.name, position: namePosition++ })
          .returning({ id: expressionNames.id });
        carried = row!.id;
        namesMoved += 1;
      }
      await tx
        .update(bottles)
        .set({ expressionNameId: carried })
        .where(and(eq(bottles.expressionId, sourceId), isNull(bottles.expressionNameId)));
    }

    // Releases. A name the survivor already has wins; the other's photo goes with it.
    const targetReleases = await tx.select().from(expressionReleases).where(eq(expressionReleases.expressionId, intoId));
    const releaseIds = new Map(targetReleases.map((row) => [row.name.toLowerCase(), row.id]));
    let releasesMoved = 0;
    let releasePosition = targetReleases.reduce((next, row) => Math.max(next, row.position + 1), 0);
    const sourceReleases = await tx
      .select()
      .from(expressionReleases)
      .where(eq(expressionReleases.expressionId, sourceId))
      .orderBy(asc(expressionReleases.position));
    for (const release of sourceReleases) {
      const same = releaseIds.get(release.name.toLowerCase());
      if (same === undefined) {
        await tx
          .update(expressionReleases)
          .set({ expressionId: intoId, position: releasePosition++ })
          .where(eq(expressionReleases.id, release.id));
        releasesMoved += 1;
        continue;
      }
      await tx
        .update(bottles)
        .set({ releaseId: same })
        .where(and(eq(bottles.expressionId, sourceId), eq(bottles.releaseId, release.id)));
      if (release.photoPath) orphans.releasePhotos.push({ filePath: release.photoPath, thumbPath: release.photoThumbPath });
      await tx.delete(expressionReleases).where(eq(expressionReleases.id, release.id));
    }

    // Approvals. One the survivor already has is dropped, with its files.
    const targetColas = await tx.select({ ttbId: expressionColas.ttbId }).from(expressionColas).where(eq(expressionColas.expressionId, intoId));
    const haveTtb = new Set(targetColas.map((row) => row.ttbId));
    let colasMoved = 0;
    let colaPosition = targetColas.length;
    const sourceColas = await tx
      .select({ id: expressionColas.id, ttbId: expressionColas.ttbId })
      .from(expressionColas)
      .where(eq(expressionColas.expressionId, sourceId))
      .orderBy(asc(expressionColas.position));
    for (const cola of sourceColas) {
      if (haveTtb.has(cola.ttbId)) {
        orphans.colaFiles.push(...(await colaFilesForCola(cola.id)));
        await tx.delete(expressionColas).where(eq(expressionColas.id, cola.id));
      } else {
        await tx.update(expressionColas).set({ expressionId: intoId, position: colaPosition++ }).where(eq(expressionColas.id, cola.id));
        colasMoved += 1;
      }
    }

    // Bottles, tastings and tournament entries in ONE statement: a tasting or an entry points at its bottle
    // and label together (tasting_notes_bottle_expression_fk and tournament_entries_bottle_fk, no ON UPDATE
    // CASCADE), so moving the bottles alone would break those keys. Checked at the end of the statement,
    // the moves together satisfy them.
    const [moved] = await tx.execute<{ bottles: number; tastings: number }>(sql`
      WITH b AS (
        UPDATE bottles SET expression_id = ${intoId}
        WHERE expression_id = ${sourceId} AND owner_id = ${ownerId} RETURNING id
      ), t AS (
        UPDATE tasting_notes SET expression_id = ${intoId}
        WHERE expression_id = ${sourceId} AND owner_id = ${ownerId} RETURNING id
      ), te AS (
        UPDATE tournament_entries SET expression_id = ${intoId}
        WHERE expression_id = ${sourceId} AND owner_id = ${ownerId} RETURNING id
      )
      SELECT (SELECT count(*) FROM b)::int AS bottles, (SELECT count(*) FROM t)::int AS tastings
    `);

    // What is left (its distillery, mashbill and finish lists) goes with it.
    await tx.delete(expressions).where(and(eq(expressions.id, sourceId), eq(expressions.ownerId, ownerId)));

    const done = {
      intoId,
      bottles: moved?.bottles ?? 0,
      tastings: moved?.tastings ?? 0,
      names: namesMoved,
      releases: releasesMoved,
      approvals: colasMoved,
      kept,
    };
    await options.inside?.(tx, { ...done, sourceName: source.name, targetName: target.name });
    return done;
  });

  await deleteStoredPhotos(orphans.releasePhotos).catch(() => {});
  await deleteColaFiles(orphans.colaFiles);
  return result;
}
