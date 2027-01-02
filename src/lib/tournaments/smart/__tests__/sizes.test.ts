import { describe, expect, it } from "vitest";
import { evenSizes, flightCountFor } from "../sizes";

describe("flightCountFor", () => {
  it.each([
    [8, 4, 2],
    [9, 4, 2],
    [41, 4, 10],
    [10, 4, 3],
    [7, 4, 2],
    [0, 4, 0],
    [1, 4, 1],
    [13, 2, 7],
    [30, 6, 5],
  ])("flightCountFor(%i, %i) is %i", (n, size, expected) => {
    expect(flightCountFor(n, size)).toBe(expected);
  });
});

describe("evenSizes", () => {
  it("splits n into k sizes, larger first", () => {
    expect(evenSizes(9, 2)).toEqual([5, 4]);
    expect(evenSizes(8, 2)).toEqual([4, 4]);
    expect(evenSizes(41, 10)).toEqual([5, 4, 4, 4, 4, 4, 4, 4, 4, 4]);
    expect(evenSizes(0, 0)).toEqual([]);
  });

  it("holds for every n and size: sums to n, max 6, spread at most 1", () => {
    for (let n = 1; n <= 60; n++) {
      for (let size = 2; size <= 6; size++) {
        const sizes = evenSizes(n, flightCountFor(n, size));
        expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
        expect(Math.max(...sizes)).toBeLessThanOrEqual(6);
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      }
    }
  });
});
