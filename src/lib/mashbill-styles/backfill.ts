import { and, asc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { mashbillGrains, mashbills } from "../../db/schema";
import { styleColumns, type GrainShare } from "./rule";

/**
 * Recalculates the family and style of every mashbill nobody picked by hand, and writes only the rows that differ
 * (null counts as different). Running every start also repairs a recipe an older release edited after a rollback.
 * Returns how many rows changed.
 */
export async function backfillMashbillStyles(
  db: Pick<PostgresJsDatabase<Record<string, unknown>>, "transaction">,
): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: mashbills.id,
        isGeneric: mashbills.isGeneric,
        isPartial: mashbills.isPartial,
        styleFamily: mashbills.styleFamily,
        styleLevel: mashbills.styleLevel,
      })
      .from(mashbills)
      .where(eq(mashbills.stylePicked, false))
      // A save updates the mashbill row before replacing its grains, so once the rows are locked the grains read below are the same version.
      .for("update");
    const grainRows = await tx
      .select({ mashbillId: mashbillGrains.mashbillId, grain: mashbillGrains.grain, percent: mashbillGrains.percent })
      .from(mashbillGrains)
      .innerJoin(mashbills, eq(mashbills.id, mashbillGrains.mashbillId))
      .where(eq(mashbills.stylePicked, false))
      .orderBy(asc(mashbillGrains.mashbillId), asc(mashbillGrains.position));
    const grainsOf = new Map<number, GrainShare[]>();
    for (const { mashbillId, ...grain } of grainRows) {
      const list = grainsOf.get(mashbillId) ?? [];
      list.push(grain);
      grainsOf.set(mashbillId, list);
    }

    let changed = 0;
    for (const row of rows) {
      const next = styleColumns({ grains: grainsOf.get(row.id) ?? [], isPartial: row.isPartial, isGeneric: row.isGeneric, picked: null });
      if (next.styleFamily === row.styleFamily && next.styleLevel === row.styleLevel) continue;
      // stylePicked in the WHERE: a pick saved since the read is never overwritten.
      const updated = await tx
        .update(mashbills)
        .set({ styleFamily: next.styleFamily, styleLevel: next.styleLevel })
        .where(and(eq(mashbills.id, row.id), eq(mashbills.stylePicked, false)))
        .returning({ id: mashbills.id });
      changed += updated.length;
    }
    return changed;
  });
}
