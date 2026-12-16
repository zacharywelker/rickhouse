import { planPhotoSave, type PhotoPlan, type SlotPhoto } from "@/lib/photos/photo-slot-model";

/** A photo that is this bottle's own (stored or just added). The label's photos are never part of a move's photo plan. */
export const isOwnPhoto = (photo: SlotPhoto) => photo.source.kind !== "label" && photo.attach === "bottle";

/**
 * The photo plan of a bottle that is moving to another label. The slot then holds the target's photos, read-only, in place of the old
 * label's, so planned the usual way every stored photo of the old label would look removed and be deleted for every bottle that shares
 * it. This plans only the bottle's own photos, and writes no layout (the server clears the old label's rows; the default order is the
 * bottle's own photos, then the new label's).
 */
export function planMovePhotos(start: SlotPhoto[], current: SlotPhoto[]): PhotoPlan {
  return { ...planPhotoSave(start.filter(isOwnPhoto), current.filter(isOwnPhoto), { newLabel: false, editing: true, bottleOpen: true }), layout: null };
}

/**
 * The bottle's own photos when the page leaves a dirty or moving state (Discard, Undo move): every stored own photo as it was stored,
 * even one staged "To label" (which `isOwnPhoto` no longer sees), plus the photos added on this page that are still the bottle's.
 * The caller adds the label's photos back.
 */
export function restoreOwnPhotos(current: SlotPhoto[], start: SlotPhoto[]): SlotPhoto[] {
  return [
    ...start.filter((photo) => photo.source.kind === "bottleImage"),
    ...current.filter((photo) => isOwnPhoto(photo) && photo.source.kind !== "bottleImage"),
  ];
}
