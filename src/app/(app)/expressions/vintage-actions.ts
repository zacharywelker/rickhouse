"use server";

import { requireSession } from "@/lib/auth";
import { vintageRowsFor, type VintageRow } from "@/lib/expressions/list-vintages";

/** The vintage panel's rows, loaded when a pill is opened. A label that is not the signed-in account's has none. */
export async function loadVintagesAction(expressionId: number): Promise<{ rows: VintageRow[]; more: number }> {
  const user = await requireSession();
  if (!Number.isSafeInteger(expressionId)) return { rows: [], more: 0 };
  return vintageRowsFor(user.id, expressionId);
}
