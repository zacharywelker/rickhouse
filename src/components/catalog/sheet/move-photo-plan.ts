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
