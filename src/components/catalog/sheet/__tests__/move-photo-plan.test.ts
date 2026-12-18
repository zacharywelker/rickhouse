import { describe, expect, it } from "vitest";
import { inheritedPhotos, type SlotPhoto } from "@/lib/photos/photo-slot-model";
import { planMovePhotos, restoreOwnPhotos } from "../move-photo-plan";

const row = (id: number) => ({ id, filePath: `p${id}.jpg`, thumbPath: null });

describe("planMovePhotos", () => {
  // The bottle starts with its own photo 7 and the old label's photos 1 and 2; moving swaps the old label's for the target's 11 and 12.
  const own: SlotPhoto = { id: "bottle-7", source: { kind: "bottleImage", imageId: 7 }, previewUrl: "x", attach: "bottle" };
  const start = [own, ...inheritedPhotos([row(1), row(2)])];
  const moved = [own, ...inheritedPhotos([row(11), row(12)])];

  it("does not treat the old label's photos as removed, and saves no layout", () => {
    const plan = planMovePhotos(start, moved);
    expect(plan.removeLabelPhotoIds).toEqual([]);
    expect(plan.deleteBottleImageIds).toEqual([]);
    expect(plan.labelToBottle).toEqual([]);
    expect(plan.layout).toBeNull();
  });

  it("still removes the bottle's own photo when it is removed while moving", () => {
    expect(planMovePhotos(start, moved.filter((p) => p.id !== "bottle-7")).deleteBottleImageIds).toEqual([7]);
  });

  it("leaves out hidden-label-photo state of the old label too", () => {
    const hiddenStart = (start.map((p, i) => (i === 2 ? { ...p, hidden: true } : p)));
    expect(planMovePhotos(hiddenStart, moved).removeLabelPhotoIds).toEqual([]);
  });
});

describe("restoreOwnPhotos", () => {
  const own: SlotPhoto = { id: "bottle-7", source: { kind: "bottleImage", imageId: 7 }, previewUrl: "x", attach: "bottle" };
  const upload: SlotPhoto = { id: "new-1", source: { kind: "staged", token: "t", url: "u" }, previewUrl: "x", attach: "bottle" };
  const start = [own, ...inheritedPhotos([row(1)])];

  it("brings a stored own photo staged To label back as an own bottle photo", () => {
    const staged = [{ ...own, attach: "label" as const }, ...inheritedPhotos([row(1)])];
    expect(restoreOwnPhotos(staged, start)).toEqual([own]);
  });

  it("keeps a new upload that is still the bottle's, and drops one tagged for the label", () => {
    expect(restoreOwnPhotos([upload, ...start], start)).toEqual([own, upload]);
    expect(restoreOwnPhotos([{ ...upload, attach: "label" }], start)).toEqual([own]);
  });

  it("restores a stored own photo that was removed meanwhile, and never returns the label's photos", () => {
    expect(restoreOwnPhotos(inheritedPhotos([row(11)]), start)).toEqual([own]);
  });
});
