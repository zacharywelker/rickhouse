import { describe, expect, it } from "vitest";
import { ratingColor, snapRating } from "../rating";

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
