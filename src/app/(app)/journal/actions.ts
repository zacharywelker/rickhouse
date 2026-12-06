"use server";

import { requireSession } from "@/lib/auth";
import { journalPick, type PickLabel } from "@/lib/nav-search/journal-pick";
import { loadBottleVariants } from "@/lib/nav-search/journal-pick-load";
import { loadNavSearchData } from "@/lib/nav-search/load";

/** Label and bottle choices for the signed-in account's journal. */
export async function journalPickAction(query: string): Promise<PickLabel[]> {
  const user = await requireSession();
  return journalPick(await loadNavSearchData(user.id), query.trim().slice(0, 100), await loadBottleVariants(user.id));
}
