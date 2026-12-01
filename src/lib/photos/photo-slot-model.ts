export type SlotSource =
  | { kind: "file"; file: File }
  | { kind: "staged"; token: string; url: string };
export type SlotAttach = "label" | "bottle";
export type SlotPhoto = { id: string; source: SlotSource; previewUrl: string; attach: SlotAttach };
/** newLabel: the page is creating a new label (true) or adding a bottle of an existing one (false). */
export type SlotContext = { newLabel: boolean };

/** Appends a photo, choosing label only when a new label has no label photo yet. */
export function addPhoto(list: readonly SlotPhoto[], photo: Omit<SlotPhoto, "attach">, ctx: SlotContext): SlotPhoto[] {
  const attach = ctx.newLabel && !list.some((item) => item.attach === "label") ? "label" : "bottle";
  return [...list.map((item) => ({ ...item })), { ...photo, attach }];
}

/** Changes the selected attachment, demoting other label photos when needed. */
export function setAttach(list: readonly SlotPhoto[], id: string, attach: SlotAttach): SlotPhoto[] {
  const found = list.some((item) => item.id === id);
  return list.map((item) => {
    if (found && item.id === id) return { ...item, attach };
    if (found && attach === "label" && item.attach === "label") {
      return { ...item, attach: "bottle" };
    }
    return { ...item };
  });
}

/** Moves the selected hero first, making it the label photo for a new label. */
export function makeHero(list: readonly SlotPhoto[], id: string, ctx: SlotContext): SlotPhoto[] {
  const index = list.findIndex((item) => item.id === id);
  const result = ctx.newLabel ? setAttach(list, id, "label") : list.map((item) => ({ ...item }));
  if (index > 0) {
    result.unshift(...result.splice(index, 1));
  }
  return result;
}

/** Removes the selected photo without promoting another label photo. */
export function removePhoto(list: readonly SlotPhoto[], id: string): SlotPhoto[] {
  return list.filter((item) => item.id !== id).map((item) => ({ ...item }));
}

/** Selects the first photo attached to the label, if present. */
export function labelPhoto(list: readonly SlotPhoto[]): SlotPhoto | undefined {
  const photo = list.find((item) => item.attach === "label");
  return photo ? { ...photo } : undefined;
}

/** Selects bottle photos in their current list order. */
export function bottlePhotos(list: readonly SlotPhoto[]): SlotPhoto[] {
  return list.filter((item) => item.attach === "bottle").map((item) => ({ ...item }));
}
