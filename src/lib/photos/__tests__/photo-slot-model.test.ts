import { describe, expect, it } from "vitest";
import {
  addPhoto, bottlePhotos, heroWouldChange, labelPhotos, makeHero, removePhoto, setAttach,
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
