import type { PhotoRef } from "@/lib/bottles/photo-layout";

export type SlotSource =
  | { kind: "file"; file: File }
  | { kind: "staged"; token: string; url: string }
  /** A photo the chosen label already has, shown for this bottle and never uploaded; it can be hidden for the bottle, not removed. */
  | { kind: "label"; photoId: number };
export type SlotAttach = "label" | "bottle";
/** hero: the person asked for this photo to be the hero of its side (label or bottle). Never set by default. */
export type SlotPhoto = { id: string; source: SlotSource; previewUrl: string; attach: SlotAttach; hero?: boolean; hidden?: boolean };

/** Whether the photo belongs to the chosen label already (it was not added on this page). */
export const isInherited = (photo: SlotPhoto): boolean => photo.source.kind === "label";

/** The slot's photos that are shown: the hidden ones are listed apart. */
export const visiblePhotos = (list: readonly SlotPhoto[]): SlotPhoto[] => list.filter((photo) => !photo.hidden).map((photo) => ({ ...photo }));

/** The chosen label's gallery (hero first) as slot photos, all tagged label. */
export function inheritedPhotos(photos: readonly { id: number; filePath: string; thumbPath: string | null }[]): SlotPhoto[] {
  return photos.map((photo) => ({
    id: `label-${photo.id}`,
    source: { kind: "label", photoId: photo.id },
    previewUrl: `/api/images/${photo.thumbPath ?? photo.filePath}`,
    attach: "label",
  }));
}
/** newLabel: the page is creating a new label (true) or adding a bottle of an existing one (false). */
export type SlotContext = { newLabel: boolean };

/** A copy of the photo with no hero flag (the key is removed, not set to false). */
function unheroed(photo: SlotPhoto): SlotPhoto {
  const copy = { ...photo };
  delete copy.hero;
  return copy;
}

/**
 * Adds a photo: label on a new label, bottle on an existing one. On an existing label it goes before the label's own photos, so the
 * slot shows the order the bottle will have (its own photos first, then the label's).
 */
export function addPhoto(list: readonly SlotPhoto[], photo: Omit<SlotPhoto, "attach">, ctx: SlotContext): SlotPhoto[] {
  const attach: SlotAttach = ctx.newLabel ? "label" : "bottle";
  const copy = list.map((item) => ({ ...item }));
  const at = ctx.newLabel ? -1 : copy.findIndex(isInherited);
  if (at === -1) copy.push({ ...photo, attach });
  else copy.splice(at, 0, { ...photo, attach });
  return copy;
}

/** Changes only the selected photo's attachment. A hero belongs to a side, so its hero flag is cleared. */
export function setAttach(list: readonly SlotPhoto[], id: string, attach: SlotAttach): SlotPhoto[] {
  // A photo the label already has stays the label's.
  return list.map((item) => (item.id === id && !isInherited(item) ? { ...unheroed(item), attach } : { ...item }));
}

/**
 * Makes the selected photo the hero of its side: flagged hero, moved first, its tag unchanged.
 * Other photos with the same tag lose their hero flag; photos on the other side keep theirs.
 */
export function makeHero(list: readonly SlotPhoto[], id: string): SlotPhoto[] {
  const index = list.findIndex((item) => item.id === id);
  if (index === -1) return list.map((item) => ({ ...item }));
  if (isInherited(list[index]!)) {
    // The label's own photo: it is placed first for this bottle. It is not the label's hero (that is already stored).
    const moved = list.map((item) => ({ ...item }));
    moved.unshift(...moved.splice(index, 1));
    return moved;
  }
  const side = list[index]!.attach;
  const result = list.map((item) => {
    if (item.id === id) return { ...item, hero: true };
    return item.attach === side ? unheroed(item) : { ...item };
  });
  result.unshift(...result.splice(index, 1));
  return result;
}

/** Whether makeHero would change anything: the photo is not first, or it is not flagged hero. */
export function heroWouldChange(list: readonly SlotPhoto[], id: string): boolean {
  const index = list.findIndex((item) => item.id === id);
  if (index === -1) return false;
  if (isInherited(list[index]!)) return index !== 0;
  return index !== 0 || list[index]!.hero !== true;
}

/** Hides one of the label's photos for this bottle. A photo added on this page is removed, never hidden. */
export function hidePhoto(list: readonly SlotPhoto[], id: string): SlotPhoto[] {
  return list.map((item) => (item.id === id && isInherited(item) ? { ...unheroed(item), hidden: true } : { ...item }));
}

/** Shows a hidden photo again, last. */
export function showPhoto(list: readonly SlotPhoto[], id: string): SlotPhoto[] {
  const index = list.findIndex((item) => item.id === id && item.hidden === true);
  const copy = list.map((item) => ({ ...item }));
  if (index === -1) return copy;
  const [shown] = copy.splice(index, 1);
  delete shown!.hidden;
  copy.push(shown!);
  return copy;
}

/** Removes the selected photo without promoting another label photo. */
export function removePhoto(list: readonly SlotPhoto[], id: string): SlotPhoto[] {
  // A photo the label already has cannot be removed here, only hidden.
  return list.filter((item) => item.id !== id || isInherited(item)).map((item) => ({ ...item }));
}

/** Every label-tagged photo, in list order. */
export function labelPhotos(list: readonly SlotPhoto[]): SlotPhoto[] {
  // Added on this page and tagged for the label: the photos the label does not have yet.
  return list.filter((item) => item.attach === "label" && !isInherited(item)).map((item) => ({ ...item }));
}

/** Selects bottle photos in their current list order. */
export function bottlePhotos(list: readonly SlotPhoto[]): SlotPhoto[] {
  return list.filter((item) => item.attach === "bottle").map((item) => ({ ...item }));
}

/** What to save for the new bottle's photo order and hidden label photos. */
export type SlotLayout = { order: PhotoRef[]; hidden: number[] };

/**
 * The layout to save for a new bottle on an existing label, or null when the person changed nothing (so the bottle keeps the default
 * order: its own photos, then the label's). `imageIds` are the ids the images route gave the bottle's new photos, in the order they
 * were posted; `inheritedOrder` are the label's photo ids as the page first listed them. Photos added for the label are not placed:
 * they are the label's, and follow the placed ones.
 */
export function layoutFor(list: readonly SlotPhoto[], imageIds: readonly number[], inheritedOrder: readonly number[]): SlotLayout | null {
  const order: PhotoRef[] = [];
  const hidden: number[] = [];
  let nextNew = 0;
  for (const photo of list) {
    if (photo.source.kind === "label") {
      if (photo.hidden) hidden.push(photo.source.photoId);
      else order.push({ kind: "label", id: photo.source.photoId });
    } else if (photo.attach === "bottle") {
      const id = imageIds[nextNew++];
      if (id !== undefined) order.push({ kind: "own", id });
    }
  }
  const inherited = new Set(hidden);
  const byDefault: PhotoRef[] = [
    ...order.filter((ref) => ref.kind === "own"),
    ...inheritedOrder.filter((id) => !inherited.has(id)).map((id): PhotoRef => ({ kind: "label", id })),
  ];
  const same = order.length === byDefault.length && order.every((ref, index) => ref.kind === byDefault[index]!.kind && ref.id === byDefault[index]!.id);
  return hidden.length === 0 && same ? null : { order, hidden };
}
