import { describe, expect, it } from "vitest";
import { meterKey, meterPoint, parseRatingInput, ratingColor, snapRating } from "../rating";

describe("ratingColor", () => {
  it.each([0, 1, 2, 3, 4, 6, 8, 10])("uses the theme's CSS stop at %s", (rating) => {
    expect(ratingColor(rating)).toBe(`var(--rating-${rating})`);
  });

  it("mixes adjacent theme stops for half ratings", () => {
    expect(ratingColor(0.5)).toBe("color-mix(in srgb, var(--rating-0), var(--rating-1) 50%)");
    expect(ratingColor(4.5)).toBe("color-mix(in srgb, var(--rating-4), var(--rating-5) 50%)");
  });

  it("weights the mix by the actual fraction", () => {
    expect(ratingColor(2.25)).toBe("color-mix(in srgb, var(--rating-2), var(--rating-3) 25%)");
  });

  it("clamps ratings below zero and above ten", () => {
    expect(ratingColor(-3)).toBe("var(--rating-0)");
    expect(ratingColor(13)).toBe("var(--rating-10)");
  });
});

describe("meterKey", () => {
  it.each<[number | null, string, number | null | undefined]>([
    [null, "ArrowRight", 0.5],
    [null, "ArrowUp", 0.5],
    [null, "ArrowLeft", 0],
    [null, "ArrowDown", 0],
    [7.5, "ArrowRight", 8],
    [7.5, "ArrowUp", 8],
    [7.5, "ArrowLeft", 7],
    [7.5, "ArrowDown", 7],
    [10, "ArrowRight", 10],
    [10, "ArrowUp", 10],
    [0, "ArrowLeft", 0],
    [0, "ArrowDown", 0],
    [4.2, "ArrowRight", 4.5],
    [4.2, "ArrowLeft", 3.5],
    [7.5, "Home", 0],
    [null, "Home", 0],
    [7.5, "End", 10],
    [null, "End", 10],
    [7.5, "Delete", null],
    [7.5, "Backspace", null],
    [null, "Delete", null],
    [7.5, "Enter", undefined],
    [null, "Tab", undefined],
    [7.5, "a", undefined],
  ])("maps %s and %s to %s", (value, key, expected) => {
    expect(meterKey(value, key)).toBe(expected);
  });
});

describe("meterPoint", () => {
  it.each([
    [0, 0], [1, 10], [0.75, 7.5], [0.724, 7], [0.725, 7.5],
    [-0.2, 0], [1.2, 10],
  ])("maps pointer fraction %s to %s", (fraction, expected) => {
    expect(meterPoint(fraction)).toBe(expected);
  });
});

describe("snapRating", () => {
  it.each([
    [4.74, 4.5],
    [4.75, 5],
    [11, 10],
    [-3, 0],
    [0, 0],
    [10, 10],
    [6.5, 6.5],
  ])("snaps %s to %s within zero to ten", (raw, expected) => {
    expect(snapRating(raw)).toBe(expected);
  });

  it("returns null for NaN", () => {
    expect(snapRating(Number.NaN)).toBeNull();
  });
});

describe("parseRatingInput", () => {
  it.each([
    ["4.74", 4.5, "rounded"],
    ["7", 7, null],
    [" 7.5 ", 7.5, null],
    [".5", 0.5, null],
    ["7.", 7, null],
    ["15", 10, "top"],
    ["-2", 0, "bottom"],
    ["+3", 3, null],
  ])("reads %j as %s", (text, value, note) => {
    expect(parseRatingInput(text)).toEqual({ kind: "value", value, note });
  });

  it("treats empty text as clearing", () => {
    expect(parseRatingInput("")).toEqual({ kind: "clear" });
    expect(parseRatingInput("   ")).toEqual({ kind: "clear" });
  });

  it.each(["abc", "5abc", "4,5", "1e1", "0x5", "Infinity", "NaN", "5 5", "--3", "."])("rejects %j", (text) => {
    expect(parseRatingInput(text)).toEqual({ kind: "invalid" });
  });
});
