import { describe, expect, it } from "vitest";
import { bottlesToMove, sharedPairs } from "./measure";

describe("bottlesToMove", () => {
  it("is 0 for the same flights in any order", () => {
    expect(
      bottlesToMove(
        [
          [3, 4],
          [1, 2],
        ],
        [
          [1, 2],
          [3, 4],
        ],
      ),
    ).toBe(0);
  });
  it("counts 2 when one bottle swaps places between two flights, 1 when it simply moves", () => {
    expect(
      bottlesToMove(
        [
          [1, 2, 3, 5],
          [4, 6, 7, 8],
        ],
        [
          [1, 2, 3, 4],
          [5, 6, 7, 8],
        ],
      ),
    ).toBe(2);
    expect(
      bottlesToMove(
        [
          [1, 2, 3, 4, 5],
          [6, 7, 8],
        ],
        [
          [1, 2, 3, 4],
          [5, 6, 7, 8],
        ],
      ),
    ).toBe(1);
  });
  it("handles the engine having more flights than the owner", () => {
    expect(bottlesToMove([[1, 2], [3, 4], [5, 6]], [[1, 2, 3, 4], [5, 6]])).toBe(2);
  });
  it("handles the engine having fewer flights than the owner", () => {
    expect(bottlesToMove([[1, 2, 3, 4]], [[1, 2], [3, 4], [5]])).toBe(3);
  });
  it("counts a bottle missing from the engine's flights as a move", () => {
    expect(bottlesToMove([[1, 2, 3]], [[1, 2, 3, 4]])).toBe(1);
  });
  it("never reuses one of my flights for two of the owner's", () => {
    expect(
      bottlesToMove(
        [[1, 2, 3, 4]],
        [
          [1, 2],
          [3, 4],
        ],
      ),
    ).toBe(2);
  });
});

describe("sharedPairs", () => {
  it("counts the owner's pairs that I also keep together", () => {
    expect(
      sharedPairs(
        [[1, 2, 3], [4]],
        [
          [1, 2],
          [3, 4],
        ],
      ),
    ).toEqual({ shared: 1, total: 2 });
    expect(sharedPairs([[2, 1]], [[1, 2]])).toEqual({ shared: 1, total: 1 });
  });
});
