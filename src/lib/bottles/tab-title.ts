export type TabBottle = {
  id: number;
  pickName: string | null;
  barrelNumber: string | null;
  batch: string | null;
  storeName: string | null;
  pricePaid: string | null;
};

export function bottleTabTitle(b: Pick<TabBottle, "id" | "pickName" | "barrelNumber" | "batch">): string {
  if (b.pickName) return b.pickName;
  if (b.barrelNumber) return `Barrel ${b.barrelNumber}`;
  if (b.batch) return `Batch ${b.batch}`;
  return `Bottle #${b.id}`;
}

export function bottleTabSub(b: Pick<TabBottle, "storeName" | "pricePaid">): string {
  const store = b.storeName?.split(",", 1)[0]?.trim();
  const price = b.pricePaid ? `$${b.pricePaid}` : "";
  return [store, price].filter(Boolean).join(" · ");
}
