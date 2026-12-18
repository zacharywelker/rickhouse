import type { BottlePhoto, PhotoRef } from "@/lib/bottles/photo-layout";

export type SlotSource =
  | { kind: "file"; file: File }
  | { kind: "staged"; token: string; url: string }
  | { kind: "label"; photoId: number }
  | { kind: "bottleImage"; imageId: number };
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

export function storedSlotPhotos(
  label: { id: number; filePath: string; thumbPath: string | null }[],
  own: { id: number; filePath: string; thumbPath: string | null }[],
): SlotPhoto[] {
  const bottleImages = own.map((photo): SlotPhoto => ({
    id: `bottle-${photo.id}`,
    source: { kind: "bottleImage", imageId: photo.id },
    previewUrl: `/api/images/${photo.thumbPath ?? photo.filePath}`,
    attach: "bottle",
  }));
  return [...bottleImages, ...inheritedPhotos(label)];
}

/**
 * A stored bottle's photos as the slot starts from them, in the bottle's saved order (what `bottlePhotosFor` reads): its own
 * photos and its label's as they are shown, then the label photos it hides, tagged hidden. A vintage's photo is not the slot's.
 * An edit that changes nothing then plans nothing.
 */
export function savedSlotPhotos(shown: readonly BottlePhoto[], hidden: readonly BottlePhoto[]): SlotPhoto[] {
  const slot = (photo: BottlePhoto): SlotPhoto[] => {
    const previewUrl = `/api/images/${photo.thumbPath ?? photo.filePath}`;
    if (photo.ref.kind === "own") return [{ id: `bottle-${photo.ref.id}`, source: { kind: "bottleImage", imageId: photo.ref.id }, previewUrl, attach: "bottle" }];
    if (photo.ref.kind === "label") return [{ id: `label-${photo.ref.id}`, source: { kind: "label", photoId: photo.ref.id }, previewUrl, attach: "label" }];
    return [];
  };
  return [...shown.flatMap(slot), ...hidden.flatMap(slot).map((photo) => ({ ...photo, hidden: true }))];
}

/**
 * The bottle's vintage photo is not in the slot (nothing can be done to it there), but a saved layout is written whole, so an edit
 * that changes the layout carries it through: where it stood among the shown photos, or hidden. Null: the bottle has none in its layout.
 */
export type VintageCarry = { id: number; position: number; hidden: boolean };

export function vintageCarry(shown: readonly BottlePhoto[], hidden: readonly BottlePhoto[]): VintageCarry | null {
  const at = shown.findIndex((photo) => photo.ref.kind === "vintage");
  if (at !== -1) return { id: shown[at]!.ref.id, position: at, hidden: false };
  const away = hidden.find((photo) => photo.ref.kind === "vintage");
  return away ? { id: away.ref.id, position: 0, hidden: true } : null;
}

export type SlotContext = {
  newLabel: boolean;
  editing?: boolean;
  bottleOpen?: boolean;
  /** Editing: the bottle already has layout rows. A photo the layout does not name then comes after every placed one (not after the own photos). */
  savedLayout?: boolean;
};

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
export function setAttach(list: readonly SlotPhoto[], id: string, attach: SlotAttach, ctx?: SlotContext): SlotPhoto[] {
  return list.map((item) => {
    if (item.id !== id || (!ctx?.editing && (isInherited(item) || item.source.kind === "bottleImage"))) return { ...item };
    return { ...unheroed(item), attach };
  });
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
export function removePhoto(list: readonly SlotPhoto[], id: string, ctx?: SlotContext): SlotPhoto[] {
  return list.filter((item) => item.id !== id || (!ctx?.editing && (isInherited(item) || item.source.kind === "bottleImage")))
    .map((item) => ({ ...item }));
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
 * they are the label's, and follow the placed ones. Editing supplies the prior layout of the retained photos.
 */
export function layoutFor(
  list: readonly SlotPhoto[], imageIds: readonly number[], inheritedOrder: readonly number[], previous?: SlotLayout,
  /** A photo with no image id yet (by slot id) and the placeholder id it stands under in the layout. */
  placeholders?: ReadonlyMap<string, PhotoRef>,
): SlotLayout | null {
  const order: PhotoRef[] = [];
  const hidden: number[] = [];
  let nextNew = 0;
  for (const photo of list) {
    const stand = placeholders?.get(photo.id);
    if (stand !== undefined) {
      order.push(stand);
    } else if (photo.source.kind === "label") {
      if (photo.hidden) hidden.push(photo.source.photoId);
      else order.push({ kind: "label", id: photo.source.photoId });
    } else if (photo.source.kind === "bottleImage") {
      order.push({ kind: "own", id: photo.source.imageId });
    } else if (photo.attach === "bottle") {
      const id = imageIds[nextNew++];
      if (id !== undefined) order.push({ kind: "own", id });
    }
  }
  const hiddenIds = new Set(hidden);
  const baseline = previous?.order ?? [
    ...order.filter((ref) => ref.kind === "own"),
    ...inheritedOrder.filter((id) => !hiddenIds.has(id)).map((id): PhotoRef => ({ kind: "label", id })),
    // A photo just added for the label comes after the label's own.
    ...[...(placeholders?.values() ?? [])].filter((ref) => ref.kind === "label"),
  ];
  const previousHidden = previous?.hidden ?? [];
  const sameOrder = order.length === baseline.length && order.every((ref, index) => ref.kind === baseline[index]!.kind && ref.id === baseline[index]!.id);
  const sameHidden = hidden.length === previousHidden.length && previousHidden.every((id) => hiddenIds.has(id));
  return sameOrder && sameHidden ? null : { order, hidden };
}

export type PhotoPlan = {
  uploadToLabel: SlotPhoto[];
  uploadToBottle: SlotPhoto[];
  removeLabelPhotoIds: number[];
  deleteBottleImageIds: number[];
  labelToBottle: number[];
  bottleToLabel: number[];
  labelHeroId: number | null;
  layout: SlotLayout | null;
};

export function planPhotoSave(original: SlotPhoto[], current: SlotPhoto[], ctx: SlotContext): PhotoPlan {
  const plan: PhotoPlan = {
    uploadToLabel: [], uploadToBottle: [], removeLabelPhotoIds: [], deleteBottleImageIds: [],
    labelToBottle: [], bottleToLabel: [], labelHeroId: null, layout: null,
  };
  for (const item of current) {
    if (item.source.kind === "file" || item.source.kind === "staged") {
      const uploads = item.attach === "label" ? plan.uploadToLabel : plan.uploadToBottle;
      uploads.push({ ...item });
    }
  }
  // A hero flag belongs to the final order. With a bottle on the page (open, or being added to an existing label) Set as hero orders that bottle's
  // photos and never changes the shared label's hero. Otherwise a new label photo is the hero only if it ends up the first of the label's.
  const bottleOnPage = ctx.bottleOpen || (!ctx.editing && !ctx.newLabel);
  const firstLabel = current.find((item) => item.attach === "label" && !item.hidden);
  plan.uploadToLabel = plan.uploadToLabel.map((item) => (item.hero && (bottleOnPage || item.id !== firstLabel?.id) ? { ...item, hero: undefined } : item));
  if (!ctx.editing) return plan;

  const currentById = new Map(current.map((item) => [item.id, item]));
  const retained = new Set<string>();
  for (const item of original) {
    const next = currentById.get(item.id);
    if (item.source.kind === "label") {
      if (!next) plan.removeLabelPhotoIds.push(item.source.photoId);
      else if (next.attach === "bottle") plan.labelToBottle.push(item.source.photoId);
      else retained.add(item.id);
    } else if (item.source.kind === "bottleImage") {
      if (!next) plan.deleteBottleImageIds.push(item.source.imageId);
      else if (next.attach === "label") plan.bottleToLabel.push(item.source.imageId);
      else retained.add(item.id);
    }
  }

  const previous = original.filter((item) => retained.has(item.id));
  if (ctx.bottleOpen) {
    // A transfer needs its destination ID before it can appear in a layout. A new photo has none yet either, so it stands in the layout as a
    // placeholder ref with a negative id: own refs -1, -2, ... for the photos moved in from the label and then the uploads for the bottle, and
    // label refs -1, -2, ... for the uploads for the label. applyPhotoPlan resolves them to the ids it was given. Unplaced, a new own photo
    // comes after the stored own photos (after every placed photo with a saved layout) and a new label photo after the label's.
    const empty: SlotLayout = { order: [], hidden: [] };
    const stored = layoutFor(previous, [], [], empty) ?? empty;
    const standIn = new Map<string, PhotoRef>();
    const own = (): PhotoRef => ({ kind: "own", id: -(standIn.size + 1) });
    for (const item of original) if (item.source.kind === "label" && plan.labelToBottle.includes(item.source.photoId)) standIn.set(item.id, own());
    for (const item of plan.uploadToBottle) standIn.set(item.id, own());
    const freshOwn = [...standIn.values()];
    // Label photos made on save, numbered in the order applyPhotoPlan makes them: bottle photos sent To label, then the uploads for the label.
    const label = (): PhotoRef => ({ kind: "label", id: -(freshLabel.length + 1) });
    const freshLabel: PhotoRef[] = [];
    for (const item of original) if (item.source.kind === "bottleImage" && plan.bottleToLabel.includes(item.source.imageId)) { const ref = label(); standIn.set(item.id, ref); freshLabel.push(ref); }
    for (const item of plan.uploadToLabel) { const ref = label(); standIn.set(item.id, ref); freshLabel.push(ref); }
    const at = ctx.savedLayout ? stored.order.length : stored.order.map((ref) => ref.kind).lastIndexOf("own") + 1;
    const baseline: SlotLayout = { order: [...stored.order.slice(0, at), ...freshOwn, ...stored.order.slice(at), ...freshLabel], hidden: stored.hidden };
    plan.layout = layoutFor(current.filter((item) => retained.has(item.id) || standIn.has(item.id)), [], [], baseline, standIn);
  } else {
    const previousHero = previous.find((item) => item.source.kind === "label" && !item.hidden);
    const nextHero = current.find((item) => item.attach === "label" && !item.hidden);
    if (nextHero?.source.kind === "label" && nextHero.id !== previousHero?.id) {
      plan.labelHeroId = nextHero.source.photoId;
    }
  }
  return plan;
}
