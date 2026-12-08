import { describe, expect, it } from "vitest";
import { pourTitle } from "../pour-title";

const at = (h: number, m: number) => pourTitle(new Date(2026, 11, 7, h, m));

describe("pourTitle", () => {
  it.each([
    [0, 0, "Tonight’s pour"], [4, 59, "Tonight’s pour"], [5, 0, "This morning’s pour"], [10, 59, "This morning’s pour"],
    [11, 0, "Today’s pour"], [16, 59, "Today’s pour"], [17, 0, "This evening’s pour"], [20, 59, "This evening’s pour"],
    [21, 0, "Tonight’s pour"], [23, 59, "Tonight’s pour"],
  ])("%i:%i is %s", (h, m, title) => { expect(at(h, m)).toBe(title); });
});
