import { describe, expect, it } from "vitest";
import { bottleSelection } from "../selection";

const none = { isSingleBarrel: false, isSingleBarrelPick: false };
const label = { alwaysSingleBarrel: false };

describe("bottleSelection", () => {
  it("is Private Selection when the bottle is both single barrel and a pick", () => {
    expect(
      bottleSelection({ isSingleBarrel: true, isSingleBarrelPick: true }, label),
    ).toBe("Private Selection");
  });

  it("is Private Selection for a pick alone", () => {
    expect(bottleSelection({ ...none, isSingleBarrelPick: true }, label)).toBe(
      "Private Selection",
    );
  });

  it("is Single Barrel for single barrel alone", () => {
    expect(bottleSelection({ ...none, isSingleBarrel: true }, label)).toBe("Single Barrel");
  });

  it("is Single Barrel when the label is always single barrel", () => {
    expect(bottleSelection(none, { alwaysSingleBarrel: true })).toBe("Single Barrel");
  });

  it("is null when nothing applies", () => {
    expect(bottleSelection(none, label)).toBeNull();
  });
});
