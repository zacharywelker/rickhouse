import { describe, expect, it } from "vitest";
import { fitChips } from "../fit-chips";

describe("fitChips", () => {
  it("shows everything that fits in the rows", () => {
    expect(fitChips([40, 40, 40], 24, 100, 5, 2)).toBe(3);
    expect(fitChips([], 24, 100, 5, 2)).toBe(0);
  });
  it("leaves room for the +N chip", () => {
    // Rows of 100: [40 40] [40 40] fits four; a fifth needs a third row, so the +N (24) replaces the last chip that no longer leaves room.
    expect(fitChips([40, 40, 40, 40, 40], 24, 100, 5, 2)).toBe(3);
  });
  it("counts the wrap gap", () => {
    expect(fitChips([48, 48, 48, 48, 48], 20, 101, 5, 2)).toBe(3);
    expect(fitChips([48, 48, 48, 48, 48], 20, 100, 5, 2)).toBe(2);
  });
  it("shows none when not even one chip and the +N fit", () => {
    expect(fitChips([200, 200], 24, 100, 5, 1)).toBe(0);
  });
});
