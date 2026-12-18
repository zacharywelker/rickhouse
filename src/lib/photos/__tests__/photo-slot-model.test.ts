import { describe, expect, it } from "vitest";
import {
  addPhoto, bottlePhotos, heroWouldChange, hidePhoto, inheritedPhotos, labelPhotos, layoutFor, makeHero, removePhoto, setAttach, showPhoto, visiblePhotos,
  planPhotoSave, savedSlotPhotos, storedSlotPhotos, vintageCarry,
  type SlotPhoto,
} from "../photo-slot-model";

const photo = (id: string): SlotPhoto => ({
  id,
  source: { kind: "staged", token: id, url: `/photos/${id}` },
  previewUrl: `/previews/${id}`,
  attach: "bottle",
});
const ids = (list: readonly SlotPhoto[]) => list.map((item) => item.id);
const newLabel = { newLabel: true };
const existingLabel = { newLabel: false };
const photos = (): SlotPhoto[] => [
  { ...photo("a"), attach: "label" }, photo("b"), photo("c"), photo("d"),
];

describe("photo slot model", () => {
  it("on a new label every added photo is attached to the label", () => {
    const list = addPhoto(addPhoto(addPhoto([], photo("a"), newLabel), photo("b"), newLabel), photo("c"), newLabel);
    expect(ids(list)).toEqual(["a", "b", "c"]);
    expect(list.map((item) => item.attach)).toEqual(["label", "label", "label"]);
    expect(ids(labelPhotos(list))).toEqual(["a", "b", "c"]);
    expect(bottlePhotos(list)).toEqual([]);
  });

  it("on an existing label an added photo is attached to the bottle", () => {
    const list = addPhoto(photos(), photo("e"), existingLabel);
    expect(list.at(-1)).toEqual({ ...photo("e"), attach: "bottle" });
    expect(ids(bottlePhotos(list))).toEqual(["b", "c", "d", "e"]);
    expect(addPhoto([], photo("a"), existingLabel)).toEqual([photo("a")]);
  });

  it("setAttach to bottle on one new-label photo leaves the others on the label", () => {
    const list = addPhoto(addPhoto(addPhoto([], photo("a"), newLabel), photo("b"), newLabel), photo("c"), newLabel);
    const result = setAttach(list, "b", "bottle");
    expect(result.map((item) => item.attach)).toEqual(["label", "bottle", "label"]);
    expect(ids(labelPhotos(result))).toEqual(["a", "c"]);
  });

  it("setAttach clears the photo's hero flag", () => {
    const list = makeHero(photos(), "a");
    expect(setAttach(list, "a", "bottle")[0]).toEqual({ ...photo("a"), attach: "bottle" });
    expect(setAttach(list, "a", "bottle")[0]).not.toHaveProperty("hero");
    expect(setAttach(list, "a", "label")[0]?.hero).toBeUndefined();
  });

  it("makeHero on a label photo marks it and clears hero on the other label photos but not on bottle photos", () => {
    const list: SlotPhoto[] = [
      { ...photo("a"), attach: "label", hero: true },
      { ...photo("b"), hero: true },
      { ...photo("c"), attach: "label", hero: true },
      { ...photo("d"), attach: "label" },
    ];
    const result = makeHero(list, "d");
    expect(result).toEqual([
      { ...photo("d"), attach: "label", hero: true },
      { ...photo("a"), attach: "label" },
      { ...photo("b"), hero: true },
      { ...photo("c"), attach: "label" },
    ]);
    expect(result.find((item) => item.id === "a")).not.toHaveProperty("hero");
    expect(result.find((item) => item.id === "b")?.hero).toBe(true);
  });

  it("on the label's own page, choosing the stored hero again after a new photo does not promote the new photo", () => {
    const stored = inheritedPhotos([{ id: 10, filePath: "l10.jpg", thumbPath: null }]);
    const upload: SlotPhoto = { id: "new", source: { kind: "file", file: new File(["x"], "n.jpg") }, previewUrl: "/p", attach: "label" };
    const ctx = { newLabel: false, editing: true, bottleOpen: false };
    const promoted = planPhotoSave(stored, makeHero([...stored, upload], "new"), ctx);
    expect(promoted.uploadToLabel.map((item) => item.hero)).toEqual([true]);
    const back = planPhotoSave(stored, makeHero(makeHero([...stored, upload], "new"), "label-10"), ctx);
    expect(back.labelHeroId).toBeNull();
    expect(back.uploadToLabel.map((item) => item.hero)).toEqual([undefined]);
  });

  it("makeHero on a bottle photo does not change its tag", () => {
    const result = makeHero(photos(), "c");
    expect(result.find((item) => item.id === "c")).toEqual({ ...photo("c"), hero: true });
    expect(result.find((item) => item.id === "c")?.attach).toBe("bottle");
    expect(result.find((item) => item.id === "a")?.attach).toBe("label");
  });

  it("makeHero moves the photo first", () => {
    expect(ids(makeHero(photos(), "c"))).toEqual(["c", "a", "b", "d"]);
    expect(ids(makeHero([photo("a"), photo("b")], "b"))).toEqual(["b", "a"]);
  });

  it("labelPhotos returns every label photo in order", () => {
    const list = [photo("a"), { ...photo("b"), attach: "label" as const }, { ...photo("c"), attach: "label" as const }, photo("d")];
    expect(labelPhotos(list)).toEqual([list[1], list[2]]);
    expect(labelPhotos([])).toEqual([]);
  });

  it("bottlePhotos returns bottle photos in list order", () => {
    const list = [photo("a"), { ...photo("b"), attach: "label" as const }, { ...photo("c"), attach: "label" as const }, photo("d")];
    expect(ids(bottlePhotos(list))).toEqual(["a", "d"]);
    expect(bottlePhotos([])).toEqual([]);
  });

  it("heroWouldChange is false for a first photo already flagged hero and true otherwise", () => {
    const flagged: SlotPhoto[] = [{ ...photo("a"), attach: "label", hero: true }, photo("b")];
    expect(heroWouldChange(flagged, "a")).toBe(false);
    expect(heroWouldChange(flagged, "b")).toBe(true);
    expect(heroWouldChange([photo("a"), { ...photo("b"), hero: true }], "b")).toBe(true);
    expect(heroWouldChange([photo("a")], "a")).toBe(true);
    expect(heroWouldChange(flagged, "missing")).toBe(false);
  });

  it("removes photos without changing remaining attachments", () => {
    const result = removePhoto(photos(), "a");
    expect(result).toEqual([photo("b"), photo("c"), photo("d")]);
    expect(labelPhotos(result)).toEqual([]);
    expect(ids(labelPhotos(setAttach(result, "c", "label")))).toEqual(["c"]);
    expect(removePhoto(photos(), "c")).toEqual([photos()[0], photo("b"), photo("d")]);
    expect(removePhoto(photos(), "missing")).toEqual(photos());
  });

  it("leaves unknown IDs unchanged", () => {
    expect(setAttach(photos(), "missing", "label")).toEqual(photos());
    expect(setAttach(photos(), "missing", "bottle")).toEqual(photos());
    expect(makeHero(photos(), "missing")).toEqual(photos());
  });

  it("never mutates frozen inputs and returns new photo objects", () => {
    const snapshot = photos();
    const list = Object.freeze(photos().map((item) => Object.freeze({
      ...item, source: Object.freeze(item.source),
    })));
    const addition = Object.freeze(photo("e"));
    const results = [
      addPhoto(list, addition, newLabel), setAttach(list, "b", "label"),
      setAttach(list, "a", "bottle"), makeHero(list, "c"),
      removePhoto(list, "a"), bottlePhotos(list), labelPhotos(list),
      setAttach(list, "missing", "label"), makeHero(list, "missing"),
      removePhoto(list, "missing"), makeHero(list, "a"),
      setAttach(list, "b", "bottle"),
    ];
    expect(labelPhotos(list)[0]).toEqual(snapshot[0]);
    expect(labelPhotos(list)[0]).not.toBe(list[0]);
    for (const result of results) {
      expect(result).not.toBe(list);
      for (const item of result) {
        expect(item).not.toBe(list.find((original) => original.id === item.id));
        expect(item).not.toBe(addition);
      }
    }
    expect(list).toEqual(snapshot);
    expect(addition).toEqual(photo("e"));
  });

  it("returns new empty arrays even when nothing changes", () => {
    const list: readonly SlotPhoto[] = Object.freeze([]);
    for (const result of [setAttach(list, "missing", "label"), makeHero(list, "missing"), removePhoto(list, "missing"), bottlePhotos(list), labelPhotos(list)]) {
      expect(result).toEqual([]);
      expect(result).not.toBe(list);
    }
  });
});

describe("photos the chosen label already has", () => {
  const inherited = () => inheritedPhotos([{ id: 10, filePath: "bottles/l10.jpg", thumbPath: "bottles/thumbs/l10.jpg" }, { id: 11, filePath: "bottles/l11.jpg", thumbPath: null }]);

  it("are listed as label photos with a preview of the stored file", () => {
    const list = inherited();
    expect(list.map((item) => item.id)).toEqual(["label-10", "label-11"]);
    expect(list.map((item) => item.attach)).toEqual(["label", "label"]);
    expect(list[0]!.source).toEqual({ kind: "label", photoId: 10 });
    expect(list.map((item) => item.previewUrl)).toEqual(["/api/images/bottles/thumbs/l10.jpg", "/api/images/bottles/l11.jpg"]);
  });

  it("an added photo goes before them, in the order it was added, so the slot shows the bottle's own-photos-first order", () => {
    const list = addPhoto(addPhoto(inherited(), photo("n1"), existingLabel), photo("n2"), existingLabel);
    expect(ids(list)).toEqual(["n1", "n2", "label-10", "label-11"]);
    expect(list[0]!.attach).toBe("bottle");
  });

  it("are never uploaded: labelPhotos and bottlePhotos leave them out", () => {
    const list = addPhoto(inherited(), photo("n1"), existingLabel);
    expect(labelPhotos(list)).toEqual([]);
    expect(ids(bottlePhotos(list))).toEqual(["n1"]);
  });

  it("cannot be removed or re-attached to the bottle", () => {
    const list = inherited();
    expect(ids(removePhoto(list, "label-10"))).toEqual(["label-10", "label-11"]);
    expect(setAttach(list, "label-10", "bottle").map((item) => item.attach)).toEqual(["label", "label"]);
  });

  it("can be hidden and shown; showing puts the photo last", () => {
    const hidden = hidePhoto(inherited(), "label-10");
    expect(hidden[0]!.hidden).toBe(true);
    expect(ids(visiblePhotos(hidden))).toEqual(["label-11"]);
    const shown = showPhoto(hidden, "label-10");
    expect(ids(shown)).toEqual(["label-11", "label-10"]);
    expect(shown.every((item) => item.hidden === undefined)).toBe(true);
  });

  it("a photo added on this page is never hidden", () => {
    const list = addPhoto(inherited(), photo("n1"), existingLabel);
    expect(hidePhoto(list, "n1")).toEqual(list);
  });

  it("makeHero on one places it first without touching the hero flag of the photos added for the label", () => {
    const list = [{ ...photo("new-label"), attach: "label" as const, hero: true }, ...inherited()];
    const result = makeHero(list, "label-11");
    expect(ids(result)).toEqual(["label-11", "new-label", "label-10"]);
    expect(result.find((item) => item.id === "new-label")!.hero).toBe(true);
    expect(result[0]!.hero).toBeUndefined();
  });

  it("heroWouldChange is false for a label photo already first", () => {
    const list = inherited();
    expect(heroWouldChange(list, "label-10")).toBe(false);
    expect(heroWouldChange(list, "label-11")).toBe(true);
  });
});

describe("layoutFor", () => {
  const inherited = () => inheritedPhotos([{ id: 10, filePath: "a.jpg", thumbPath: null }, { id: 11, filePath: "b.jpg", thumbPath: null }, { id: 12, filePath: "c.jpg", thumbPath: null }]);
  const order = [10, 11, 12];

  it("is null when nothing changed, with or without new photos on the bottle", () => {
    expect(layoutFor(inherited(), [], order)).toBeNull();
    const withNew = addPhoto(addPhoto(inherited(), photo("n1"), existingLabel), photo("n2"), existingLabel);
    expect(layoutFor(withNew, [501, 502], order)).toBeNull();
  });

  it("is null for photos added for the label, which are not placed", () => {
    const list = [...inherited(), { ...photo("nl"), attach: "label" as const }];
    expect(layoutFor(list, [], order)).toBeNull();
  });

  it("lists a hidden photo and keeps the rest in order", () => {
    const list = hidePhoto(inherited(), "label-11");
    expect(layoutFor(list, [], order)).toEqual({ order: [{ kind: "label", id: 10 }, { kind: "label", id: 12 }], hidden: [11] });
  });

  it("places a label photo made the hero before the bottle's new photos", () => {
    const list = makeHero(addPhoto(inherited(), photo("n1"), existingLabel), "label-12");
    expect(layoutFor(list, [501], order)).toEqual({ order: [{ kind: "label", id: 12 }, { kind: "own", id: 501 }, { kind: "label", id: 10 }, { kind: "label", id: 11 }], hidden: [] });
  });

  it("a reordered set of the label's photos is a change", () => {
    const list = makeHero(inherited(), "label-11");
    expect(layoutFor(list, [], order)).toEqual({ order: [{ kind: "label", id: 11 }, { kind: "label", id: 10 }, { kind: "label", id: 12 }], hidden: [] });
  });

  it("leaves out new photos whose upload gave no id, but still saves the hidden ones", () => {
    const list = hidePhoto(addPhoto(inherited(), photo("n1"), existingLabel), "label-10");
    expect(layoutFor(list, [], order)).toEqual({ order: [{ kind: "label", id: 11 }, { kind: "label", id: 12 }], hidden: [10] });
  });

  it("maps the new bottle photos to their ids in the order they were posted", () => {
    const list = hidePhoto(addPhoto(addPhoto(inherited(), photo("n1"), existingLabel), photo("n2"), existingLabel), "label-12");
    expect(layoutFor(list, [901, 902], order)).toEqual({ order: [{ kind: "own", id: 901 }, { kind: "own", id: 902 }, { kind: "label", id: 10 }, { kind: "label", id: 11 }], hidden: [12] });
  });
});

describe("planPhotoSave", () => {
  const editBottle = { newLabel: false, editing: true, bottleOpen: true };
  const editLabel = { newLabel: false, editing: true, bottleOpen: false };
  const label = [
    { id: 10, filePath: "l10.jpg", thumbPath: "l10-thumb.jpg" },
    { id: 11, filePath: "l11.jpg", thumbPath: null },
  ];
  const own = [{ id: 10, filePath: "b10.jpg", thumbPath: null }];
  const originalWithUploads = storedSlotPhotos(label.slice(0, 1), []);
  const filePhoto: SlotPhoto = {
    ...photo("file"),
    source: { kind: "file", file: new File(["x"], "label.jpg", { type: "image/jpeg" }) },
    attach: "label",
  };
  const stagedPhoto = photo("staged");
  const currentWithUploads = [filePhoto, stagedPhoto, ...originalWithUploads];

  it("planPhotoSave plans uploads for new files and staged links by attach side", () => {
    expect(planPhotoSave(originalWithUploads, currentWithUploads, existingLabel)).toEqual({
      uploadToLabel: [filePhoto], uploadToBottle: [stagedPhoto], removeLabelPhotoIds: [], deleteBottleImageIds: [],
      labelToBottle: [], bottleToLabel: [], labelHeroId: null, layout: null,
    });
  });

  it("uploads are also planned when editing", () => {
    const plan = planPhotoSave(originalWithUploads, currentWithUploads, editBottle);
    expect(plan.uploadToLabel).toEqual([filePhoto]);
    expect(plan.uploadToBottle).toEqual([stagedPhoto]);
  });

  it("an unchanged list plans nothing", () => {
    const original = storedSlotPhotos(label, own);
    expect(original).toEqual([
      { id: "bottle-10", source: { kind: "bottleImage", imageId: 10 }, previewUrl: "/api/images/b10.jpg", attach: "bottle" },
      { id: "label-10", source: { kind: "label", photoId: 10 }, previewUrl: "/api/images/l10-thumb.jpg", attach: "label" },
      { id: "label-11", source: { kind: "label", photoId: 11 }, previewUrl: "/api/images/l11.jpg", attach: "label" },
    ]);
    expect(planPhotoSave(original, original.map((item) => ({ ...item })), editBottle)).toEqual({
      uploadToLabel: [], uploadToBottle: [], removeLabelPhotoIds: [], deleteBottleImageIds: [],
      labelToBottle: [], bottleToLabel: [], labelHeroId: null, layout: null,
    });
  });

  it("removing a stored label photo plans removeLabelPhotoIds", () => {
    const original = storedSlotPhotos(label, own);
    const current = removePhoto(original, "label-10", editBottle);
    expect(planPhotoSave(original, current, editBottle).removeLabelPhotoIds).toEqual([10]);
  });

  it("removing a stored bottle image plans deleteBottleImageIds", () => {
    const original = storedSlotPhotos(label, own);
    const current = removePhoto(original, "bottle-10", editBottle);
    expect(planPhotoSave(original, current, editBottle).deleteBottleImageIds).toEqual([10]);
  });

  it("To bottle on a label photo plans labelToBottle, not a removal", () => {
    const original = storedSlotPhotos(label, own);
    const current = setAttach(original, "label-10", "bottle", editBottle);
    const plan = planPhotoSave(original, current, editBottle);
    expect(plan.labelToBottle).toEqual([10]);
    expect(plan.removeLabelPhotoIds).toEqual([]);
  });

  it("a label photo moved to the bottle and then removed is planned as a removal, not a move", () => {
    const original = storedSlotPhotos(label, own);
    const moved = setAttach(original, "label-10", "bottle", editBottle);
    const current = removePhoto(moved, "label-10", editBottle);
    const plan = planPhotoSave(original, current, editBottle);
    expect(plan.removeLabelPhotoIds).toEqual([10]);
    expect(plan.labelToBottle).toEqual([]);
  });

  it("a moved photo does not disturb the layout of the photos that stay", () => {
    const original = storedSlotPhotos(label, own);
    const [bottleImage, movedLabel, retainedLabel] = setAttach(original, "label-10", "bottle", editBottle);
    const current = [retainedLabel!, movedLabel!, bottleImage!];
    const plan = planPhotoSave(original, current, editBottle);
    expect(plan.labelToBottle).toEqual([10]);
    // The moved photo stands where it was put, as a placeholder for the image it becomes.
    expect(plan.layout).toEqual({ order: [{ kind: "label", id: 11 }, { kind: "own", id: -1 }, { kind: "own", id: 10 }], hidden: [] });
  });

  it("To label on a bottle image plans bottleToLabel", () => {
    const original = storedSlotPhotos(label, own);
    const current = setAttach(original, "bottle-10", "label", editBottle);
    expect(planPhotoSave(original, current, editBottle).bottleToLabel).toEqual([10]);
  });

  it("Set as hero with a bottle open changes the layout order, never labelHeroId", () => {
    const original = storedSlotPhotos(label, own);
    const plan = planPhotoSave(original, makeHero(original, "label-11"), editBottle);
    expect(plan.layout).toEqual({ order: [{ kind: "label", id: 11 }, { kind: "own", id: 10 }, { kind: "label", id: 10 }], hidden: [] });
    expect(plan.labelHeroId).toBeNull();
  });

  it("Set as hero with no bottle open sets labelHeroId", () => {
    const original = storedSlotPhotos(label, []);
    const plan = planPhotoSave(original, makeHero(original, "label-11"), editLabel);
    expect(plan.labelHeroId).toBe(11);
    expect(plan.layout).toBeNull();
  });

  it("hiding a label photo plans a layout with it hidden", () => {
    const original = storedSlotPhotos(label, own);
    const plan = planPhotoSave(original, hidePhoto(original, "label-10"), editBottle);
    expect(plan.layout).toEqual({ order: [{ kind: "own", id: 10 }, { kind: "label", id: 11 }], hidden: [10] });
    expect(plan.removeLabelPhotoIds).toEqual([]);
  });

  it("the add-page rules are unchanged (no ctx.editing: a label photo can only be hidden)", () => {
    const original = inheritedPhotos(label);
    expect(removePhoto(original, "label-10", existingLabel)).toEqual(original);
    expect(setAttach(original, "label-10", "bottle", existingLabel)).toEqual(original);
    expect(hidePhoto(original, "label-10")[0]?.hidden).toBe(true);
    const current = makeHero(original, "label-11");
    expect(current[0]?.id).toBe("label-11");
    expect(current[0]?.hero).toBeUndefined();
    expect(planPhotoSave(original, current, existingLabel).labelHeroId).toBeNull();
  });

  it("without ctx.editing a stored bottle image can be neither removed nor re-attached", () => {
    const list = storedSlotPhotos([], own);
    const ctx = { newLabel: false, editing: true };
    expect(removePhoto(list, "bottle-10")).toEqual(list);
    expect(setAttach(list, "bottle-10", "label")).toEqual(list);
    expect(removePhoto(list, "bottle-10", ctx)).toEqual([]);
    expect(setAttach(list, "bottle-10", "label", ctx)).toEqual([{ ...list[0]!, attach: "label" }]);
  });
});

describe("savedSlotPhotos", () => {
  const photo = (kind: "own" | "label" | "vintage", id: number) => ({ ref: { kind, id }, filePath: `p${id}.jpg`, thumbPath: null, isCutout: null, caption: null, photoKind: null, note: null });

  it("lists the shown photos in the saved order, then the hidden label photos tagged hidden, and skips a vintage's", () => {
    const list = savedSlotPhotos([photo("label", 2), photo("vintage", 9), photo("own", 5), photo("label", 1)], [photo("label", 3)]);
    expect(list.map((item) => [item.id, item.attach, item.hidden ?? false])).toEqual([
      ["label-2", "label", false], ["bottle-5", "bottle", false], ["label-1", "label", false], ["label-3", "label", true],
    ]);
  });

  it("plans nothing when the stored layout is left as it is, even a custom one", () => {
    const original = savedSlotPhotos([photo("label", 2), photo("own", 5), photo("label", 1)], [photo("label", 3)]);
    const plan = planPhotoSave(original, original.map((item) => ({ ...item })), { newLabel: false, editing: true, bottleOpen: true });
    expect(plan).toEqual({ uploadToLabel: [], uploadToBottle: [], removeLabelPhotoIds: [], deleteBottleImageIds: [], labelToBottle: [], bottleToLabel: [], labelHeroId: null, layout: null });
  });
});

describe("vintageCarry", () => {
  const photo = (kind: "own" | "label" | "vintage", id: number) => ({ ref: { kind, id }, filePath: `p${id}.jpg`, thumbPath: null, isCutout: null, caption: null, photoKind: null, note: null });
  it("says where the vintage photo stands among the shown photos, or that it is hidden, or null", () => {
    expect(vintageCarry([photo("own", 5), photo("vintage", 9), photo("label", 1)], [])).toEqual({ id: 9, position: 1, hidden: false });
    expect(vintageCarry([photo("label", 1)], [photo("vintage", 9)])).toEqual({ id: 9, position: 0, hidden: true });
    expect(vintageCarry([photo("label", 1)], [])).toBeNull();
  });

  describe("a bottle's new photo and the layout", () => {
    const editBottle = { newLabel: false, editing: true, bottleOpen: true };
    const label = [{ id: 10, filePath: "l10.jpg", thumbPath: null }, { id: 11, filePath: "l11.jpg", thumbPath: null }];
    const stored = storedSlotPhotos(label, [{ id: 10, filePath: "b10.jpg", thumbPath: null }, { id: 11, filePath: "b11.jpg", thumbPath: null }]);
    const upload: SlotPhoto = { id: "new", source: { kind: "file", file: new File(["x"], "new.jpg", { type: "image/jpeg" }) }, previewUrl: "/previews/new", attach: "bottle" };
    const NEW = { kind: "own", id: -1 };

    it("a new photo made the hero plans a layout with the new photo first (a placeholder for its id)", () => {
      const current = makeHero(addPhoto(stored, upload, editBottle), "new");
      expect(planPhotoSave(stored, current, editBottle).layout).toEqual({
        order: [NEW, { kind: "own", id: 10 }, { kind: "own", id: 11 }, { kind: "label", id: 10 }, { kind: "label", id: 11 }], hidden: [],
      });
    });

    it("a new photo left where it is added (after the own photos) plans no layout", () => {
      expect(planPhotoSave(stored, addPhoto(stored, upload, editBottle), editBottle).layout).toBeNull();
      // Nor when the bottle has no photo of its own yet.
      const labelOnly = storedSlotPhotos(label, []);
      expect(planPhotoSave(labelOnly, addPhoto(labelOnly, upload, editBottle), editBottle).layout).toBeNull();
    });

    it("with a saved layout a new photo lands after every placed photo, so one shown before a label photo plans a layout", () => {
      const saved = { ...editBottle, savedLayout: true };
      const one = storedSlotPhotos(label, [{ id: 10, filePath: "b10.jpg", thumbPath: null }]);
      const middle = addPhoto(one, upload, saved);
      expect(planPhotoSave(one, middle, saved).layout?.order).toEqual([{ kind: "own", id: 10 }, NEW, { kind: "label", id: 10 }, { kind: "label", id: 11 }]);
      // Last, it is where an unplaced photo ends up: nothing to write. Without a saved layout the default order puts it before the label's.
      expect(planPhotoSave(one, [...one, upload], saved).layout).toBeNull();
      expect(planPhotoSave(one, middle, { ...editBottle, savedLayout: false }).layout).toBeNull();
    });

    it("a label photo moved To bottle and made the hero plans a layout with a placeholder for the image it becomes", () => {
      const one = storedSlotPhotos(label, [{ id: 10, filePath: "b10.jpg", thumbPath: null }]);
      const moved = setAttach(one, "label-10", "bottle", editBottle);
      expect(planPhotoSave(one, moved, editBottle).layout).toBeNull();
      const hero = makeHero(moved, "label-10");
      expect(planPhotoSave(one, hero, editBottle).layout?.order).toEqual([NEW, { kind: "own", id: 10 }, { kind: "label", id: 11 }]);
    });

    it("transferred photos are numbered before uploads, as applyPhotoPlan makes them", () => {
      const one = storedSlotPhotos(label, [{ id: 10, filePath: "b10.jpg", thumbPath: null }]);
      const moved = setAttach(addPhoto(one, upload, editBottle), "label-10", "bottle", editBottle);
      const plan = planPhotoSave(one, makeHero(moved, "new"), editBottle);
      expect(plan.layout?.order).toEqual([{ kind: "own", id: -2 }, { kind: "own", id: 10 }, { kind: "own", id: -1 }, { kind: "label", id: 11 }]);
    });

    it("with a bottle open, a new photo sent To label and made the hero leads the bottle's order and does not change the label's hero", () => {
      const labelUpload = (list: SlotPhoto[]) => setAttach(list, "new", "label", editBottle);
      const one = storedSlotPhotos(label, [{ id: 10, filePath: "b10.jpg", thumbPath: null }]);
      const current = makeHero(labelUpload(addPhoto(one, upload, editBottle)), "new");
      const plan = planPhotoSave(one, current, editBottle);
      expect(plan.uploadToLabel.map((item) => item.hero)).toEqual([undefined]);
      expect(plan.labelHeroId).toBeNull();
      expect(plan.layout?.order).toEqual([{ kind: "label", id: -1 }, { kind: "own", id: 10 }, { kind: "label", id: 10 }, { kind: "label", id: 11 }]);
      // Left at the end (where an unplaced label photo lands) it needs no layout.
      expect(planPhotoSave(one, labelUpload([...one, upload]), editBottle).layout).toBeNull();
    });

    it("a stored own photo sent To label stands in the layout as a label placeholder, so it keeps its place", () => {
      const two = storedSlotPhotos(label, [{ id: 10, filePath: "b10.jpg", thumbPath: null }, { id: 11, filePath: "b11.jpg", thumbPath: null }]);
      const sent = setAttach(two, "bottle-10", "label", editBottle);
      const plan = planPhotoSave(two, makeHero(sent, "bottle-10"), editBottle);
      expect(plan.bottleToLabel).toEqual([10]);
      expect(plan.layout?.order).toEqual([{ kind: "label", id: -1 }, { kind: "own", id: 11 }, { kind: "label", id: 10 }, { kind: "label", id: 11 }]);
      // Numbered ahead of uploads for the label, as applyPhotoPlan moves before it uploads.
      const both = planPhotoSave(two, [...makeHero(sent, "bottle-10"), { ...upload, attach: "label" as const }], editBottle);
      expect(both.layout?.order.filter((ref) => ref.kind === "label" && ref.id < 0)).toEqual([{ kind: "label", id: -1 }, { kind: "label", id: -2 }]);
    });

    it("a new photo moved ahead of one of two own photos plans where it stands", () => {
      const added = addPhoto(stored, upload, editBottle);
      const current = [added[0]!, added[2]!, added[1]!, ...added.slice(3)];
      expect(planPhotoSave(stored, current, editBottle).layout?.order.slice(0, 3)).toEqual([{ kind: "own", id: 10 }, NEW, { kind: "own", id: 11 }]);
    });
  });
});

describe("planPhotoSave: hero and order on the Add page of an existing label", () => {
  const stored = inheritedPhotos([{ id: 10, filePath: "l10.jpg", thumbPath: null }, { id: 11, filePath: "l11.jpg", thumbPath: null }]);
  const upload: SlotPhoto = { id: "new", source: { kind: "file", file: new File(["x"], "n.jpg") }, previewUrl: "/p", attach: "label" };
  const existing = { newLabel: false, editing: false, bottleOpen: false };

  it("never promotes the shared label's hero: a label upload goes up with no hero flag", () => {
    const plan = planPhotoSave([], makeHero([...stored, upload], "new"), existing);
    expect(plan.uploadToLabel.map((item) => item.hero)).toEqual([undefined]);
    const back = planPhotoSave([], makeHero(makeHero([...stored, upload], "new"), "label-10"), existing);
    expect(back.uploadToLabel.map((item) => item.hero)).toEqual([undefined]);
  });

  it("a new label still promotes the first upload that was made the hero", () => {
    const two: SlotPhoto = { ...upload, id: "two" };
    const plan = planPhotoSave([], makeHero([upload, two], "two"), { newLabel: true, editing: false, bottleOpen: false });
    expect(plan.uploadToLabel.map((item) => [item.id, item.hero])).toEqual([["two", true], ["new", undefined]]);
  });

  it("layoutFor places a label upload by the id the label route gave it", () => {
    const current = makeHero([...stored, upload], "new");
    const order = layoutFor(current, [], [10, 11], undefined, new Map([["new", { kind: "label", id: 77 }]]))?.order;
    expect(order).toEqual([{ kind: "label", id: 77 }, { kind: "label", id: 10 }, { kind: "label", id: 11 }]);
    // Left last it is where the default puts it.
    expect(layoutFor([...stored, upload], [], [10, 11], undefined, new Map([["new", { kind: "label", id: 77 }]]))).toBeNull();
  });
});

/** What the planner decides for the hero and the order, pinned so a later edit that changes one of these fails here. */
describe("planPhotoSave: hero and order, pinned", () => {
  const label = [{ id: 10, filePath: "l10.jpg", thumbPath: null }, { id: 11, filePath: "l11.jpg", thumbPath: null }];
  const own = [{ id: 20, filePath: "b20.jpg", thumbPath: null }];
  const up = (id: string, attach: "bottle" | "label"): SlotPhoto => ({ id, source: { kind: "file", file: new File(["x"], `${id}.jpg`) }, previewUrl: "/p", attach });
  const page = { newLabel: false, editing: true, bottleOpen: false };
  const bottle = { newLabel: false, editing: true, bottleOpen: true };

  it("label page: reselecting the stored hero changes nothing; a new last upload is no hero; a new hero upload is; removing the stored hero plans only the removal (the label promotes its next photo itself)", () => {
    const start = storedSlotPhotos(label, []);
    const hero = (list: SlotPhoto[], id: string) => makeHero(list, id);
    expect(planPhotoSave(start, hero(start, "label-10"), page)).toMatchObject({ labelHeroId: null, uploadToLabel: [] });
    const added = addPhoto(start, up("u", "label"), { ...page, newLabel: true });
    expect(planPhotoSave(start, added, page)).toMatchObject({ labelHeroId: null, uploadToLabel: [expect.objectContaining({ id: "u" })] });
    expect(planPhotoSave(start, added, page).uploadToLabel[0]!.hero).toBeUndefined();
    expect(planPhotoSave(start, hero(added, "u"), page).uploadToLabel[0]!.hero).toBe(true);
    expect(planPhotoSave(start, removePhoto(start, "label-10", page), page)).toMatchObject({ removeLabelPhotoIds: [10], labelHeroId: null });
  });

  it("bottle open: reselecting the first photo, a last upload and an upload made the hero", () => {
    const start = storedSlotPhotos(label, own);
    expect(planPhotoSave(start, makeHero(start, "bottle-20"), bottle).layout).toBeNull();
    const added = addPhoto(start, up("u", "bottle"), bottle);
    expect(planPhotoSave(start, added, bottle).layout).toBeNull();
    expect(planPhotoSave(start, makeHero(added, "u"), bottle).layout?.order[0]).toEqual({ kind: "own", id: -1 });
    expect(planPhotoSave(start, makeHero(added, "u"), bottle).labelHeroId).toBeNull();
  });

  it("bottle open: removing the bottle's own photo plans its deletion and keeps the label's order", () => {
    const start = storedSlotPhotos(label, own);
    const plan = planPhotoSave(start, removePhoto(start, "bottle-20", bottle), bottle);
    expect(plan.deleteBottleImageIds).toEqual([20]);
    expect(plan.layout).toBeNull();
  });
});
