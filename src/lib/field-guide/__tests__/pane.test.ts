import { describe, expect, it } from "vitest";
import {
  LIST_LIMIT,
  TREND_LIMIT,
  defaultPaneScope,
  paneModel,
  type PaneTasting,
} from "../pane";

let nextId = 1;
function t(over: Partial<PaneTasting> = {}): PaneTasting {
  return {
    id: nextId++,
    bottleId: 1,
    tastedOn: "2026-01-01",
    rating: null,
    nose: null,
    palate: null,
    finish: null,
    overall: null,
    tags: [],
    ...over,
  };
}
const day = (n: number) => `2026-01-${String(n).padStart(2, "0")}`;

describe("defaultPaneScope", () => {
  it("is bottle for any selection, label for none", () => {
    expect(defaultPaneScope("Private Selection")).toBe("bottle");
    expect(defaultPaneScope("Single Barrel")).toBe("bottle");
    expect(defaultPaneScope(null)).toBe("label");
  });
});

describe("paneModel", () => {
  it("exports the limits", () => {
    expect(TREND_LIMIT).toBe(15);
    expect(LIST_LIMIT).toBe(3);
  });

  it("trend is the latest 15 oldest-first; average and best use all 20", () => {
    const all = Array.from({ length: 20 }, (_, i) => t({ tastedOn: day(i + 1), rating: i + 1 }));
    const m = paneModel(all, 1, "bottle");
    expect(m.trend).toHaveLength(15);
    expect(m.trend.map((x) => x.tastedOn)).toEqual(all.slice(5).map((x) => x.tastedOn));
    expect(m.average).toBe(10.5);
    expect(m.best).toBe(20);
  });

  it("scope bottle keeps only that bottle's tastings", () => {
    const all = [t({ bottleId: 1 }), t({ bottleId: 2 }), t({ bottleId: null })];
    expect(paneModel(all, 1, "bottle").list).toHaveLength(1);
    expect(paneModel(all, 1, "label").list).toHaveLength(3);
  });

  it("unrated tastings are listed but not trended or averaged", () => {
    const all = [t({ tastedOn: day(1), rating: 8 }), t({ tastedOn: day(2), rating: null })];
    const m = paneModel(all, 1, "bottle");
    expect(m.list).toHaveLength(2);
    expect(m.latestThree).toHaveLength(2);
    expect(m.trend).toHaveLength(1);
    expect(m.average).toBe(8);
  });

  it("average and best are null when nothing is rated", () => {
    const m = paneModel([t()], 1, "bottle");
    expect(m.average).toBeNull();
    expect(m.best).toBeNull();
    expect(m.trend).toEqual([]);
  });

  it("empty bottle scope while the label has several", () => {
    const all = [t({ bottleId: 2 }), t({ bottleId: 3 })];
    expect(paneModel(all, 1, "bottle").list).toEqual([]);
    expect(paneModel(all, 1, "label").list).not.toEqual([]);
  });

  it("list is newest first; same-date ties go to the higher id; latestThree is the first three", () => {
    const a = t({ id: 10, tastedOn: day(5) });
    const b = t({ id: 11, tastedOn: day(5) });
    const c = t({ id: 3, tastedOn: day(9) });
    const d = t({ id: 4, tastedOn: day(1) });
    const m = paneModel([a, d, b, c], 1, "bottle");
    expect(m.list.map((x) => x.id)).toEqual([3, 11, 10, 4]);
    expect(m.latestThree.map((x) => x.id)).toEqual([3, 11, 10]);
  });

  it("average rounds to one decimal", () => {
    const all = [8, 8, 9].map((r, i) => t({ tastedOn: day(i + 1), rating: r }));
    expect(paneModel(all, 1, "bottle").average).toBe(8.3);
  });

  it("flavors: by frequency then alphabetical, trimmed, case-insensitive dedupe keeping first-seen casing", () => {
    const all = [
      t({ tastedOn: day(1), tags: ["Vanilla", "oak"] }),
      t({ tastedOn: day(2), tags: [" vanilla ", "Cherry", "apple"] }),
      t({ tastedOn: day(3), tags: ["VANILLA", "oak", ""] }),
    ];
    // newest first: day3 "VANILLA" is first seen
    expect(paneModel(all, 1, "bottle").flavors).toEqual(["VANILLA", "oak", "apple", "Cherry"]);
  });
});
