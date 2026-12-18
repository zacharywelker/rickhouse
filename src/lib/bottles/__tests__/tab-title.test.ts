import { describe, expect, it } from "vitest";
import { bottleTabSub, bottleTabTitle } from "../tab-title";

describe("bottleTabTitle", () => {
  it("uses the pick name first", () => {
    expect(bottleTabTitle({ id: 9, pickName: "K&L Pick", barrelNumber: "6120", batch: "B1" })).toBe("K&L Pick");
  });

  it("falls back to the barrel number", () => {
    expect(bottleTabTitle({ id: 9, pickName: null, barrelNumber: "6120", batch: "B1" })).toBe("Barrel 6120");
  });

  it("falls back to the batch", () => {
    expect(bottleTabTitle({ id: 9, pickName: null, barrelNumber: null, batch: "B1" })).toBe("Batch B1");
  });

  it("falls back to the bottle id", () => {
    expect(bottleTabTitle({ id: 9, pickName: null, barrelNumber: null, batch: null })).toBe("Bottle #9");
  });
});

describe("bottleTabSub", () => {
  it("combines the store name before the first comma with the price", () => {
    expect(bottleTabSub({ storeName: "Total Wine, Louisville", pricePaid: "59.99" })).toBe("Total Wine · $59.99");
  });

  it("is blank when the store and price are absent", () => {
    expect(bottleTabSub({ storeName: null, pricePaid: null })).toBe("");
  });

  it("shows the price alone when the store is absent", () => {
    expect(bottleTabSub({ storeName: null, pricePaid: "59.99" })).toBe("$59.99");
  });
});
