import { searchLabels, words } from "@/lib/expressions/label-search";
import type { WheelId } from "@/lib/tasting-wheels";
import type { NavSearchData, OwnedBottle } from "./search";

export type PickBottle = { id: number; variant: string; fillPct: number; isOpen: boolean; dateOpened: string | null; thumbPath: string | null };
export type PickLabel = { id: number; brand: string; name: string; categoryId: number; categoryName: string; categoryGroup: string; thumbPath: string | null; bottles: PickBottle[] };
/** Photo paths by id: a bottle's own, else its release's, else its label's; and a label's own. Absent means no photo. */
export type PickPhotos = { bottles: Map<number, string>; labels: Map<number, string> };
export type PickLabelWithWheel = PickLabel & { wheel: WheelId | null };

function toPick(doc: NavSearchData["labels"][number], owned: OwnedBottle[], variants: Map<number, string>, photos: PickPhotos): PickLabel {
  return {
    id: doc.id,
    brand: doc.brand,
    name: doc.name,
    categoryId: doc.categoryId,
    categoryName: doc.category,
    categoryGroup: doc.fieldGroup,
    thumbPath: photos.labels.get(doc.id) ?? null,
    bottles: owned.map((bottle) => ({
      id: bottle.id,
      variant: variants.get(bottle.id) ?? "Standard",
      fillPct: bottle.fillPct,
      isOpen: bottle.isOpen,
      dateOpened: bottle.dateOpened,
      thumbPath: photos.bottles.get(bottle.id) ?? null,
    })),
  };
}

function ownedByLabelOf(data: NavSearchData): Map<number, OwnedBottle[]> {
  const ownedByLabel = new Map<number, OwnedBottle[]>();
  for (const bottle of data.ownedBottles) {
    const owned = ownedByLabel.get(bottle.expressionId) ?? [];
    owned.push(bottle);
    ownedByLabel.set(bottle.expressionId, owned);
  }
  return ownedByLabel;
}

/** Label matches in search order, each with every owned bottle available for a pour. */
export function journalPick(data: NavSearchData, query: string, variants: Map<number, string>, photos: PickPhotos): PickLabel[] {
  if (words(query).length === 0) return [];

  const ownedByLabel = ownedByLabelOf(data);
  return searchLabels(data.labels, query, { limit: Number.POSITIVE_INFINITY }).hits
    .filter(({ group }) => group === "label")
    .slice(0, 8)
    .map(({ doc }) => toPick(doc, ownedByLabel.get(doc.id) ?? [], variants, photos));
}

/** One label by id with its owned bottles, or null when it is not in the data (Pour another). */
export function journalPickById(data: NavSearchData, labelId: number, variants: Map<number, string>, photos: PickPhotos): PickLabel | null {
  const doc = data.labels.find((label) => label.id === labelId);
  return doc ? toPick(doc, ownedByLabelOf(data).get(labelId) ?? [], variants, photos) : null;
}
