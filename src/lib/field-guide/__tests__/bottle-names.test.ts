import { describe, expect, it } from "vitest";
import { bottleLabels, switcherItems, type SiblingBottle } from "../bottle-names";

const b = (id: number, o: Partial<SiblingBottle> = {}): SiblingBottle => ({
  id, state: "sealed", fillPct: 100, pickName: null, pickedBy: null, barrelNumber: null,
  batch: null, dateAcquired: null, storeName: null, pricePaid: null, location: null, dateOpened: null, ...o,
});

describe("bottleLabels", () => {
  it("pick name leads and drops the barrel", () => {
    const l = bottleLabels([b(1, { pickName: "Fall Staff Pick", barrelNumber: "9" }), b(2, { pickedBy: "Total Wine" })], "2026-12-01");
    expect(l.map((x) => x.main)).toEqual(["Fall Staff Pick", "Total Wine"]);
  });
  it("barrel only when no name", () => {
    expect(bottleLabels([b(1, { barrelNumber: "4417" })], "2026-12-01")[0]!.main).toBe("Barrel 4417");
  });
  it("same picker twice adds the barrel", () => {
    const l = bottleLabels([b(1, { pickedBy: "Binny's", barrelNumber: "1" }), b(2, { pickedBy: "Binny's", barrelNumber: "2" })], "2026-12-01");
    expect(l.map((x) => x.main)).toEqual(["Binny's · Barrel 1", "Binny's · Barrel 2"]);
  });
  it("falls back to the acquired date, dropping the current year", () => {
    expect(bottleLabels([b(1, { dateAcquired: "2026-11-07" })], "2026-12-01")[0]!.main).toBe("Nov 7");
    expect(bottleLabels([b(1, { dateAcquired: "2025-11-07" })], "2026-12-01")[0]!.main).toBe("Nov 7, 2025");
  });
  it("same date, different state differ through status", () => {
    const l = bottleLabels([b(1, { dateAcquired: "2026-11-07" }), b(2, { dateAcquired: "2026-11-07", state: "open", fillPct: 60 })], "2026-12-01");
    expect(l.map((x) => x.main + x.status)).toEqual(["Nov 7Sealed", "Nov 7Open · 60%"]);
    expect(l[1]!.status).toBe("Open · 60%");
  });
  it("status text", () => {
    const l = bottleLabels([b(1, { state: "open", fillPct: 100 }), b(2, { state: "finished" })], "2026-12-01");
    expect(l.map((x) => x.status)).toEqual(["Open · Full", "Finished"]);
  });
  it("identical sealed bottles get (n of m) and one groupKey", () => {
    const l = bottleLabels([b(1), b(2)], "2026-12-01");
    expect(l.map((x) => x.main)).toEqual(["Bottle (1 of 2)", "Bottle (2 of 2)"]);
    expect(l[0]!.groupKey).not.toBeNull();
    expect(l[0]!.groupKey).toBe(l[1]!.groupKey);
  });
  it("adds store only when it separates siblings", () => {
    const l = bottleLabels([b(1, { storeName: "A" }), b(2, { storeName: "B" })], "2026-12-01");
    expect(l.map((x) => x.main)).toEqual(["A", "B"]);
    const same = bottleLabels([b(1, { storeName: "A" }), b(2, { storeName: "A" })], "2026-12-01");
    expect(same[0]!.main).toBe("Bottle (1 of 2)");
  });
});

describe("switcherItems", () => {
  const many = (n: number) => bottleLabels(Array.from({ length: n }, (_, i) => b(i + 1, { pickName: `P${i}` })), "2026-12-01");
  it("shows 3 and overflows the rest", () => {
    const r = switcherItems(many(12), 1);
    expect(r.visible).toHaveLength(3);
    expect(r.more).toHaveLength(9);
  });
  it("keeps the selected bottle visible", () => {
    const r = switcherItems(many(12), 11);
    expect(r.visible).toHaveLength(3);
    expect(r.visible.some((i) => i.ids.includes(11))).toBe(true);
    expect(r.more).toHaveLength(9);
  });
  it("collapses identical sealed bottles", () => {
    const r = switcherItems(bottleLabels([b(1), b(2), b(3), b(4)], "2026-12-01"), 1);
    expect(r.visible).toHaveLength(1);
    expect(r.visible[0]!.count).toBe(4);
    expect(r.visible[0]!.ids).toEqual([1, 2, 3, 4]);
    expect(r.visible[0]!.label.main).toBe("Bottle");
  });
});
