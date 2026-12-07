import { describe, expect, it } from "vitest";
import { bottlePatch, type JournalSave } from "../save";

describe("bottlePatch", () => {
  it("seals the bottle without applying a competing fill or date", () => {
    expect(bottlePatch({ markSealed: true, fillPct: 50, dateOpened: "2026-11-02" }))
      .toEqual({ dateOpened: null, ifOpenedCleared: "seal" });
  });

  it.each([0, 50, 100])("copies only the changed fill at %s percent", (fillPct) => {
    expect(bottlePatch({ fillPct })).toEqual({ fillPct });
  });

  it("copies only the changed date", () => {
    expect(bottlePatch({ dateOpened: "2026-11-02" })).toEqual({ dateOpened: "2026-11-02" });
  });

  it("keeps the bottle open when its opened date becomes unknown", () => {
    expect(bottlePatch({ dateOpened: null })).toEqual({ dateOpened: null, ifOpenedCleared: "keep_open" });
  });

  it("keeps a changed date and fill together", () => {
    expect(bottlePatch({ fillPct: 50, dateOpened: "2026-11-02" }))
      .toEqual({ fillPct: 50, dateOpened: "2026-11-02" });
  });

  it.each<NonNullable<JournalSave["bottle"]>>([{}, { markSealed: false }, { fillPct: undefined, dateOpened: undefined }])
    ("ignores an untouched bottle: %j", (bottle) => {
      expect(bottlePatch(bottle)).toBeNull();
    });

  it.each([120, 12.5, -1, NaN, Infinity])("rejects an invalid fill of %s without applying the date either", (fillPct) => {
    expect(bottlePatch({ fillPct, dateOpened: "2026-11-02" })).toBeNull();
  });
});
