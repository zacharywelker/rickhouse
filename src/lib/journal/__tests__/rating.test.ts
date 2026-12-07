import { describe, expect, it } from "vitest";
import { meterKey, meterPoint, parseRatingInput, ratingColor, snapRating } from "../rating";

describe("ratingColor", () => {
  it.each([
    [0, "rgb(110,18,24)"],
    [2, "rgb(181,48,42)"],
    [4, "rgb(224,102,42)"],
    [6, "rgb(237,178,51)"],
    [8, "rgb(180,212,74)"],
    [10, "rgb(127,227,141)"],
  ])("returns the palette stop at %s", (value, expected) => {
    expect(ratingColor(value)).toBe(expected);
  });

  it("interpolates the midpoint between 4 and 6 with rounded RGB channels", () => {
    expect(ratingColor(5)).toBe("rgb(231,140,47)");
  });

  it("interpolates fractional ratings linearly", () => {
    expect(ratingColor(0.5)).toBe("rgb(128,26,29)");
  });

  it("clamps values below zero", () => {
    expect(ratingColor(-3)).toBe(ratingColor(0));
  });

  it("clamps values above ten", () => {
    expect(ratingColor(13)).toBe("rgb(127,227,141)");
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
