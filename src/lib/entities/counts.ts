import { DEFAULT_FILTERS, type BottleFilters } from "@/lib/bottles/filters";

/**
 * The bottle filter that defines "the bottles of this record", per resource. The entity pages build their preset from it too, so a
 * list's Bottles count and its page's figure cannot be wired to different filters.
 */
export const COUNT_FILTER_KEY = {
  companies: "companyIds",
  brands: "brandIds",
  distilleries: "distilleryIds",
  mashbills: "mashbillIds",
  finishes: "finishIds",
  ingredients: "ingredientIds",
  stores: "storeIds",
  cooperages: "cooperageIds",
} as const satisfies Record<string, keyof BottleFilters>;

/** How many per-row counts run at once. */
const COUNT_BATCH = 4;

export type CountedResource = keyof typeof COUNT_FILTER_KEY;

export function isCountedResource(key: string): key is CountedResource {
  return Object.prototype.hasOwnProperty.call(COUNT_FILTER_KEY, key);
}

export async function entityBottleCounts(resource: CountedResource, ids: number[], ownerId: number): Promise<Map<number, number>> {
  const { summariseBottles } = await import("@/lib/bottles/grid");
  // ponytail: one view scan per row; replace with one grouped query if a list passes a few hundred rows.
  // Run them in small batches so a long list cannot hold every connection of the pool (max 10, src/db/index.ts).
  const counts = new Map<number, number>();
  for (let start = 0; start < ids.length; start += COUNT_BATCH) {
    const batch = await Promise.all(ids.slice(start, start + COUNT_BATCH).map(async (id) => {
      const summary = await summariseBottles({ ...DEFAULT_FILTERS, [COUNT_FILTER_KEY[resource]]: [id] }, ownerId);
      return [id, summary.count] as const;
    }));
    for (const [id, count] of batch) counts.set(id, count);
  }
  return counts;
}
