import { asc, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { mashbillGrains, mashbills } from "../../db/schema";
import { styleColumns } from "./rule";

/** Calculates the family and style of every mashbill that has none yet. Returns how many it filled. */
export async function backfillMashbillStyles(
  db: Pick<PostgresJsDatabase<Record<string, unknown>>, "transaction">,
): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: mashbills.id, isGeneric: mashbills.isGeneric, isPartial: mashbills.isPartial })
      .from(mashbills)
      .where(isNull(mashbills.styleFamily));
    for (const row of rows) {
      const grains = await tx
        .select({ grain: mashbillGrains.grain, percent: mashbillGrains.percent })
        .from(mashbillGrains)
        .where(eq(mashbillGrains.mashbillId, row.id))
        .orderBy(asc(mashbillGrains.position));
      await tx
        .update(mashbills)
        .set(styleColumns({ grains, isPartial: row.isPartial, isGeneric: row.isGeneric, picked: null }))
        .where(eq(mashbills.id, row.id));
    }
    return rows.length;
  });
}
