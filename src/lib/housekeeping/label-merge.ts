import "server-only";
import { and, count, eq, inArray } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  bottles,
  expressionColas,
  expressionDistilleries,
  expressionFinishes,
  expressionFinishMashbills,
  expressionIngredients,
  expressionMashbills,
  expressionNames,
  expressionReleases,
  categories,
  expressions,
  housekeepingDismissals,
  housekeepingMerges,
  tastingNotes,
} from "@/db/schema";
import { KEEPABLE_FACTS, mergeLabels, MergeError, type KeepableFact } from "@/lib/expressions/merge";
import type { Adoptable } from "./adoption";
import { factOptions, factSideOf } from "./label-facts";
import { clearDismissalsFor } from "./dismissals";
import { TTB_SCOPE } from "./ttb-queries";

type Move = { label: string; count: number };
const nonZero = (entries: Array<[string, number]>): Move[] => entries.filter(([, n]) => n > 0).map(([label, n]) => ({ label, count: n }));

/** The facts the owner chose to keep from the removed label, limited to the ones a merge can carry. */
export const keepOf = (adopt: readonly string[]): KeepableFact[] => KEEPABLE_FACTS.filter((fact) => adopt.includes(fact));

async function countWhere(table: PgTable, column: PgColumn, id: number): Promise<number> {
  const [row] = await db.select({ n: count() }).from(table).where(eq(column, id));
  return row?.n ?? 0;
}

/** What merging the removed label into the survivor moves, and what it leaves behind. Changes nothing. `null`: one is gone. */
export async function previewLabelMerge(
  ownerId: number,
  survivorId: number,
  removedId: number,
): Promise<{ moves: Move[]; dropped: Move[]; adoptable: Adoptable[] } | null> {
  const found = await db
    .select({ id: expressions.id, name: expressions.name, row: expressions, category: categories.name })
    .from(expressions)
    .innerJoin(categories, eq(expressions.categoryId, categories.id))
    .where(and(inArray(expressions.id, [survivorId, removedId]), eq(expressions.ownerId, ownerId)));
  if (found.length !== 2) return null;
  const survivor = found.find((row) => row.id === survivorId)!;
  const removed = found.find((row) => row.id === removedId)!;
  // The removed label's own name becomes an older name of the survivor unless it is already the survivor's name.
  const ownName = survivor.name.toLowerCase() === removed.name.toLowerCase() ? 0 : 1;
  // Only what `mergeLabels` really moves: a name, vintage or approval the survivor already has is reused or dropped.
  const survivorNames = new Set((await db.select({ name: expressionNames.name }).from(expressionNames).where(eq(expressionNames.expressionId, survivorId))).map((row) => row.name.toLowerCase()));
  const removedNames = await db.select({ name: expressionNames.name }).from(expressionNames).where(eq(expressionNames.expressionId, removedId));
  const carriesOwnName = ownName === 1 && !survivorNames.has(removed.name.toLowerCase());
  const namesMoved = removedNames.filter((row) => !survivorNames.has(row.name.toLowerCase())).length + (carriesOwnName ? 1 : 0);
  const survivorReleases = new Set((await db.select({ name: expressionReleases.name }).from(expressionReleases).where(eq(expressionReleases.expressionId, survivorId))).map((row) => row.name.toLowerCase()));
  const releasesMoved = (await db.select({ name: expressionReleases.name }).from(expressionReleases).where(eq(expressionReleases.expressionId, removedId))).filter((row) => !survivorReleases.has(row.name.toLowerCase())).length;
  const survivorTtb = new Set((await db.select({ id: expressionColas.ttbId }).from(expressionColas).where(eq(expressionColas.expressionId, survivorId))).map((row) => row.id));
  const approvalsMoved = (await db.select({ id: expressionColas.ttbId }).from(expressionColas).where(eq(expressionColas.expressionId, removedId))).filter((row) => !survivorTtb.has(row.id)).length;
  const [bottleCount] = await db.select({ n: count() }).from(bottles).where(and(eq(bottles.expressionId, removedId), eq(bottles.ownerId, ownerId)));
  const [tastingCount] = await db
    .select({ n: count() })
    .from(tastingNotes)
    .where(and(eq(tastingNotes.expressionId, removedId), eq(tastingNotes.ownerId, ownerId)));
  // The facts the removed label has that the survivor does not agree with: gaps ticked, conflicts left unticked.
  const adoptable: Adoptable[] = factOptions(factSideOf(survivor.row, survivor.category), factSideOf(removed.row, removed.category)).map((option) => ({
    field: option.fact,
    label: option.label,
    value: removed.row[option.fact],
    display: option.other ?? "",
    current: option.survivor,
    defaultOn: option.takeByDefault,
  }));
  return {
    adoptable,
    moves: nonZero([
      ["bottles", bottleCount?.n ?? 0],
      ["tastings", tastingCount?.n ?? 0],
      ["older names", namesMoved],
      ["vintages", releasesMoved],
      ["approvals", approvalsMoved],
    ]),
    // `mergeLabels` deletes these with the removed label; the card says so rather than losing them silently.
    dropped: nonZero([
      ["distilleries", await countWhere(expressionDistilleries, expressionDistilleries.expressionId, removedId)],
      ["mashbills", await countWhere(expressionMashbills, expressionMashbills.expressionId, removedId)],
      ["finishes", await countWhere(expressionFinishes, expressionFinishes.expressionId, removedId)],
      ["ingredients", await countWhere(expressionIngredients, expressionIngredients.expressionId, removedId)],
      ["finish pairings", await countWhere(expressionFinishMashbills, expressionFinishMashbills.expressionId, removedId)],
    ]),
  };
}

/**
 * Merges the removed label into the survivor with `mergeLabels`, and in the same transaction forgets the pairs and the
 * "Not on TTB" mark that mentioned the removed label and records the merge. Throws `MergeError` for "same" and "gone".
 */
export async function mergeLabelPair(ownerId: number, survivorId: number, removedId: number, adopt: readonly string[]) {
  let summary: { survivorName: string; removedName: string; moves: Move[]; adopted: string[] } | null = null;
  await mergeLabels(ownerId, removedId, survivorId, keepOf(adopt), {
    onlyFilled: true,
    withCompanions: true,
    inside: async (tx, done) => {
      await clearDismissalsFor(tx, ownerId, "labels", removedId);
      await tx
        .delete(housekeepingDismissals)
        .where(and(eq(housekeepingDismissals.ownerId, ownerId), eq(housekeepingDismissals.scope, TTB_SCOPE), eq(housekeepingDismissals.key, String(removedId))));
      const moves = nonZero([
        ["bottles", done.bottles],
        ["tastings", done.tastings],
        ["older names", done.names],
        ["vintages", done.releases],
        ["approvals", done.approvals],
      ]);
      summary = { survivorName: done.targetName, removedName: done.sourceName, moves, adopted: done.kept };
      await tx.insert(housekeepingMerges).values({
        ownerId,
        kind: "labels",
        survivorId,
        survivorName: done.targetName,
        removedId,
        removedName: done.sourceName,
        moved: moves,
        adopted: done.kept,
      });
    },
  });
  return summary!;
}

export { MergeError };
