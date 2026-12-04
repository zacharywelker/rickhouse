import { describe, expect, it } from "vitest";
import {
  type LabelPhotoItem,
  type LayoutRow,
  type OwnPhoto,
  type PhotoRef,
  type VintageItem,
  hide,
  moveFirst,
  moveTo,
  orderBottlePhotos,
  refKey,
  toLayout,
  unhide,
} from "../photo-layout";

const own = (id: number, overrides: Partial<OwnPhoto> = {}): OwnPhoto => ({
  id,
  filePath: `own-${id}.jpg`,
  thumbPath: null,
  isCutout: null,
  isPrimary: false,
  sortOrder: 0,
  caption: null,
  photoKind: "life",
  ...overrides,
});

const label = (id: number, overrides: Partial<LabelPhotoItem> = {}): LabelPhotoItem => ({
  id,
  filePath: `label-${id}.jpg`,
  thumbPath: null,
  isCutout: null,
  isHero: false,
  sortOrder: 0,
  caption: null,
  ...overrides,
});

const vintageItem = (overrides: Partial<VintageItem> = {}): VintageItem => ({
  id: 7,
  name: "Vintage 2023",
  filePath: "vintage-7.jpg",
  thumbPath: null,
  isCutout: null,
  ...overrides,
});

const row = (kind: PhotoRef["kind"], id: number, position: number, hidden = false): LayoutRow => ({
  ref: { kind, id },
  position,
  hidden,
});

// own 2 is primary; own 3 and own 1 follow by sortOrder. label 11 is hero.
const ownSet = (): OwnPhoto[] => [
  own(1, { sortOrder: 2 }),
  own(2, { isPrimary: true, sortOrder: 5, photoKind: "catalog" }),
  own(3, { sortOrder: 1 }),
];
const labelSet = (): LabelPhotoItem[] => [
  label(10, { sortOrder: 2 }),
  label(11, { isHero: true, sortOrder: 9 }),
  label(12, { sortOrder: 1 }),
];
const DEFAULT_KEYS = ["own:2", "own:3", "own:1", "label:11", "label:12", "label:10"];
const WITH_VINTAGE_KEYS = ["own:2", "own:3", "own:1", "vintage:7", "label:11", "label:12", "label:10"];

const keys = (list: { ref: PhotoRef }[]) => list.map((photo) => refKey(photo.ref));

describe("photo layout", () => {
  it("with no layout rows the order is own photos (primary first, then sort order, then id) then the label's (hero first, then sort order, then id)", () => {
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), [], null);
    expect(keys(shown)).toEqual(DEFAULT_KEYS);
    expect(hidden).toEqual([]);
    expect(shown[0]).toMatchObject({ filePath: "own-2.jpg", photoKind: "catalog" });
    expect(shown[3]).toMatchObject({ filePath: "label-11.jpg", photoKind: null });
  });

  it("with no layout the order is own, then the vintage's photo, then the label's", () => {
    const { shown } = orderBottlePhotos(ownSet(), labelSet(), [], vintageItem());
    expect(keys(shown)).toEqual(WITH_VINTAGE_KEYS);
  });

  it("a layout can place the vintage's photo first or last", () => {
    const first = orderBottlePhotos(ownSet(), labelSet(), [row("vintage", 7, 0)], vintageItem());
    expect(keys(first.shown)).toEqual(["vintage:7", "own:2", "own:3", "own:1", "label:11", "label:12", "label:10"]);

    const last = orderBottlePhotos(
      ownSet(),
      labelSet(),
      [
        row("own", 2, 0),
        row("own", 3, 1),
        row("own", 1, 2),
        row("label", 11, 3),
        row("label", 12, 4),
        row("label", 10, 5),
        row("vintage", 7, 6),
      ],
      vintageItem(),
    );
    expect(keys(last.shown)).toHaveLength(7);
    expect(keys(last.shown).at(-1)).toBe("vintage:7");
  });

  it("layout rows come first in position order, then photos with no row in the default order", () => {
    const layout = [row("label", 12, 0), row("own", 1, 1)];
    const { shown } = orderBottlePhotos(ownSet(), labelSet(), layout, null);
    expect(keys(shown)).toEqual(["label:12", "own:1", "own:2", "own:3", "label:11", "label:10"]);
  });

  it("a label photo added after a layout exists is last", () => {
    const layout = [row("own", 2, 0), row("own", 3, 1), row("own", 1, 2), row("label", 10, 3)];
    const { shown } = orderBottlePhotos(ownSet(), labelSet(), layout, null);
    expect(keys(shown)).toEqual(["own:2", "own:3", "own:1", "label:10", "label:11", "label:12"]);
    expect(keys(shown).at(-1)).toBe("label:12");
  });

  it("hidden layout rows go to hidden and never to shown", () => {
    const layout = [row("label", 12, 0, true), row("own", 1, 1)];
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), layout, null);
    expect(keys(hidden)).toEqual(["label:12"]);
    expect(keys(shown)).not.toContain("label:12");
    expect(keys(shown)).toEqual(["own:1", "own:2", "own:3", "label:11", "label:10"]);
  });

  it("a hidden vintage photo goes to hidden", () => {
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), [row("vintage", 7, 0, true)], vintageItem());
    expect(keys(hidden)).toEqual(["vintage:7"]);
    expect(keys(shown)).toEqual(DEFAULT_KEYS);
  });

  it("a vintage row for another release is ignored", () => {
    const layout = [row("vintage", 99, 0), row("vintage", 99, 1, true)];
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), layout, vintageItem());
    expect(keys(shown)).toEqual(WITH_VINTAGE_KEYS);
    expect(hidden).toEqual([]);
  });

  it("a vintage with no photo is not listed", () => {
    const noPhoto = vintageItem({ filePath: null, thumbPath: null });
    const { shown } = orderBottlePhotos(ownSet(), labelSet(), [row("vintage", 7, 0)], noPhoto);
    expect(keys(shown)).toEqual(DEFAULT_KEYS);
    expect(keys(orderBottlePhotos(ownSet(), labelSet(), [], null).shown)).toEqual(DEFAULT_KEYS);

    const thumbOnly = orderBottlePhotos([], [], [], vintageItem({ filePath: null, thumbPath: "vintage-7-thumb.jpg" }));
    expect(thumbOnly.shown[0]).toMatchObject({
      ref: { kind: "vintage", id: 7 },
      filePath: "vintage-7-thumb.jpg",
      thumbPath: "vintage-7-thumb.jpg",
    });
  });

  it("the vintage and a label photo with the same id are different photos", () => {
    const hiddenLabel = orderBottlePhotos([], [label(7)], [row("label", 7, 0, true)], vintageItem());
    expect(keys(hiddenLabel.hidden)).toEqual(["label:7"]);
    expect(keys(hiddenLabel.shown)).toEqual(["vintage:7"]);

    const hiddenVintage = orderBottlePhotos([], [label(7)], [row("vintage", 7, 0, true)], vintageItem());
    expect(keys(hiddenVintage.hidden)).toEqual(["vintage:7"]);
    expect(keys(hiddenVintage.shown)).toEqual(["label:7"]);
  });

  it("a vintage photo carries the vintage's name as its note and no photo kind", () => {
    const { shown } = orderBottlePhotos([own(1)], [label(1)], [], vintageItem());
    const vintagePhoto = shown.find((photo) => photo.ref.kind === "vintage");
    expect(vintagePhoto).toMatchObject({
      note: "Vintage 2023",
      photoKind: null,
      caption: null,
      filePath: "vintage-7.jpg",
      thumbPath: null,
      isCutout: null,
    });
    expect(shown.filter((photo) => photo.ref.kind !== "vintage").map((photo) => photo.note)).toEqual([null, null]);
  });

  it("a layout row for a photo that no longer exists is ignored", () => {
    const layout = [row("own", 99, 0), row("label", 77, 1), row("own", 1, 2)];
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), layout, null);
    expect(keys(shown)).toEqual(["own:1", "own:2", "own:3", "label:11", "label:12", "label:10"]);
    expect(hidden).toEqual([]);
  });

  it("a hidden flag on an own photo is ignored (own photos cannot be hidden)", () => {
    const layout = [row("own", 2, 0, true)];
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), layout, null);
    expect(hidden).toEqual([]);
    expect(keys(shown)[0]).toBe("own:2");
    expect(keys(shown)).toContain("own:2");
  });

  it("an own photo and a label photo with the same id are different photos", () => {
    const { shown, hidden } = orderBottlePhotos([own(5)], [label(5, { isHero: true })], [row("label", 5, 0, true)], null);
    expect(hidden).toHaveLength(1);
    expect(refKey(hidden[0]!.ref)).toBe("label:5");
    expect(keys(shown)).toEqual(["own:5"]);
  });

  it("moveFirst moves a shown photo to the front and changes nothing for an unknown ref", () => {
    const { shown } = orderBottlePhotos(ownSet(), labelSet(), [], null);
    expect(keys(moveFirst(shown, { kind: "label", id: 12 }))).toEqual([
      "label:12", "own:2", "own:3", "own:1", "label:11", "label:10",
    ]);
    expect(keys(moveFirst(shown, { kind: "own", id: 99 }))).toEqual(DEFAULT_KEYS);
  });

  it("moveTo reorders and ignores out-of-range moves", () => {
    const { shown } = orderBottlePhotos(ownSet(), labelSet(), [], null);
    expect(keys(moveTo(shown, 0, 2))).toEqual(["own:3", "own:1", "own:2", "label:11", "label:12", "label:10"]);
    expect(keys(moveTo(shown, 6, 0))).toEqual(DEFAULT_KEYS);
    expect(keys(moveTo(shown, 0, 6))).toEqual(DEFAULT_KEYS);
    expect(keys(moveTo(shown, -1, 0))).toEqual(DEFAULT_KEYS);
    expect(keys(moveTo(shown, 2, 2))).toEqual(DEFAULT_KEYS);
  });

  it("hide moves a label photo from shown to hidden", () => {
    const sameIds = orderBottlePhotos([own(10)], [label(10)], [], null);
    const result = hide(sameIds.shown, sameIds.hidden, { kind: "label", id: 10 });
    expect(keys(result.hidden)).toEqual(["label:10"]);
    expect(keys(result.shown)).toEqual(["own:10"]);

    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), [], null);
    const next = hide(shown, hidden, { kind: "label", id: 11 });
    expect(keys(next.shown)).toEqual(["own:2", "own:3", "own:1", "label:12", "label:10"]);
    expect(keys(next.hidden)).toEqual(["label:11"]);

    const unknown = hide(shown, hidden, { kind: "label", id: 99 });
    expect(keys(unknown.shown)).toEqual(DEFAULT_KEYS);
    expect(unknown.hidden).toEqual([]);
  });

  it("hide and unhide take a ref and never hide an own photo", () => {
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), [], vintageItem());

    const ownHide = hide(shown, hidden, { kind: "own", id: 2 });
    expect(keys(ownHide.shown)).toEqual(WITH_VINTAGE_KEYS);
    expect(ownHide.hidden).toEqual([]);

    const vintageHidden = hide(shown, hidden, { kind: "vintage", id: 7 });
    expect(keys(vintageHidden.hidden)).toEqual(["vintage:7"]);
    expect(keys(vintageHidden.shown)).toEqual(DEFAULT_KEYS);

    const restored = unhide(vintageHidden.shown, vintageHidden.hidden, { kind: "vintage", id: 7 });
    expect(keys(restored.shown)).toEqual([...DEFAULT_KEYS, "vintage:7"]);
    expect(restored.hidden).toEqual([]);

    const ownUnhide = unhide(shown, hidden, { kind: "own", id: 2 });
    expect(keys(ownUnhide.shown)).toEqual(WITH_VINTAGE_KEYS);
    expect(ownUnhide.hidden).toEqual([]);
  });

  it("unhide appends to shown", () => {
    const shown = orderBottlePhotos([own(1)], [], [], null).shown;
    const hiddenList = orderBottlePhotos([], [label(12)], [row("label", 12, 0, true)], null).hidden;
    const result = unhide(shown, hiddenList, { kind: "label", id: 12 });
    expect(keys(result.shown)).toEqual(["own:1", "label:12"]);
    expect(result.hidden).toEqual([]);
    expect(keys(unhide(shown, hiddenList, { kind: "label", id: 99 }).shown)).toEqual(["own:1"]);
  });

  it("toLayout gives the shown order then the hidden label refs", () => {
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), [row("label", 12, 0, true)], null);
    expect(toLayout(shown, hidden)).toEqual({
      order: [
        { kind: "own", id: 2 },
        { kind: "own", id: 3 },
        { kind: "own", id: 1 },
        { kind: "label", id: 11 },
        { kind: "label", id: 10 },
      ],
      hidden: [{ kind: "label", id: 12 }],
    });
  });

  it("toLayout returns refs for the hidden photos", () => {
    const layout = [row("vintage", 7, 0, true), row("label", 12, 1, true)];
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), layout, vintageItem());
    expect(toLayout(shown, hidden)).toEqual({
      order: [
        { kind: "own", id: 2 },
        { kind: "own", id: 3 },
        { kind: "own", id: 1 },
        { kind: "label", id: 11 },
        { kind: "label", id: 10 },
      ],
      hidden: [
        { kind: "vintage", id: 7 },
        { kind: "label", id: 12 },
      ],
    });
  });

  it("the first shown photo is the hero: own beats the vintage beats the label by default, and a placed photo beats all", () => {
    expect(keys(orderBottlePhotos(ownSet(), labelSet(), [], vintageItem()).shown)[0]).toBe("own:2");
    expect(keys(orderBottlePhotos([], labelSet(), [], vintageItem()).shown)[0]).toBe("vintage:7");
    expect(keys(orderBottlePhotos([], labelSet(), [], null).shown)[0]).toBe("label:11");

    const placed = orderBottlePhotos(ownSet(), labelSet(), [row("label", 12, 0)], vintageItem());
    expect(keys(placed.shown)[0]).toBe("label:12");
  });

  it("no input list is mutated", () => {
    const ownInput = ownSet();
    const labelInput = labelSet();
    const layout = [row("label", 12, 0), row("own", 1, 1, true), row("label", 10, 2, true)];
    const snapshot = structuredClone({ ownInput, labelInput, layout });

    const { shown, hidden } = orderBottlePhotos(ownInput, labelInput, layout, null);
    const shownSnapshot = structuredClone(shown);
    const hiddenSnapshot = structuredClone(hidden);
    moveFirst(shown, { kind: "own", id: 3 });
    moveTo(shown, 0, 3);
    hide(shown, hidden, { kind: "label", id: 11 });
    unhide(shown, hidden, { kind: "label", id: 10 });
    toLayout(shown, hidden);

    expect({ ownInput, labelInput, layout }).toEqual(snapshot);
    expect(shown).toEqual(shownSnapshot);
    expect(hidden).toEqual(hiddenSnapshot);
  });
});
