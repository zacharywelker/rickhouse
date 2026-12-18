import type { PhotoRef } from "@/lib/bottles/photo-layout";
import type { ActionResult } from "@/lib/admin/types";
import { moveLabelPhotoToBottleAction, removeLabelPhotoAction, setLabelHeroAction, setLabelPhotoFromBottleImageAction } from "@/app/(app)/expressions/photo-actions";
import { deleteBottleImageAction } from "@/app/(app)/bottles/actions";
import { saveBottlePhotoLayoutAction } from "@/app/(app)/bottles/photo-layout-actions";
import type { PhotoPlan, SlotLayout, SlotPhoto, VintageCarry } from "./photo-slot-model";

type Answer = { ok: boolean; imageIds?: number[]; /** The id of the label photo the label route made. */ photoId?: number };

/** The routes and actions a plan calls, so a test can stand in for them. */
export type PhotoDeps = {
  post: (url: string, body: FormData) => Promise<Answer>;
  moveLabelPhotoToBottle: (bottleId: number, labelPhotoId: number) => Promise<ActionResult>;
  moveBottleImageToLabel: (imageId: number) => Promise<ActionResult>;
  removeLabelPhoto: (expressionId: number, photoId: number) => Promise<ActionResult>;
  deleteBottleImage: (imageId: number) => Promise<ActionResult>;
  setLabelHero: (expressionId: number, photoId: number) => Promise<ActionResult>;
  saveLayout: (bottleId: number, order: PhotoRef[], hidden: PhotoRef[]) => Promise<ActionResult>;
};

export const defaultPhotoDeps: PhotoDeps = {
  // A reply that is not JSON (an HTML size rejection, a gateway error) is a failed upload, not an exception: the bottle is already saved.
  post: (url, body) => fetch(url, { method: "POST", body }).then((response) => response.json() as Promise<Answer>).catch((): Answer => ({ ok: false })),
  moveLabelPhotoToBottle: (bottleId, photoId) => moveLabelPhotoToBottleAction(bottleId, photoId),
  moveBottleImageToLabel: (imageId) => setLabelPhotoFromBottleImageAction(imageId, { hero: false, removeFromBottle: true }),
  removeLabelPhoto: (expressionId, photoId) => removeLabelPhotoAction(expressionId, photoId),
  deleteBottleImage: (imageId) => deleteBottleImageAction(imageId),
  setLabelHero: (expressionId, photoId) => setLabelHeroAction(expressionId, photoId),
  saveLayout: (bottleId, order, hidden) => saveBottlePhotoLayoutAction(bottleId, order, hidden),
};

export type PhotoTarget = {
  expressionId: number;
  bottleId: number | null;
  /** A new bottle on an existing label (the add page): the layout to save once the bottle's new photo ids are known, or null. */
  newLayout?: (imageIds: number[], labelIds: Array<number | undefined>) => SlotLayout | null;
  /** Editing: the bottle's vintage photo, put back into the layout the plan writes (the slot does not hold it). */
  vintage?: VintageCarry | null;
};

/** A photo added on this page, as the form field the route reads: a file or a staged link. */
function attach(body: FormData, field: string, photo: SlotPhoto) {
  if (photo.source.kind === "file") body.append(field, photo.source.file);
  else if (photo.source.kind === "staged") body.append("staged", photo.source.token);
}

/**
 * Runs a photo plan: moves, then removals, then uploads (the label's first, so the bottle's never become the label's by default),
 * the label's hero, and the layout last. A step that fails is reported and the rest still run: the bottle is saved either way.
 * `failed` names the sides: "label" (a label photo), "bottle" (a bottle photo), "order" (the layout).
 */
export async function applyPhotoPlan(
  plan: PhotoPlan,
  target: PhotoTarget,
  deps: PhotoDeps = defaultPhotoDeps,
): Promise<{ failed: Array<"label" | "bottle" | "order"> }> {
  const failed = new Set<"label" | "bottle" | "order">();
  const { expressionId, bottleId } = target;
  const newOwn: number[] = [];
  /** The image ids made for photos moved in from the label (undefined where the move failed), in `labelToBottle` order. */
  const moved: Array<number | undefined> = [];
  /** The ids given to `uploadToBottle`, in order. The plan's layout names the moved photos, then the uploads, -1, -2, ... */
  let uploaded: number[] = [];
  /** The ids the label route gave `uploadToLabel`, in order (undefined where an upload failed): the layout names them label -1, -2, ... */
  const labelUploaded: Array<number | undefined> = [];

  if (bottleId !== null) {
    for (const photoId of plan.labelToBottle) {
      const result = await deps.moveLabelPhotoToBottle(bottleId, photoId).catch((): null => null);
      if (result?.ok) {
        if (result.imageId !== undefined) newOwn.push(result.imageId);
        moved.push(result.imageId);
      } else {
        failed.add("bottle");
        moved.push(undefined);
      }
    }
  }
  /** The label photo ids made for bottle photos sent To label (undefined where the move failed), in `bottleToLabel` order. */
  const movedToLabel: Array<number | undefined> = [];
  for (const imageId of plan.bottleToLabel) {
    const result = await deps.moveBottleImageToLabel(imageId).catch((): null => null);
    if (!result?.ok) failed.add("label");
    movedToLabel.push(result?.ok ? result.labelPhotoId : undefined);
  }
  for (const photoId of plan.removeLabelPhotoIds) {
    if (!(await deps.removeLabelPhoto(expressionId, photoId).catch((): null => null))?.ok) failed.add("label");
  }
  for (const imageId of plan.deleteBottleImageIds) {
    if (!(await deps.deleteBottleImage(imageId).catch((): null => null))?.ok) failed.add("bottle");
  }

  // The route makes the newest photo the label's hero unless told otherwise, so only a photo the person made the hero says `hero=1`
  // (the first of the rest still becomes the hero of a label that has none).
  for (const photo of plan.uploadToLabel) {
    const body = new FormData();
    attach(body, "photo", photo);
    body.append("hero", photo.hero ? "1" : "0");
    const answer = await deps.post(`/api/expressions/${expressionId}/photo`, body);
    if (!answer.ok) failed.add("label");
    labelUploaded.push(answer.ok ? answer.photoId : undefined);
  }
  if (bottleId !== null && plan.uploadToBottle.length > 0) {
    const body = new FormData();
    for (const photo of plan.uploadToBottle) attach(body, "images", photo);
    // "Attach to this bottle only": the label does not also take the first one.
    body.append("bottleOnly", "1");
    const answer = await deps.post(`/api/bottles/${bottleId}/images`, body);
    if (!answer.ok) failed.add("bottle");
    uploaded = answer.imageIds ?? [];
    newOwn.push(...uploaded);
  }

  if (plan.labelHeroId !== null && !(await deps.setLabelHero(expressionId, plan.labelHeroId).catch((): null => null))?.ok) failed.add("label");

  if (bottleId !== null) {
    // Edit: a new photo of the bottle's stands in the plan's layout as a negative own id (-1 for the first upload), which becomes the id it was
    // given; one the layout does not name goes first, as do photos moved in from the label (the add page puts them first too).
    // Add: the page works the layout out from the ids the images route answered.
    const named = new Set<number>();
    const freshLabel = new Set<number>();
    const resolved = (plan.layout?.order ?? []).flatMap((ref): PhotoRef[] => {
      if (ref.kind === "label" && ref.id < 0) {
        const id = [...movedToLabel, ...labelUploaded][-ref.id - 1];
        if (id === undefined) return [];
        freshLabel.add(id);
        return [{ kind: "label", id }];
      }
      if (ref.kind !== "own" || ref.id >= 0) return [ref];
      const id = [...moved, ...uploaded][-ref.id - 1];
      if (id === undefined) return [];
      named.add(id);
      return [{ kind: "own", id }];
    });
    const fresh = new Set([...newOwn.filter((id) => !named.has(id)), ...named]);
    const layout = plan.layout
      ? { order: [...newOwn.filter((id) => !named.has(id)).map((id): PhotoRef => ({ kind: "own", id })), ...resolved], hidden: plan.layout.hidden }
      : target.newLayout?.(newOwn, labelUploaded) ?? null;
    if (layout) {
      const order = [...layout.order];
      const hidden = layout.hidden.map((id): PhotoRef => ({ kind: "label", id }));
      // The layout is written whole, so the vintage photo's row is kept: where it stood among the photos that were already there, or hidden.
      const vintage = plan.layout ? target.vintage : null;
      if (vintage) {
        const ref: PhotoRef = { kind: "vintage", id: vintage.id };
        if (vintage.hidden) hidden.push(ref);
        else {
          let seen = 0;
          let at = order.findIndex((other) => !((other.kind === "own" && fresh.has(other.id)) || (other.kind === "label" && freshLabel.has(other.id))) && seen++ === vintage.position);
          if (at === -1) at = order.length;
          order.splice(at, 0, ref);
        }
      }
      if (!(await deps.saveLayout(bottleId, order, hidden).catch((): null => null))?.ok) failed.add("order");
    }
  }
  return { failed: [...failed] };
}
