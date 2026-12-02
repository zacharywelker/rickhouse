import { describe, expect, it } from "vitest";
import { galleryAfter, heroOf } from "../label-gallery-model";

type Photo = { id: number; isHero: boolean };

const photos = (): Photo[] => [
  { id: 1, isHero: true },
  { id: 2, isHero: false },
  { id: 3, isHero: false },
];
const ids = (list: readonly Photo[]) => list.map((photo) => photo.id);

describe("label gallery model", () => {
  it("making the second photo hero moves it first and clears the old hero", () => {
    const result = galleryAfter(photos(), { kind: "hero", id: 2 });
    expect(result).toEqual([
      { id: 2, isHero: true },
      { id: 1, isHero: false },
      { id: 3, isHero: false },
    ]);
  });

  it("making an unknown id hero changes nothing", () => {
    expect(galleryAfter(photos(), { kind: "hero", id: 99 })).toEqual(photos());
  });

  it("removing a non-hero photo leaves the hero and the order", () => {
    const result = galleryAfter(photos(), { kind: "remove", id: 2 });
    expect(result).toEqual([
      { id: 1, isHero: true },
      { id: 3, isHero: false },
    ]);
  });

  it("removing the hero promotes the next photo and keeps it first", () => {
    const result = galleryAfter(photos(), { kind: "remove", id: 1 });
    expect(result).toEqual([
      { id: 2, isHero: true },
      { id: 3, isHero: false },
    ]);
    expect(ids(result)[0]).toBe(2);
  });

  it("removing the last photo returns an empty list", () => {
    const single: Photo[] = [{ id: 7, isHero: true }];
    expect(galleryAfter(single, { kind: "remove", id: 7 })).toEqual([]);
  });

  it("removing an unknown id changes nothing", () => {
    expect(galleryAfter(photos(), { kind: "remove", id: 99 })).toEqual(photos());
  });

  it("the input list is never mutated", () => {
    const input = photos();
    const snapshot = structuredClone(input);
    galleryAfter(input, { kind: "hero", id: 3 });
    galleryAfter(input, { kind: "remove", id: 1 });
    galleryAfter(input, { kind: "remove", id: 99 });
    expect(input).toEqual(snapshot);
    const result = galleryAfter(input, { kind: "hero", id: 99 });
    expect(result[0]).not.toBe(input[0]);
  });

  it("extra fields on a photo are preserved", () => {
    const input = [
      { id: 1, isHero: true, url: "/a.jpg", width: 800 },
      { id: 2, isHero: false, url: "/b.jpg", width: 640 },
    ];
    const result = galleryAfter(input, { kind: "hero", id: 2 });
    expect(result).toEqual([
      { id: 2, isHero: true, url: "/b.jpg", width: 640 },
      { id: 1, isHero: false, url: "/a.jpg", width: 800 },
    ]);
  });

  it("heroOf finds the hero, or undefined", () => {
    expect(heroOf(photos())?.id).toBe(1);
    expect(heroOf([{ id: 5, isHero: false }])).toBeUndefined();
    expect(heroOf([])).toBeUndefined();
  });
});
