import { describe, expect, it } from "vitest";
import {
  compareBottles,
  type CompareBottle,
  type CompareComponent,
} from "../compare";

const g = (corn: number, rye: number, barley: number) => [
  { grain: "corn", percent: corn },
  { grain: "rye", percent: rye },
  { grain: "barley", percent: barley },
];
const comp = (
  distilleryId: number | null,
  grains: CompareComponent["grains"],
): CompareComponent => ({ distilleryId, grains });
const bottle = (over: Partial<CompareBottle> = {}): CompareBottle => ({
  id: 1,
  components: [comp(1, g(70, 16, 14))],
  ageMonths: { min: 48, max: 48 },
  finishIds: [],
  proof: 100,
  pricePaid: 40,
  rating: null,
  ...over,
});
const all = { kind: "all" } as const;

describe("mashbill (single component)", () => {
  const focus = bottle();
  const mb = (grains: CompareComponent["grains"], exact = false) =>
    compareBottles(
      focus,
      bottle({ id: 2, components: [comp(1, grains)] }),
      { kind: "component", index: 0 },
      exact,
    ).mashbill;

  it("identical is same", () => {
    expect(mb(g(70, 16, 14)).verdict).toBe("same");
  });
  it("each grain within 3 points is close", () => {
    expect(mb(g(71, 17, 12)).verdict).toBe("close");
  });
  it("one grain off by 4 is different", () => {
    expect(mb(g(68, 20, 12)).verdict).toBe("different");
  });
  it("different grain set is different", () => {
    expect(
      mb([
        { grain: "corn", percent: 70 },
        { grain: "wheat", percent: 16 },
        { grain: "barley", percent: 14 },
      ]).verdict,
    ).toBe("different");
  });
  it("null grains is unknown and does not change the score", () => {
    const withNull = compareBottles(
      focus,
      bottle({ id: 2, components: [comp(1, null)] }),
      { kind: "component", index: 0 },
      false,
    );
    const noMash = compareBottles(
      focus,
      bottle({ id: 2, components: [comp(1, g(90, 5, 5))] }),
      { kind: "component", index: 0 },
      false,
    );
    expect(withNull.mashbill.verdict).toBe("unknown");
    expect(withNull.score).toBe(noMash.score);
  });
  it("exact turns close into different but leaves same", () => {
    expect(mb(g(71, 17, 12), true).verdict).toBe("different");
    expect(mb(g(70, 16, 14), true).verdict).toBe("same");
  });
});

describe("whole blend matching", () => {
  const a = g(70, 16, 14);
  const b = g(60, 30, 10);
  const c = g(80, 10, 10);
  const focus = bottle({
    components: [comp(1, a), comp(2, b), comp(3, c)],
  });

  it("3 components vs 2 sharing two is part 2 of 3", () => {
    const other = bottle({ id: 2, components: [comp(1, a), comp(2, b)] });
    expect(compareBottles(focus, other, all, false).mashbill).toEqual({
      verdict: "part",
      matched: 2,
      of: 3,
    });
  });
  it("exact turns off close matches", () => {
    const other = bottle({
      id: 2,
      components: [comp(1, g(71, 17, 12)), comp(2, g(61, 29, 10))],
    });
    expect(compareBottles(focus, other, all, false).mashbill.matched).toBe(2);
    expect(compareBottles(focus, other, all, true).mashbill).toEqual({
      verdict: "different",
      matched: 0,
      of: 3,
    });
  });
  it("a candidate component matches only one focus component", () => {
    const f = bottle({ components: [comp(1, a), comp(1, a)] });
    const o = bottle({ id: 2, components: [comp(1, a)] });
    const m = compareBottles(f, o, all, false).mashbill;
    expect(m.matched).toBe(1);
    expect(m.of).toBe(2);
    expect(m.verdict).toBe("part");
  });
  it("all matched with equal counts is same", () => {
    const o = bottle({ id: 2, components: [comp(1, c), comp(2, a), comp(3, b)] });
    expect(compareBottles(focus, o, all, false).mashbill.verdict).toBe("same");
  });
  it("an unknown component never makes the blend same", () => {
    const f = bottle({ components: [comp(1, a), comp(2, null)] });
    const withB = bottle({ id: 2, components: [comp(1, a), comp(2, b)] });
    const alone = bottle({ id: 2, components: [comp(1, a)] });
    expect(compareBottles(f, withB, all, false).mashbill.verdict).toBe("part");
    expect(compareBottles(f, alone, all, false).mashbill.verdict).toBe("part");
    expect(compareBottles(focus, focus, all, false).mashbill.verdict).toBe(
      "same",
    );
  });
  it("no recipe data on a side is unknown", () => {
    const o = bottle({ id: 2, components: [comp(1, null)] });
    expect(compareBottles(focus, o, all, false).mashbill.verdict).toBe(
      "unknown",
    );
  });
});

describe("distillery", () => {
  it("null ids on either side is unknown", () => {
    const o = bottle({ id: 2, components: [comp(null, g(70, 16, 14))] });
    expect(compareBottles(bottle(), o, all, false).distillery.verdict).toBe(
      "unknown",
    );
    expect(compareBottles(o, bottle(), all, false).distillery.verdict).toBe(
      "unknown",
    );
  });
  it("an unknown distillery never makes the blend same", () => {
    const f = bottle({ components: [comp(1, null), comp(null, null)] });
    const o = bottle({ id: 2, components: [comp(1, null), comp(2, null)] });
    expect(compareBottles(f, o, all, false).distillery.verdict).toBe("part");
  });
  it("same ids is same; some shared is part", () => {
    const f = bottle({ components: [comp(1, null), comp(2, null)] });
    expect(
      compareBottles(f, f, all, false).distillery,
    ).toEqual({ verdict: "same", shared: 2, of: 2 });
    const o = bottle({ id: 2, components: [comp(1, null), comp(9, null)] });
    expect(compareBottles(f, o, all, false).distillery).toEqual({
      verdict: "part",
      shared: 1,
      of: 2,
    });
  });
});

describe("age", () => {
  const ageVs = (
    f: { min: number; max: number } | null,
    o: { min: number; max: number } | null,
    exact = false,
  ) =>
    compareBottles(
      bottle({ ageMonths: f }),
      bottle({ id: 2, ageMonths: o }),
      all,
      exact,
    ).age.verdict;

  it("5-19 years vs 15 years is close; exact makes it different", () => {
    const r = { min: 60, max: 228 };
    const y15 = { min: 180, max: 180 };
    expect(ageVs(r, y15)).toBe("close");
    expect(ageVs(r, y15, true)).toBe("different");
  });
  it("identical is same, gap within 12 months is close, wider is different", () => {
    expect(ageVs({ min: 48, max: 48 }, { min: 48, max: 48 })).toBe("same");
    expect(ageVs({ min: 48, max: 48 }, { min: 60, max: 60 })).toBe("close");
    expect(ageVs({ min: 48, max: 48 }, { min: 61, max: 61 })).toBe(
      "different",
    );
  });
  it("null is unknown", () => {
    expect(ageVs(null, { min: 48, max: 48 })).toBe("unknown");
  });
});

describe("finish, deltas, score", () => {
  it("[1,2,3] vs [1,3,9] is part with shared [1,3]", () => {
    const r = compareBottles(
      bottle({ finishIds: [1, 2, 3] }),
      bottle({ id: 2, finishIds: [1, 3, 9] }),
      all,
      false,
    ).finish;
    expect(r).toEqual({ verdict: "part", shared: [1, 3] });
  });
  it("finish is unknown when either side has none recorded", () => {
    const r = compareBottles(
      bottle({ finishIds: [1] }),
      bottle({ id: 2, finishIds: [] }),
      all,
      false,
    ).finish;
    expect(r).toEqual({ verdict: "unknown", shared: [] });
  });
  it("proof and price deltas are other minus focus, null if missing", () => {
    const r = compareBottles(
      bottle({ proof: 100, pricePaid: 40 }),
      bottle({ id: 2, proof: 110, pricePaid: 35 }),
      all,
      false,
    );
    expect(r.proofDelta).toBe(10);
    expect(r.priceDelta).toBe(-5);
    const n = compareBottles(
      bottle(),
      bottle({ id: 2, proof: null, pricePaid: null }),
      all,
      false,
    );
    expect(n.proofDelta).toBeNull();
    expect(n.priceDelta).toBeNull();
  });
  it("score weights: everything same = 4 + 2 + 1.5 + 1.5", () => {
    const f = bottle({ finishIds: [5] });
    expect(compareBottles(f, { ...f, id: 2 }, all, false).score).toBe(9);
  });
  it("score weights: close mashbill 1 + 2*matched/of, part distillery 1", () => {
    const f = bottle({ components: [comp(1, g(70, 16, 14)), comp(2, g(60, 30, 10))] });
    const o = bottle({
      id: 2,
      components: [comp(1, g(70, 16, 14)), comp(9, g(10, 10, 80))],
    });
    // mashbill part 1/2 = 1 + 1; distillery part = 1; age same = 1.5
    expect(compareBottles(f, o, all, false).score).toBe(2 + 1 + 1.5);
  });
});
