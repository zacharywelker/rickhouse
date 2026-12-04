import { describe, expect, it } from "vitest";
import type { SheetColumn } from "../sheet";
import {
  arrange,
  dropSlot,
  placeUnit,
  EMPTY_LAYOUT,
  moveUnit,
  parseLayout,
  PINNED_DEFAULT_WIDTH,
  pinnedWidth,
  pinProblem,
  pinUnit,
  resetLayout,
  unitOf,
  unpinAll,
  unpinUnit,
  viewKey,
  type Layout,
} from "../layout";

const col = (id: string, extra: Partial<SheetColumn> = {}): SheetColumn => ({ id, label: id, group: "bottle", cell: () => ({ text: "" }), ...extra }) as SheetColumn;
const BRAND = col("brand", { identity: true });
const NAME = col("name", { identity: true });
const A = col("a");
const B = col("b");
const C = col("c");
const D = col("d");
const ids = (columns: ReadonlyArray<SheetColumn>) => columns.map((c) => c.id);
const ALL = [BRAND, NAME, A, B, C, D];
const W = () => 100;
const layout = (order: string[], pinned: string[]): Layout => ({ order, pinned });

describe("viewKey", () => {
  it("names the view the sheet is in", () => {
    expect(viewKey({ labels: true, bottles: true })).toBe("both");
    expect(viewKey({ labels: true, bottles: false })).toBe("labels");
    expect(viewKey({ labels: false, bottles: true })).toBe("bottles");
  });
});

describe("parseLayout", () => {
  it("keeps arrays of strings and ignores everything else", () => {
    expect(parseLayout({ order: ["a", "b"], pinned: ["b"] })).toEqual({ order: ["a", "b"], pinned: ["b"] });
    expect(parseLayout(null)).toEqual(EMPTY_LAYOUT);
    expect(parseLayout("junk")).toEqual(EMPTY_LAYOUT);
    expect(parseLayout({ order: "a", pinned: [1, "x", null] })).toEqual({ order: [], pinned: ["x"] });
    expect(parseLayout({ order: ["a", "a", 2, "b"], pinned: ["x", "x"] })).toEqual({ order: ["a", "b"], pinned: ["x"] });
  });
});

describe("units and widths", () => {
  it("a unit is the column's linked column, else itself", () => {
    expect(unitOf(col("m", { with: "y" }))).toBe("y");
    expect(unitOf(col("y"))).toBe("y");
  });
  it("a pinned width is the dragged width, else the column's own, else 120", () => {
    expect(PINNED_DEFAULT_WIDTH).toBe(120);
    expect(pinnedWidth(col("a"), {})).toBe(120);
    expect(pinnedWidth(col("a", { width: 46 }), {})).toBe(46);
    expect(pinnedWidth(col("a", { width: 46 }), { a: 200 })).toBe(200);
  });
});

describe("arrange", () => {
  it("with an empty layout returns the columns as given and holds nothing", () => {
    const out = arrange(ALL, EMPTY_LAYOUT, Infinity, W);
    expect(ids(out.columns)).toEqual(["brand", "name", "a", "b", "c", "d"]);
    expect(out.held).toEqual([]);
  });

  it("holds the pinned units right after the identity columns, in the order pinned", () => {
    const out = arrange(ALL, layout([], ["c", "a"]), Infinity, W);
    expect(ids(out.columns)).toEqual(["brand", "name", "c", "a", "b", "d"]);
    expect(out.held).toEqual(["c", "a"]);
  });

  it("stops holding at the first pinned unit that does not fit, which goes back to its slot", () => {
    const out = arrange(ALL, layout(["a", "b", "c", "d"], ["c", "a", "d"]), 150, W);
    expect(out.held).toEqual(["c"]);
    expect(ids(out.columns)).toEqual(["brand", "name", "c", "a", "b", "d"]);
    const none = arrange(ALL, layout(["a", "b", "c", "d"], ["d", "a"]), 50, W);
    expect(none.held).toEqual([]);
    expect(ids(none.columns)).toEqual(["brand", "name", "a", "b", "c", "d"]);
  });

  it("moves and pins a linked unit as one, keeping its columns in their given order", () => {
    const y = col("y");
    const m = col("m", { with: "y" });
    const d = col("dd", { with: "y" });
    const cols = [BRAND, NAME, A, y, m, d, B];
    const out = arrange(cols, layout([], ["y"]), Infinity, W);
    expect(ids(out.columns)).toEqual(["brand", "name", "y", "m", "dd", "a", "b"]);
    expect(out.held).toEqual(["y", "m", "dd"]);
    const moved = arrange(cols, layout(["b", "a", "y"], []), Infinity, W);
    expect(ids(moved.columns)).toEqual(["brand", "name", "b", "a", "y", "m", "dd"]);
  });

  it("a unit not shown keeps its slot and reappears there", () => {
    const l = layout(["c", "x", "a", "b", "d"], []);
    expect(ids(arrange([BRAND, NAME, A, B, C, D], l, Infinity, W).columns)).toEqual(["brand", "name", "c", "a", "b", "d"]);
    const withX = arrange([BRAND, NAME, A, B, C, col("x"), D], l, Infinity, W);
    expect(ids(withX.columns)).toEqual(["brand", "name", "c", "x", "a", "b", "d"]);
  });

  it("a pinned unit that is not shown stays pinned for when it returns", () => {
    const l = layout(["a", "b", "c", "d"], ["c"]);
    expect(arrange([BRAND, NAME, A, B, D], l, Infinity, W).held).toEqual([]);
    expect(arrange(ALL, l, Infinity, W).held).toEqual(["c"]);
  });

  it("a column with no remembered slot goes after the column before it, else first", () => {
    const l = layout(["b", "a"], []);
    // c and d are new: c follows b (its predecessor in the given order is b), d follows c
    const out = arrange([BRAND, NAME, A, B, C, D], l, Infinity, W);
    expect(ids(out.columns)).toEqual(["brand", "name", "b", "c", "d", "a"]);
    // a new first unit has only identity columns before it
    expect(ids(arrange([BRAND, NAME, C, A], layout(["a"], []), Infinity, W).columns)).toEqual(["brand", "name", "c", "a"]);
  });
});

describe("pinning and moving", () => {
  it("pinUnit records the slot, so unpinUnit returns the unit to it", () => {
    const pinned = pinUnit(EMPTY_LAYOUT, ALL, "c");
    expect(pinned.pinned).toEqual(["c"]);
    expect(ids(arrange(ALL, pinned, Infinity, W).columns)).toEqual(["brand", "name", "c", "a", "b", "d"]);
    const back = unpinUnit(pinned, "c");
    expect(back.pinned).toEqual([]);
    expect(ids(arrange(ALL, back, Infinity, W).columns)).toEqual(["brand", "name", "a", "b", "c", "d"]);
  });

  it("pinning twice does not repeat it, and is a new object each time", () => {
    const once = pinUnit(EMPTY_LAYOUT, ALL, "a");
    expect(pinUnit(once, ALL, "a").pinned).toEqual(["a"]);
    expect(once).not.toBe(EMPTY_LAYOUT);
  });

  it("unpinAll drops the pins and keeps the order; reset drops the order and keeps the pins", () => {
    const l = layout(["b", "a", "c", "d"], ["c", "b"]);
    expect(unpinAll(l)).toEqual(layout(["b", "a", "c", "d"], []));
    expect(resetLayout(l)).toEqual(layout([], ["c", "b"]));
  });

  it("moveUnit swaps within the pinned area", () => {
    const l = layout(["a", "b", "c", "d"], ["a", "b", "c"]);
    expect(moveUnit(l, ALL, "b", -1).pinned).toEqual(["b", "a", "c"]);
    expect(moveUnit(l, ALL, "b", 1).pinned).toEqual(["a", "c", "b"]);
    expect(moveUnit(l, ALL, "a", -1)).toEqual(l);
    expect(moveUnit(l, ALL, "c", 1)).toEqual(l);
  });

  it("moveUnit swaps within the unpinned area and never across the pins", () => {
    const l = layout(["a", "b", "c", "d"], ["a"]);
    const out = arrange(ALL, moveUnit(l, ALL, "b", -1), Infinity, W);
    expect(ids(out.columns)).toEqual(["brand", "name", "a", "b", "c", "d"]);
    const right = arrange(ALL, moveUnit(l, ALL, "b", 1), Infinity, W);
    expect(ids(right.columns)).toEqual(["brand", "name", "a", "c", "b", "d"]);
  });

  it("moveUnit leaves hidden units where they are", () => {
    // x is remembered between b and c but not shown: moving b right swaps it with c, and x stays put
    const l = layout(["a", "b", "x", "c", "d"], []);
    const out = moveUnit(l, ALL, "b", 1);
    expect(out.order).toEqual(["a", "c", "x", "b", "d"]);
  });

  it("moveUnit moves a linked unit as one", () => {
    const y = col("y");
    const m = col("m", { with: "y" });
    const cols = [BRAND, NAME, A, y, m, B];
    const out = arrange(cols, moveUnit(EMPTY_LAYOUT, cols, "y", -1), Infinity, W);
    expect(ids(out.columns)).toEqual(["brand", "name", "y", "m", "a", "b"]);
  });
});

describe("pinProblem", () => {
  const widthOf = () => 100;
  it("is null when the unit can be pinned", () => {
    expect(pinProblem(ALL, EMPTY_LAYOUT, "a", 300, widthOf)).toBeNull();
  });
  it("says when it would not fit", () => {
    expect(pinProblem(ALL, layout([], ["a", "b"]), "c", 250, widthOf)).toBe("Pinned columns can use at most half the sheet");
    expect(pinProblem(ALL, EMPTY_LAYOUT, "a", 50, widthOf)).toBe("Pinned columns can use at most half the sheet");
  });
  it("says when it is already pinned, and that Brand and Label are always pinned", () => {
    expect(pinProblem(ALL, layout([], ["a"]), "a", 300, widthOf)).toBe("Already pinned");
    expect(pinProblem(ALL, EMPTY_LAYOUT, "brand", 300, widthOf)).toBe("Brand and Label are always pinned");
    expect(pinProblem(ALL, EMPTY_LAYOUT, "name", 300, widthOf)).toBe("Brand and Label are always pinned");
  });
  it("counts pins that are not shown against no one: only held width counts", () => {
    expect(pinProblem([BRAND, NAME, A, B], layout([], ["c"]), "a", 100, widthOf)).toBeNull();
  });
});

describe("dropSlot", () => {
  const spans = [
    { left: 0, right: 100 },
    { left: 100, right: 200 },
    { left: 200, right: 300 },
  ];
  it("is the number of other units whose middle is left of the pointer", () => {
    expect(dropSlot(20, spans, 2)).toBe(0);
    expect(dropSlot(150, spans, 0)).toBe(0);
    expect(dropSlot(160, spans, 0)).toBe(1);
    expect(dropSlot(999, spans, 0)).toBe(2);
    expect(dropSlot(-50, spans, 1)).toBe(0);
  });
});

describe("placeUnit", () => {
  const order = ["a", "b", "c", "d"];
  const noneHeld: string[] = [];

  it("moves a unit to a slot among the shown units of its area", () => {
    expect(placeUnit(layout(order, []), ALL, "c", 0, noneHeld).order).toEqual(["c", "a", "b", "d"]);
    expect(placeUnit(layout(order, []), ALL, "a", 3, noneHeld).order).toEqual(["b", "c", "d", "a"]);
    expect(placeUnit(layout(order, []), ALL, "b", 2, noneHeld).order).toEqual(["a", "c", "b", "d"]);
  });

  it("returns the same layout when the unit would not move", () => {
    const l = layout(order, []);
    expect(placeUnit(l, ALL, "c", 2, noneHeld)).toBe(l);
  });

  it("leaves units that are not shown where they are", () => {
    const l = layout(["a", "b", "x", "c", "d"], []);
    expect(placeUnit(l, ALL, "d", 1, noneHeld).order).toEqual(["a", "d", "b", "x", "c"]);
  });

  it("a held unit reorders the pinned list only, and cannot leave the held area", () => {
    const l = layout(order, ["a", "b", "c"]);
    const held = ["a", "b", "c"];
    const out = placeUnit(l, ALL, "a", 2, held);
    expect(out.pinned).toEqual(["b", "c", "a"]);
    expect(out.order).toEqual(order);
    expect(placeUnit(l, ALL, "a", 99, held).pinned).toEqual(["b", "c", "a"]);
    expect(placeUnit(l, ALL, "c", -5, held).pinned).toEqual(["c", "a", "b"]);
  });

  it("an unpinned unit stays after every held unit and is never pinned", () => {
    const l = layout(order, ["a"]);
    const out = placeUnit(l, ALL, "d", 0, ["a"]);
    expect(out.pinned).toEqual(["a"]);
    expect(ids(arrange(ALL, out, Infinity, W).columns)).toEqual(["brand", "name", "a", "d", "b", "c"]);
  });

  it("moves a linked unit as one", () => {
    const y = col("y");
    const m = col("m", { with: "y" });
    const dd = col("dd", { with: "y" });
    const cols = [BRAND, NAME, A, y, m, dd, B];
    const out = placeUnit(layout(["a", "y", "b"], []), cols, "y", 0, noneHeld);
    expect(ids(arrange(cols, out, Infinity, W).columns)).toEqual(["brand", "name", "y", "m", "dd", "a", "b"]);
  });

  it("a pinned unit that was not held moves among the unpinned and stays pinned", () => {
    const l = layout(order, ["a", "c"]);
    const out = placeUnit(l, ALL, "c", 0, ["a"]);
    expect(out.pinned).toEqual(["a", "c"]);
    expect(out.order).toEqual(["a", "c", "b", "d"]);
  });
});

describe("moveUnit with pins that did not fit", () => {
  it("a pin that is not held moves among the unpinned, and the unpinned step over it only when it is theirs", () => {
    const l = layout(["a", "b", "c", "d"], ["a", "c"]);
    const held = ["a"]; // c did not fit: it is drawn among the unpinned
    expect(moveUnit(l, ALL, "c", -1, held)).toEqual(layout(["a", "c", "b", "d"], ["a", "c"]));
    expect(moveUnit(l, ALL, "b", 1, held)).toEqual(layout(["a", "c", "b", "d"], ["a", "c"]));
    // the held pin has no held neighbour to swap with
    expect(moveUnit(l, ALL, "a", 1, held)).toBe(l);
  });
});
