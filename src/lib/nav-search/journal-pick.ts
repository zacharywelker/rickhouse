import { searchLabels, words } from "@/lib/expressions/label-search";
import type { WheelId } from "@/lib/tasting-wheels";
import type { NavSearchData, OwnedBottle } from "./search";

export type PickBottle = { id: number; variant: string; fillPct: number; isOpen: boolean; dateOpened: string | null; thumbPath: string | null; thumbIsCutout: boolean | null };
export type PickLabel = { id: number; brand: string; name: string; categoryId: number; categoryName: string; categoryGroup: string; thumbPath: string | null; thumbIsCutout: boolean | null; bottles: PickBottle[] };
/** Photos by id: a bottle's own, else its release's, else its label's; and a label's own. `isCutout` is that photo's flag (null: not yet known). Absent means no photo. */
export type PickPhoto = { path: string; isCutout: boolean | null };
export type PickPhotos = { bottles: Map<number, PickPhoto>; labels: Map<number, PickPhoto> };
export type PickLabelWithWheel = PickLabel & { wheel: WheelId | null };

function toPick(doc: NavSearchData["labels"][number], owned: OwnedBottle[], variants: Map<number, string>, photos: PickPhotos): PickLabel {
  return {
    id: doc.id,
    brand: doc.brand,
    name: doc.name,
    categoryId: doc.categoryId,
    categoryName: doc.category,
    categoryGroup: doc.fieldGroup,
    thumbPath: photos.labels.get(doc.id)?.path ?? null,
    thumbIsCutout: photos.labels.get(doc.id)?.isCutout ?? null,
    bottles: owned.map((bottle) => ({
      id: bottle.id,
      variant: variants.get(bottle.id) ?? "Standard",
      fillPct: bottle.fillPct,
      isOpen: bottle.isOpen,
      dateOpened: bottle.dateOpened,
      thumbPath: photos.bottles.get(bottle.id)?.path ?? null,
      thumbIsCutout: photos.bottles.get(bottle.id)?.isCutout ?? null,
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

type LabelDoc = NavSearchData["labels"][number];

/** The (at most eight) labels a query finds, in search order: what the picker shows, and so what needs photos. */
export function journalPickHits(data: NavSearchData, query: string): LabelDoc[] {
  if (words(query).length === 0) return [];
  return searchLabels(data.labels, query, { limit: Number.POSITIVE_INFINITY }).hits
    .filter(({ group }) => group === "label")
    .slice(0, 8)
    .map(({ doc }) => doc);
}

/** The hits as picker rows, each with every owned bottle available for a pour. */
export function journalPickRows(data: NavSearchData, hits: LabelDoc[], variants: Map<number, string>, photos: PickPhotos): PickLabel[] {
  const ownedByLabel = ownedByLabelOf(data);
  return hits.map((doc) => toPick(doc, ownedByLabel.get(doc.id) ?? [], variants, photos));
}

/** Label matches in search order, each with every owned bottle available for a pour. */
export function journalPick(data: NavSearchData, query: string, variants: Map<number, string>, photos: PickPhotos): PickLabel[] {
  return journalPickRows(data, journalPickHits(data, query), variants, photos);
}

/** One label by id with its owned bottles, or null when it is not in the data (Pour another). */
export function journalPickById(data: NavSearchData, labelId: number, variants: Map<number, string>, photos: PickPhotos): PickLabel | null {
  const doc = data.labels.find((label) => label.id === labelId);
  return doc ? toPick(doc, ownedByLabelOf(data).get(labelId) ?? [], variants, photos) : null;
}
