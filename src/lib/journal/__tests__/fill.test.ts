import { describe, expect, it } from "vitest";
import { fillWords } from "../fill";

describe("fillWords", () => {
  it.each([100, 0, 17, 50])("gives sealed status priority at %s percent", (pct) => {
    expect(fillWords(pct, true)).toBe("Sealed");
  });

  it.each([
    [-1, "Empty"],
    [0, "Empty"],
    [1, "Almost gone"],
    [17, "Almost gone"],
    [18, "¼ full"],
    [37, "¼ full"],
    [38, "½ full"],
    [62, "½ full"],
    [63, "¾ full"],
    [87, "¾ full"],
    [88, "Full"],
    [100, "Full"],
  ])("describes an unsealed fill of %s percent as %s", (pct, expected) => {
    expect(fillWords(pct, false)).toBe(expected);
  });
});
