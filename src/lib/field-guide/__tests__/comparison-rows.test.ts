import { describe, expect, it } from "vitest";
import { compareBottles, type CompareBottle } from "../compare";
import {
  chooseTarget,
  choosePick,
  defaultTarget,
  likeEntries,
  toCompare,
  rowItems,
  ageText,
  verdictLabel,
} from "../comparison-rows";
import type { ShelfBottle } from "../model";

const corn = { grain: "Corn", percent: 100 };
const focus: CompareBottle = {
  id: 1,
  components: [{ distilleryId: 1, grains: [corn] }],
  ageMonths: { min: 72, max: 72 },
  finishIds: [5],
  proof: 100,
  pricePaid: 50,
  rating: null,
};
const shelf = (over: Partial<ShelfBottle>): ShelfBottle => ({
  id: 2,
  expressionId: 2,
  brand: "B",
  name: "N",
  barrelNumber: null,
  proof: "100",
  average: null,
  status: "owned",
  fillPct: 100,
  distilleryIds: [],
  mashbillIds: [],
  ingredientIds: [],
  places: [],
  components: [{ distilleryId: 1, grains: [corn] }],
  finishIds: [],
  ageMonths: null,
  pricePaid: null,
  ...over,
});

describe("selection state", () => {
  const s = { target: { kind: "component", index: 1 } as const, pick: null, exact: false };
  it("a pick clears the component target and the reverse", () => {
    const picked = choosePick(s, { kind: "finish", id: 3 }, { kind: "all" });
    expect(picked.target).toEqual({ kind: "all" });
    expect(picked.pick).toEqual({ kind: "finish", id: 3 });
    expect(chooseTarget(picked, { kind: "component", index: 0 }).pick).toBeNull();
  });
  it("defaults to the component for a one-component spirit and to all components otherwise", () => {
    expect(defaultTarget(focus)).toEqual({ kind: "component", index: 0 });
    expect(defaultTarget({ components: [] })).toEqual({ kind: "all" });
    expect(defaultTarget({ components: [...focus.components, ...focus.components] })).toEqual({ kind: "all" });
  });
});

describe("distillery-only components", () => {
  it("lists a bottle from the same producer when neither recipe is known, with nothing said about mashbill", () => {
    const f: CompareBottle = { ...focus, components: [{ distilleryId: 5, grains: null }] };
    const other = shelf({ components: [{ distilleryId: 5, grains: null }] });
    const [e] = likeEntries(f, [other], { kind: "all" }, null, false);
    expect(e!.bottle.id).toBe(2);
    expect(e!.result.mashbill.verdict).toBe("unknown");
    expect(e!.result.distillery.verdict).toBe("same");
    const { alike, differs } = rowItems(f, toCompare(other), e!.result, { kind: "all" });
    expect(alike.map((i) => i.text)).toContain("Distillery");
    expect([...alike, ...differs].some((i) => /mashbill/i.test(i.text))).toBe(false);
  });
});

describe("likeEntries and rowItems", () => {
  it("leaves unknown facts out of both lists", () => {
    const other = shelf({});
    const [e] = likeEntries(focus, [other], { kind: "all" }, null, false);
    expect(e).toBeDefined();
    const items = rowItems(focus, { ...focus, ...other, proof: 100, rating: null }, e!.result, { kind: "all" });
    const text = [...items.alike, ...items.differs].map((i) => i.text).join("|");
    expect(text).not.toMatch(/Age|Finish/);
    expect(text).toContain("Mashbill");
  });
  it("Exact only drops close matches", () => {
    const close = shelf({ components: [{ distilleryId: 9, grains: [{ grain: "Corn", percent: 100 }] }] });
    const near = shelf({ id: 3, components: [{ distilleryId: 9, grains: [{ grain: "Corn", percent: 98 }] }] });
    const f = { ...focus, components: [{ distilleryId: 1, grains: [{ grain: "Corn", percent: 100 }] }] };
    expect(likeEntries(f, [close, near], { kind: "all" }, null, false)).toHaveLength(2);
    expect(likeEntries(f, [close, near], { kind: "all" }, null, true)).toHaveLength(1);
  });
  it("picks a finish by id and excludes the bottle itself", () => {
    const withPort = shelf({ id: 4, finishIds: [5] });
    const self = shelf({ id: 1, finishIds: [5] });
    const got = likeEntries(focus, [withPort, self, shelf({ id: 6 })], { kind: "all" }, { kind: "finish", id: 5 }, false);
    expect(got.map((g) => g.bottle.id)).toEqual([4]);
  });
  it("formats age, and a blank verdict for unknown", () => {
    expect(ageText({ min: 72, max: 72 })).toBe("6 years");
    expect(ageText({ min: 18, max: 18 })).toBe("18 months");
    expect(ageText(null)).toBeNull();
    expect(verdictLabel("unknown")).toBeNull();
    expect(verdictLabel(null)).toBeNull();
    expect(verdictLabel("part")!.text).toBe("Partly");
  });
  it("reports a proof gap in proof and ABV", () => {
    const r = compareBottles(focus, { ...focus, id: 2, proof: 90 }, { kind: "all" }, false);
    const items = rowItems(focus, { ...focus, id: 2, proof: 90 }, r, { kind: "all" });
    const gap = items.differs.find((i) => i.mark === "▼")!;
    expect(gap.text).toBe("10° proof · 5% ABV");
    expect(gap.sr).toBe("Proof lower");
    const dear = { ...focus, id: 3, pricePaid: 70 };
    const p = rowItems(focus, dear, compareBottles(focus, dear, { kind: "all" }, false), { kind: "all" }).differs.find((i) => i.mark === "▲")!;
    expect(p.sr).toBe("Price higher");
  });
});
