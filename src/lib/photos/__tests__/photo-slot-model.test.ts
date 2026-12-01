import { describe, expect, it } from "vitest";
import {
  addPhoto, bottlePhotos, labelPhoto, makeHero, removePhoto, setAttach,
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
  it("defaults only the first new-label photo to label", () => {
    const first = addPhoto([], photo("a"), newLabel);
    expect(first.map((item) => item.attach)).toEqual(["label"]);
    const second = addPhoto(first, photo("b"), newLabel);
    expect(second.map((item) => item.attach)).toEqual(["label", "bottle"]);
    const third = addPhoto(second, photo("c"), newLabel);
    expect(ids(third)).toEqual(["a", "b", "c"]);
    expect(third.map((item) => item.attach)).toEqual(["label", "bottle", "bottle"]);
    expect(labelPhoto(third)).toEqual({ ...photo("a"), attach: "label" });
    expect(ids(bottlePhotos(third))).toEqual(["b", "c"]);
  });

  it("defaults the next addition to label when all existing photos are bottle-only", () => {
    const list = setAttach(addPhoto([], photo("a"), newLabel), "a", "bottle");
    expect(labelPhoto(list)).toBeUndefined();
    expect(labelPhoto(addPhoto(list, photo("b"), newLabel))?.id).toBe("b");
  });

  it("defaults an existing-label addition to bottle", () => {
    const list = addPhoto([], photo("a"), existingLabel);
    expect(list).toEqual([photo("a")]);
    expect(labelPhoto(list)).toBeUndefined();
    expect(addPhoto(photos(), photo("e"), existingLabel).at(-1)?.attach).toBe("bottle");
  });

  it("demotes other label photos when attaching a photo to label", () => {
    const result = setAttach(photos(), "b", "label");
    expect(result).toEqual([photo("a"), { ...photo("b"), attach: "label" }, photo("c"), photo("d")]);
    expect(result.filter((item) => item.attach === "label")).toHaveLength(1);
  });

  it("changes only the selected photo when attaching to bottle", () => {
    expect(setAttach(photos(), "a", "bottle")).toEqual(photos().map((item) => ({ ...item, attach: "bottle" })));
    expect(setAttach(photos(), "b", "bottle")).toEqual(photos());
  });

  it("makes a new-label hero the label photo and preserves the rest's order", () => {
    const result = makeHero(photos(), "c", newLabel);
    expect(ids(result)).toEqual(["c", "a", "b", "d"]);
    expect(result).toEqual([{ ...photo("c"), attach: "label" }, photo("a"), photo("b"), photo("d")]);
    expect(makeHero([photo("a"), photo("b")], "a", newLabel)[0]?.attach).toBe("label");
  });

  it("only reorders an existing-label hero", () => {
    expect(makeHero(photos(), "c", existingLabel)).toEqual([
      photo("c"), { ...photo("a"), attach: "label" }, photo("b"), photo("d"),
    ]);
  });

  it("removes photos without changing remaining attachments", () => {
    const result = removePhoto(photos(), "a");
    expect(result).toEqual([photo("b"), photo("c"), photo("d")]);
    expect(labelPhoto(result)).toBeUndefined();
    expect(labelPhoto(addPhoto(result, photo("e"), newLabel))?.id).toBe("e");
    expect(labelPhoto(setAttach(result, "c", "label"))?.id).toBe("c");
    expect(removePhoto(photos(), "c")).toEqual([photos()[0], photo("b"), photo("d")]);
    expect(removePhoto(photos(), "missing")).toEqual(photos());
  });

  it("leaves unknown IDs unchanged, including label attachments", () => {
    expect(setAttach(photos(), "missing", "label")).toEqual(photos());
    expect(setAttach(photos(), "missing", "bottle")).toEqual(photos());
    expect(makeHero(photos(), "missing", newLabel)).toEqual(photos());
    expect(makeHero(photos(), "missing", existingLabel)).toEqual(photos());
  });

  it("selects the first label photo and bottle photos in list order", () => {
    const list = [photo("a"), { ...photo("b"), attach: "label" as const }, { ...photo("c"), attach: "label" as const }, photo("d")];
    expect(labelPhoto(list)).toEqual(list[1]);
    expect(ids(bottlePhotos(list))).toEqual(["a", "d"]);
    expect(labelPhoto([])).toBeUndefined();
    expect(bottlePhotos([])).toEqual([]);
  });

  it("never mutates frozen inputs and returns new photo objects", () => {
    const snapshot = photos();
    const list = Object.freeze(photos().map((item) => Object.freeze({
      ...item, source: Object.freeze(item.source),
    })));
    const addition = Object.freeze(photo("e"));
    const results = [
      addPhoto(list, addition, newLabel), setAttach(list, "b", "label"),
      setAttach(list, "a", "bottle"), makeHero(list, "c", newLabel),
      makeHero(list, "c", existingLabel), removePhoto(list, "a"), bottlePhotos(list),
      setAttach(list, "missing", "label"), makeHero(list, "missing", newLabel),
      removePhoto(list, "missing"), makeHero(list, "a", existingLabel),
      setAttach(list, "b", "bottle"),
    ];
    expect(labelPhoto(list)).toEqual(snapshot[0]);
    expect(labelPhoto(list)).not.toBe(list[0]);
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
    for (const result of [setAttach(list, "missing", "label"), makeHero(list, "missing", newLabel), removePhoto(list, "missing"), bottlePhotos(list)]) {
      expect(result).toEqual([]);
      expect(result).not.toBe(list);
    }
  });
});
