export type SlotSource =
  | { kind: "file"; file: File }
  | { kind: "staged"; token: string; url: string };
export type SlotAttach = "label" | "bottle";
/** hero: the person asked for this photo to be the hero of its side (label or bottle). Never set by default. */
export type SlotPhoto = { id: string; source: SlotSource; previewUrl: string; attach: SlotAttach; hero?: boolean };
/** newLabel: the page is creating a new label (true) or adding a bottle of an existing one (false). */
export type SlotContext = { newLabel: boolean };

/** A copy of the photo with no hero flag (the key is removed, not set to false). */
function unheroed(photo: SlotPhoto): SlotPhoto {
  const copy = { ...photo };
  delete copy.hero;
  return copy;
}

/** Appends a photo: label on a new label, bottle on an existing one. */
export function addPhoto(list: readonly SlotPhoto[], photo: Omit<SlotPhoto, "attach">, ctx: SlotContext): SlotPhoto[] {
  const attach: SlotAttach = ctx.newLabel ? "label" : "bottle";
  return [...list.map((item) => ({ ...item })), { ...photo, attach }];
}

/** Changes only the selected photo's attachment. A hero belongs to a side, so its hero flag is cleared. */
export function setAttach(list: readonly SlotPhoto[], id: string, attach: SlotAttach): SlotPhoto[] {
  return list.map((item) => (item.id === id ? { ...unheroed(item), attach } : { ...item }));
}

/**
 * Makes the selected photo the hero of its side: flagged hero, moved first, its tag unchanged.
 * Other photos with the same tag lose their hero flag; photos on the other side keep theirs.
 */
export function makeHero(list: readonly SlotPhoto[], id: string): SlotPhoto[] {
  const index = list.findIndex((item) => item.id === id);
  if (index === -1) return list.map((item) => ({ ...item }));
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
  return index !== 0 || list[index]!.hero !== true;
}

/** Removes the selected photo without promoting another label photo. */
export function removePhoto(list: readonly SlotPhoto[], id: string): SlotPhoto[] {
  return list.filter((item) => item.id !== id).map((item) => ({ ...item }));
}

/** Every label-tagged photo, in list order. */
export function labelPhotos(list: readonly SlotPhoto[]): SlotPhoto[] {
  return list.filter((item) => item.attach === "label").map((item) => ({ ...item }));
}

/** Selects bottle photos in their current list order. */
export function bottlePhotos(list: readonly SlotPhoto[]): SlotPhoto[] {
  return list.filter((item) => item.attach === "bottle").map((item) => ({ ...item }));
}
