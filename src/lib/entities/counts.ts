import { DEFAULT_FILTERS, type BottleFilters } from "@/lib/bottles/filters";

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

export type CountedResource = keyof typeof COUNT_FILTER_KEY;

export function isCountedResource(key: string): key is CountedResource {
  return Object.prototype.hasOwnProperty.call(COUNT_FILTER_KEY, key);
}

export async function entityBottleCounts(resource: CountedResource, ids: number[], ownerId: number): Promise<Map<number, number>> {
  const { summariseBottles } = await import("@/lib/bottles/grid");
  // ponytail: one query per row; batch into a grouped query if a list passes a few hundred rows
  return new Map(await Promise.all(ids.map(async (id) => {
    const summary = await summariseBottles({ ...DEFAULT_FILTERS, [COUNT_FILTER_KEY[resource]]: [id] }, ownerId);
    return [id, summary.count] as const;
  })));
}
