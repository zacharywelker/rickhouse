import { describe, expect, it } from "vitest";
import {
  type LabelPhotoItem,
  type LayoutRow,
  type OwnPhoto,
  hide,
  moveFirst,
  moveTo,
  orderBottlePhotos,
  pickHero,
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

const row = (kind: "own" | "label", id: number, position: number, hidden = false): LayoutRow => ({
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

const keys = (list: { ref: { kind: "own" | "label"; id: number } }[]) =>
  list.map((photo) => refKey(photo.ref));

describe("photo layout", () => {
  it("with no layout rows the order is own photos (primary first, then sort order, then id) then the label's (hero first, then sort order, then id)", () => {
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), []);
    expect(keys(shown)).toEqual(DEFAULT_KEYS);
    expect(hidden).toEqual([]);
    expect(shown[0]).toMatchObject({ filePath: "own-2.jpg", photoKind: "catalog" });
    expect(shown[3]).toMatchObject({ filePath: "label-11.jpg", photoKind: null });
  });

  it("layout rows come first in position order, then photos with no row in the default order", () => {
    const layout = [row("label", 12, 0), row("own", 1, 1)];
    const { shown } = orderBottlePhotos(ownSet(), labelSet(), layout);
    expect(keys(shown)).toEqual(["label:12", "own:1", "own:2", "own:3", "label:11", "label:10"]);
  });

  it("a label photo added after a layout exists is last", () => {
    const layout = [row("own", 2, 0), row("own", 3, 1), row("own", 1, 2), row("label", 10, 3)];
    const { shown } = orderBottlePhotos(ownSet(), labelSet(), layout);
    expect(keys(shown)).toEqual(["own:2", "own:3", "own:1", "label:10", "label:11", "label:12"]);
    expect(keys(shown).at(-1)).toBe("label:12");
  });

  it("hidden layout rows go to hidden and never to shown", () => {
    const layout = [row("label", 12, 0, true), row("own", 1, 1)];
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), layout);
    expect(keys(hidden)).toEqual(["label:12"]);
    expect(keys(shown)).not.toContain("label:12");
    expect(keys(shown)).toEqual(["own:1", "own:2", "own:3", "label:11", "label:10"]);
  });

  it("a layout row for a photo that no longer exists is ignored", () => {
    const layout = [row("own", 99, 0), row("label", 77, 1), row("own", 1, 2)];
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), layout);
    expect(keys(shown)).toEqual(["own:1", "own:2", "own:3", "label:11", "label:12", "label:10"]);
    expect(hidden).toEqual([]);
  });

  it("a hidden flag on an own photo is ignored (own photos cannot be hidden)", () => {
    const layout = [row("own", 2, 0, true)];
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), layout);
    expect(hidden).toEqual([]);
    expect(keys(shown)[0]).toBe("own:2");
    expect(keys(shown)).toContain("own:2");
  });

  it("an own photo and a label photo with the same id are different photos", () => {
    const { shown, hidden } = orderBottlePhotos(
      [own(5)],
      [label(5, { isHero: true })],
      [row("label", 5, 0, true)],
    );
    expect(hidden).toHaveLength(1);
    expect(refKey(hidden[0]!.ref)).toBe("label:5");
    expect(keys(shown)).toEqual(["own:5"]);
  });

  it("moveFirst moves a shown photo to the front and changes nothing for an unknown ref", () => {
    const { shown } = orderBottlePhotos(ownSet(), labelSet(), []);
    expect(keys(moveFirst(shown, { kind: "label", id: 12 }))).toEqual([
      "label:12", "own:2", "own:3", "own:1", "label:11", "label:10",
    ]);
    expect(keys(moveFirst(shown, { kind: "own", id: 99 }))).toEqual(DEFAULT_KEYS);
  });

  it("moveTo reorders and ignores out-of-range moves", () => {
    const { shown } = orderBottlePhotos(ownSet(), labelSet(), []);
    expect(keys(moveTo(shown, 0, 2))).toEqual(["own:3", "own:1", "own:2", "label:11", "label:12", "label:10"]);
    expect(keys(moveTo(shown, 6, 0))).toEqual(DEFAULT_KEYS);
    expect(keys(moveTo(shown, 0, 6))).toEqual(DEFAULT_KEYS);
    expect(keys(moveTo(shown, -1, 0))).toEqual(DEFAULT_KEYS);
    expect(keys(moveTo(shown, 2, 2))).toEqual(DEFAULT_KEYS);
  });

  it("hide moves a label photo from shown to hidden and never hides an own photo with the same id", () => {
    const sameIds = orderBottlePhotos([own(10)], [label(10)], []);
    const result = hide(sameIds.shown, sameIds.hidden, 10);
    expect(keys(result.hidden)).toEqual(["label:10"]);
    expect(keys(result.shown)).toEqual(["own:10"]);

    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), []);
    const next = hide(shown, hidden, 11);
    expect(keys(next.shown)).toEqual(["own:2", "own:3", "own:1", "label:12", "label:10"]);
    expect(keys(next.hidden)).toEqual(["label:11"]);

    const unknown = hide(shown, hidden, 99);
    expect(keys(unknown.shown)).toEqual(DEFAULT_KEYS);
    expect(unknown.hidden).toEqual([]);
  });

  it("unhide appends to shown", () => {
    const shown = orderBottlePhotos([own(1)], [], []).shown;
    const hiddenList = orderBottlePhotos([], [label(12)], [row("label", 12, 0, true)]).hidden;
    const result = unhide(shown, hiddenList, 12);
    expect(keys(result.shown)).toEqual(["own:1", "label:12"]);
    expect(result.hidden).toEqual([]);
    expect(keys(unhide(shown, hiddenList, 99).shown)).toEqual(["own:1"]);
  });

  it("toLayout gives the shown order then the hidden label ids", () => {
    const { shown, hidden } = orderBottlePhotos(ownSet(), labelSet(), [row("label", 12, 0, true)]);
    expect(toLayout(shown, hidden)).toEqual({
      order: [
        { kind: "own", id: 2 },
        { kind: "own", id: 3 },
        { kind: "own", id: 1 },
        { kind: "label", id: 11 },
        { kind: "label", id: 10 },
      ],
      hidden: [12],
    });
  });

  it("no input list is mutated", () => {
    const ownInput = ownSet();
    const labelInput = labelSet();
    const layout = [row("label", 12, 0), row("own", 1, 1, true), row("label", 10, 2, true)];
    const snapshot = structuredClone({ ownInput, labelInput, layout });

    const { shown, hidden } = orderBottlePhotos(ownInput, labelInput, layout);
    const shownSnapshot = structuredClone(shown);
    const hiddenSnapshot = structuredClone(hidden);
    moveFirst(shown, { kind: "own", id: 3 });
    moveTo(shown, 0, 3);
    hide(shown, hidden, 11);
    unhide(shown, hidden, 10);
    toLayout(shown, hidden);

    expect({ ownInput, labelInput, layout }).toEqual(snapshot);
    expect(shown).toEqual(shownSnapshot);
    expect(hidden).toEqual(hiddenSnapshot);
  });
});

describe("pickHero", () => {
  const own = (id: number, over: Partial<OwnPhoto> = {}): OwnPhoto => ({ id, filePath: `o${id}.jpg`, thumbPath: `to${id}.jpg`, isCutout: null, isPrimary: false, sortOrder: id, caption: null, photoKind: "life", ...over });
  const lab = (id: number, over: Partial<LabelPhotoItem> = {}): LabelPhotoItem => ({ id, filePath: `l${id}.jpg`, thumbPath: `tl${id}.jpg`, isCutout: null, isHero: false, sortOrder: id, caption: null, ...over });
  const vintage = { filePath: "v.jpg", thumbPath: "tv.jpg", isCutout: true };
  const heroKey = (hero: ReturnType<typeof pickHero>) => (hero === null ? null : hero.kind === "photo" ? refKey(hero.photo.ref) : "vintage");

  it("with no layout the bottle's own photo comes before its vintage's, and its vintage's before its label's", () => {
    const withOwn = orderBottlePhotos([own(1)], [lab(1, { isHero: true })], []);
    expect(heroKey(pickHero(withOwn.shown, [], vintage))).toBe("own:1");
    const noOwn = orderBottlePhotos([], [lab(1, { isHero: true })], []);
    expect(heroKey(pickHero(noOwn.shown, [], vintage))).toBe("vintage");
    expect(heroKey(pickHero(noOwn.shown, [], null))).toBe("label:1");
  });

  it("a photo the person placed beats the vintage and the bottle's other photos", () => {
    const layout = [{ ref: { kind: "label" as const, id: 2 }, position: 0, hidden: false }];
    const { shown } = orderBottlePhotos([own(1)], [lab(1, { isHero: true }), lab(2)], layout);
    expect(heroKey(pickHero(shown, layout, vintage))).toBe("label:2");
  });

  it("a hidden label photo is never the hero, and with nothing else the vintage is", () => {
    const layout = [{ ref: { kind: "label" as const, id: 1 }, position: 0, hidden: true }];
    const { shown } = orderBottlePhotos([], [lab(1, { isHero: true })], layout);
    expect(shown).toEqual([]);
    expect(heroKey(pickHero(shown, layout, vintage))).toBe("vintage");
    expect(pickHero(shown, layout, null)).toBeNull();
  });

  it("a vintage with no photo is ignored", () => {
    const { shown } = orderBottlePhotos([], [lab(1)], []);
    expect(heroKey(pickHero(shown, [], { filePath: null, thumbPath: null, isCutout: null }))).toBe("label:1");
  });

  it("a placed own photo that is not first in the list still beats the vintage, and unplaced photos follow the default order", () => {
    const layout = [{ ref: { kind: "own" as const, id: 2 }, position: 0, hidden: false }];
    const { shown } = orderBottlePhotos([own(1, { isPrimary: true }), own(2)], [], layout);
    expect(heroKey(pickHero(shown, layout, vintage))).toBe("own:2");
  });
});
