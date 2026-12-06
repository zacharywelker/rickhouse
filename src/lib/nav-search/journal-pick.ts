import { searchLabels, words } from "@/lib/expressions/label-search";
import type { WheelId } from "@/lib/tasting-wheels";
import type { NavSearchData, OwnedBottle } from "./search";

export type PickBottle = { id: number; variant: string; fillPct: number; isOpen: boolean; dateOpened: string | null };
export type PickLabel = { id: number; brand: string; name: string; categoryId: number; categoryName: string; categoryGroup: string; bottles: PickBottle[] };
export type PickLabelWithWheel = PickLabel & { wheel: WheelId | null };

/** Label matches in search order, each with every owned bottle available for a pour. */
export function journalPick(data: NavSearchData, query: string, variants: Map<number, string>): PickLabel[] {
  if (words(query).length === 0) return [];

  const ownedByLabel = new Map<number, OwnedBottle[]>();
  for (const bottle of data.ownedBottles) {
    const owned = ownedByLabel.get(bottle.expressionId) ?? [];
    owned.push(bottle);
    ownedByLabel.set(bottle.expressionId, owned);
  }

  return searchLabels(data.labels, query, { limit: Number.POSITIVE_INFINITY }).hits
    .filter(({ group }) => group === "label")
    .slice(0, 8)
    .map(({ doc }) => ({
      id: doc.id,
      brand: doc.brand,
      name: doc.name,
      categoryId: doc.categoryId,
      categoryName: doc.category,
      categoryGroup: doc.fieldGroup,
      bottles: (ownedByLabel.get(doc.id) ?? []).map((bottle) => ({
        id: bottle.id,
        variant: variants.get(bottle.id) ?? "Standard",
        fillPct: bottle.fillPct,
        isOpen: bottle.isOpen,
        dateOpened: bottle.dateOpened,
      })),
    }));
}
