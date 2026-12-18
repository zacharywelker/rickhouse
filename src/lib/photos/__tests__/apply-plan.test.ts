import { describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/lib/admin/types";
import type { PhotoPlan, SlotPhoto } from "../photo-slot-model";

vi.mock("@/app/(app)/expressions/photo-actions", () => ({}));
vi.mock("@/app/(app)/bottles/actions", () => ({}));
vi.mock("@/app/(app)/bottles/photo-layout-actions", () => ({}));

import { applyPhotoPlan, type PhotoDeps } from "../apply-plan";

const ok: ActionResult = { ok: true, message: "" };
const file = (id: string, attach: "label" | "bottle", hero = false): SlotPhoto => ({
  id, attach, hero: hero || undefined, previewUrl: "", source: { kind: "file", file: new File(["x"], `${id}.jpg`) },
});
const emptyPlan = (): PhotoPlan => ({
  uploadToLabel: [], uploadToBottle: [], removeLabelPhotoIds: [], deleteBottleImageIds: [],
  labelToBottle: [], bottleToLabel: [], labelHeroId: null, layout: null,
});

function fakes(overrides: Partial<PhotoDeps> = {}) {
  const calls: string[] = [];
  const deps: PhotoDeps = {
    post: vi.fn(async (url: string) => { calls.push(`post ${url}`); return url.includes("/images") ? { ok: true, imageIds: [101, 102] } : { ok: true }; }),
    moveLabelPhotoToBottle: vi.fn(async (b, p) => { calls.push(`move label ${p} to bottle ${b}`); return { ...ok, imageId: 100 }; }),
    moveBottleImageToLabel: vi.fn(async (i) => { calls.push(`move image ${i} to label`); return ok; }),
    removeLabelPhoto: vi.fn(async (_e, p) => { calls.push(`remove label ${p}`); return ok; }),
    deleteBottleImage: vi.fn(async (i) => { calls.push(`delete image ${i}`); return ok; }),
    setLabelHero: vi.fn(async (_e, p) => { calls.push(`hero ${p}`); return ok; }),
    saveLayout: vi.fn(async () => { calls.push("layout"); return ok; }),
    ...overrides,
  };
  return { deps, calls };
}
const target = { expressionId: 5, bottleId: 9 };

describe("applyPhotoPlan", () => {
  it("runs moves before removals before uploads before the layout", async () => {
    const { deps, calls } = fakes();
    const plan: PhotoPlan = {
      ...emptyPlan(), labelToBottle: [1], bottleToLabel: [2], removeLabelPhotoIds: [3], deleteBottleImageIds: [4],
      uploadToLabel: [file("a", "label")], uploadToBottle: [file("b", "bottle")], labelHeroId: 7,
      layout: { order: [{ kind: "label", id: 8 }], hidden: [6] },
    };
    const result = await applyPhotoPlan(plan, target, deps);
    expect(result.failed).toEqual([]);
    expect(calls).toEqual([
      "move label 1 to bottle 9", "move image 2 to label", "remove label 3", "delete image 4",
      "post /api/expressions/5/photo", "post /api/bottles/9/images", "hero 7", "layout",
    ]);
  });

  it("a failed upload is reported and the rest still run", async () => {
    const { deps, calls } = fakes({ post: vi.fn(async (url: string) => { calls.push(`post ${url}`); return { ok: false }; }) });
    const plan: PhotoPlan = { ...emptyPlan(), uploadToLabel: [file("a", "label"), file("b", "label")], uploadToBottle: [file("c", "bottle")], layout: { order: [], hidden: [] } };
    const result = await applyPhotoPlan(plan, target, deps);
    expect(result.failed.sort()).toEqual(["bottle", "label"]);
    expect(calls).toEqual(["post /api/expressions/5/photo", "post /api/expressions/5/photo", "post /api/bottles/9/images", "layout"]);
  });

  it("an empty plan calls nothing", async () => {
    const { deps, calls } = fakes();
    expect(await applyPhotoPlan(emptyPlan(), target, deps)).toEqual({ failed: [] });
    expect(calls).toEqual([]);
  });

  it("puts the bottle's new photos first in the saved layout, ahead of the retained ones", async () => {
    const { deps } = fakes();
    const plan: PhotoPlan = { ...emptyPlan(), labelToBottle: [1], uploadToBottle: [file("b", "bottle")], layout: { order: [{ kind: "own", id: 50 }, { kind: "label", id: 8 }], hidden: [6] } };
    await applyPhotoPlan(plan, target, deps);
    expect(deps.saveLayout).toHaveBeenCalledWith(9, [
      { kind: "own", id: 100 }, { kind: "own", id: 101 }, { kind: "own", id: 102 }, { kind: "own", id: 50 }, { kind: "label", id: 8 },
    ], [{ kind: "label", id: 6 }]);
  });

  it("a placeholder in the layout (a negative own id) becomes the id the upload was given, where the person put it", async () => {
    const { deps } = fakes({ post: vi.fn(async () => ({ ok: true, imageIds: [101] })) });
    const plan: PhotoPlan = { ...emptyPlan(), uploadToBottle: [file("b", "bottle")], layout: { order: [{ kind: "own", id: -1 }, { kind: "own", id: 50 }, { kind: "label", id: 8 }], hidden: [] } };
    await applyPhotoPlan(plan, target, deps);
    expect(deps.saveLayout).toHaveBeenCalledWith(9, [{ kind: "own", id: 101 }, { kind: "own", id: 50 }, { kind: "label", id: 8 }], []);
    const { deps: second } = fakes({ post: vi.fn(async () => ({ ok: true, imageIds: [101] })) });
    const among: PhotoPlan = { ...emptyPlan(), uploadToBottle: [file("b", "bottle")], layout: { order: [{ kind: "own", id: 50 }, { kind: "own", id: -1 }, { kind: "own", id: 51 }], hidden: [] } };
    await applyPhotoPlan(among, target, second);
    expect(second.saveLayout).toHaveBeenCalledWith(9, [{ kind: "own", id: 50 }, { kind: "own", id: 101 }, { kind: "own", id: 51 }], []);
  });

  it("a placeholder whose upload failed is left out of the layout", async () => {
    const { deps } = fakes({ post: vi.fn(async () => ({ ok: false })) });
    const plan: PhotoPlan = { ...emptyPlan(), uploadToBottle: [file("b", "bottle")], layout: { order: [{ kind: "own", id: -1 }, { kind: "own", id: 50 }], hidden: [] } };
    await applyPhotoPlan(plan, target, deps);
    expect(deps.saveLayout).toHaveBeenCalledWith(9, [{ kind: "own", id: 50 }], []);
  });

  it("a photo moved in from the label is named in the layout by a placeholder, numbered before the uploads", async () => {
    const { deps } = fakes({ post: vi.fn(async () => ({ ok: true, imageIds: [101] })) });
    const plan: PhotoPlan = { ...emptyPlan(), labelToBottle: [1], uploadToBottle: [file("b", "bottle")], layout: { order: [{ kind: "own", id: -1 }, { kind: "own", id: 50 }, { kind: "own", id: -2 }], hidden: [] } };
    await applyPhotoPlan(plan, target, deps);
    expect(deps.saveLayout).toHaveBeenCalledWith(9, [{ kind: "own", id: 100 }, { kind: "own", id: 50 }, { kind: "own", id: 101 }], []);
  });

  it("a move that failed leaves its placeholder out of the layout, and the upload keeps its own number", async () => {
    const { deps } = fakes({ moveLabelPhotoToBottle: vi.fn(async () => ({ ok: false, error: "no" }) as ActionResult), post: vi.fn(async () => ({ ok: true, imageIds: [101] })) });
    const plan: PhotoPlan = { ...emptyPlan(), labelToBottle: [1], uploadToBottle: [file("b", "bottle")], layout: { order: [{ kind: "own", id: -1 }, { kind: "own", id: 50 }, { kind: "own", id: -2 }], hidden: [] } };
    const result = await applyPhotoPlan(plan, target, deps);
    expect(result.failed).toContain("bottle");
    expect(deps.saveLayout).toHaveBeenCalledWith(9, [{ kind: "own", id: 50 }, { kind: "own", id: 101 }], []);
  });

  it("a label photo uploaded for a bottle's layout is named by a label placeholder and resolved to the id the label route answered", async () => {
    const { deps } = fakes({ post: vi.fn(async () => ({ ok: true, photoId: 77 })) });
    const plan: PhotoPlan = { ...emptyPlan(), uploadToLabel: [file("l", "label")], layout: { order: [{ kind: "label", id: -1 }, { kind: "own", id: 50 }], hidden: [] } };
    await applyPhotoPlan(plan, target, deps);
    expect(deps.saveLayout).toHaveBeenCalledWith(9, [{ kind: "label", id: 77 }, { kind: "own", id: 50 }], []);
    const { deps: failed } = fakes({ post: vi.fn(async () => ({ ok: false })) });
    await applyPhotoPlan(plan, target, failed);
    expect(failed.saveLayout).toHaveBeenCalledWith(9, [{ kind: "own", id: 50 }], []);
  });

  it("a stored own photo sent To label is named by a label placeholder and resolved to the id the move answered; a failed move drops it", async () => {
    const plan: PhotoPlan = { ...emptyPlan(), bottleToLabel: [4], layout: { order: [{ kind: "label", id: -1 }, { kind: "own", id: 50 }], hidden: [] } };
    const { deps } = fakes({ moveBottleImageToLabel: vi.fn(async () => ({ ok: true, message: "", labelPhotoId: 88 }) as ActionResult) });
    await applyPhotoPlan(plan, target, deps);
    expect(deps.saveLayout).toHaveBeenCalledWith(9, [{ kind: "label", id: 88 }, { kind: "own", id: 50 }], []);
    const { deps: failed } = fakes({ moveBottleImageToLabel: vi.fn(async () => ({ ok: false, error: "no" }) as ActionResult) });
    await applyPhotoPlan(plan, target, failed);
    expect(failed.saveLayout).toHaveBeenCalledWith(9, [{ kind: "own", id: 50 }], []);
  });

  it("the add page's newLayout is also told the ids the label route gave the label uploads", async () => {
    const { deps } = fakes({ post: vi.fn(async (url: string) => (url.includes("/images") ? { ok: true, imageIds: [101] } : { ok: true, photoId: 77 })) });
    const newLayout = vi.fn(() => null);
    await applyPhotoPlan({ ...emptyPlan(), uploadToLabel: [file("l", "label")], uploadToBottle: [file("b", "bottle")] }, { ...target, newLayout }, deps);
    expect(newLayout).toHaveBeenCalledWith([101], [77]);
  });

  it("a null layout saves nothing, and the add page's newLayout is asked with the new ids", async () => {
    const { deps } = fakes();
    await applyPhotoPlan({ ...emptyPlan(), uploadToBottle: [file("b", "bottle")] }, target, deps);
    expect(deps.saveLayout).not.toHaveBeenCalled();
    const newLayout = vi.fn(() => ({ order: [{ kind: "own" as const, id: 101 }], hidden: [3] }));
    await applyPhotoPlan({ ...emptyPlan(), uploadToBottle: [file("b", "bottle")] }, { ...target, newLayout }, deps);
    expect(newLayout).toHaveBeenCalledWith([101, 102], []);
    expect(deps.saveLayout).toHaveBeenCalledWith(9, [{ kind: "own", id: 101 }], [{ kind: "label", id: 3 }]);
  });

  it("sends hero=1 only for a photo made the hero, and bottleOnly with the bottle's photos", async () => {
    const { deps } = fakes();
    await applyPhotoPlan({ ...emptyPlan(), uploadToLabel: [file("a", "label", true), file("b", "label")], uploadToBottle: [file("c", "bottle")] }, target, deps);
    const bodies = vi.mocked(deps.post).mock.calls.map(([, body]) => body);
    expect(bodies.map((body) => body.get("hero"))).toEqual(["1", "0", null]);
    expect(bodies[2]!.get("bottleOnly")).toBe("1");
    expect(bodies[2]!.getAll("images")).toHaveLength(1);
  });

  it("a move or removal that throws is reported for its side and the remaining steps still run", async () => {
    const boom = async (): Promise<ActionResult> => { throw new Error("boom"); };
    const { deps, calls } = fakes({ moveLabelPhotoToBottle: vi.fn(boom), moveBottleImageToLabel: vi.fn(boom), removeLabelPhoto: vi.fn(boom), deleteBottleImage: vi.fn(boom) });
    const plan: PhotoPlan = { ...emptyPlan(), labelToBottle: [1], removeLabelPhotoIds: [3], deleteBottleImageIds: [4], uploadToLabel: [file("a", "label")], labelHeroId: 7 };
    expect((await applyPhotoPlan(plan, target, deps)).failed.sort()).toEqual(["bottle", "label"]);
    expect(calls).toEqual(["post /api/expressions/5/photo", "hero 7"]);
    const only = fakes({ moveBottleImageToLabel: vi.fn(boom) });
    expect((await applyPhotoPlan({ ...emptyPlan(), bottleToLabel: [2], deleteBottleImageIds: [4] }, target, only.deps)).failed).toEqual(["label"]);
    expect(only.calls).toEqual(["delete image 4"]);
  });

  it("writes the bottle's vintage photo back into the layout it saves: where it stood, or hidden", async () => {
    const plan: PhotoPlan = { ...emptyPlan(), layout: { order: [{ kind: "own", id: 3 }, { kind: "label", id: 8 }], hidden: [6] } };
    const shown = fakes();
    await applyPhotoPlan(plan, { ...target, vintage: { id: 4, position: 1, hidden: false } }, shown.deps);
    expect(shown.deps.saveLayout).toHaveBeenCalledWith(9, [{ kind: "own", id: 3 }, { kind: "vintage", id: 4 }, { kind: "label", id: 8 }], [{ kind: "label", id: 6 }]);
    const away = fakes();
    await applyPhotoPlan(plan, { ...target, vintage: { id: 4, position: 0, hidden: true } }, away.deps);
    expect(away.deps.saveLayout).toHaveBeenCalledWith(9, [{ kind: "own", id: 3 }, { kind: "label", id: 8 }], [{ kind: "label", id: 6 }, { kind: "vintage", id: 4 }]);
  });

  it("a plan with no layout change writes no layout, vintage or not", async () => {
    const { deps } = fakes();
    await applyPhotoPlan(emptyPlan(), { ...target, vintage: { id: 4, position: 1, hidden: false } }, deps);
    expect(deps.saveLayout).not.toHaveBeenCalled();
  });

  it("a layout write that throws is a failed order step, not a rejection", async () => {
    const { deps } = fakes({ saveLayout: vi.fn(async () => { throw new Error("session expired"); }) });
    const plan: PhotoPlan = { ...emptyPlan(), layout: { order: [{ kind: "label", id: 8 }], hidden: [] } };
    await expect(applyPhotoPlan(plan, target, deps)).resolves.toEqual({ failed: ["order"] });
  });
});
