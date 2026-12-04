import { describe, expect, it } from "vitest";
import { columnMenuItems } from "../column-menu";
import type { Layout } from "../layout";
import type { SheetColumn } from "../sheet";

const col = (id: string, extra: Partial<SheetColumn> = {}): SheetColumn => ({ id, label: id, group: "bottle", cell: () => ({ text: "" }), ...extra }) as SheetColumn;
const layout = (order: string[], pinned: string[]): Layout => ({ order, pinned });
const free = { problem: null, canMoveLeft: true, canMoveRight: true };
const idsOf = (items: ReturnType<typeof columnMenuItems>) => items.map((i) => i.id);
const item = (items: ReturnType<typeof columnMenuItems>, id: string) => items.find((i) => i.id === id);

describe("columnMenuItems", () => {
  it("an unpinned column offers Pin, the moves, Unpin all and Reset", () => {
    const items = columnMenuItems(col("proof"), layout([], ["abv"]), free);
    expect(idsOf(items)).toEqual(["pin", "moveLeft", "moveRight", "unpinAll", "reset"]);
    expect(item(items, "pin")?.label).toBe("Pin column");
    expect(item(items, "pin")?.disabled).toBeUndefined();
  });

  it("a pinned column offers Unpin instead of Pin, never both", () => {
    const items = columnMenuItems(col("proof"), layout([], ["proof"]), free);
    expect(idsOf(items)).toEqual(["unpin", "moveLeft", "moveRight", "unpinAll", "reset"]);
    expect(item(items, "unpin")?.label).toBe("Unpin column");
  });

  it("a linked column pins as its unit: the menu follows the unit", () => {
    expect(idsOf(columnMenuItems(col("m", { with: "y" }), layout([], ["y"]), free))).toContain("unpin");
  });

  it("Pin is dimmed with the reason when it cannot be pinned", () => {
    const items = columnMenuItems(col("proof"), layout([], []), { ...free, problem: "Pinned columns can use at most half the sheet" });
    expect(item(items, "pin")?.disabled).toBe("Pinned columns can use at most half the sheet");
  });

  it("a move is dimmed with a reason at the end of its area", () => {
    const items = columnMenuItems(col("proof"), layout([], []), { ...free, canMoveLeft: false });
    expect(item(items, "moveLeft")?.disabled).toBeTruthy();
    expect(item(items, "moveRight")?.disabled).toBeUndefined();
    const right = columnMenuItems(col("proof"), layout([], []), { ...free, canMoveRight: false });
    expect(item(right, "moveRight")?.disabled).toBeTruthy();
  });

  it("Unpin all is dimmed when nothing is pinned, and Reset when there is no remembered order", () => {
    const items = columnMenuItems(col("proof"), layout([], []), free);
    expect(item(items, "unpinAll")?.disabled).toBeTruthy();
    expect(item(items, "reset")?.disabled).toBeTruthy();
    const some = columnMenuItems(col("proof"), layout(["a", "proof"], ["a"]), free);
    expect(item(some, "unpinAll")?.disabled).toBeUndefined();
    expect(item(some, "reset")?.disabled).toBeUndefined();
  });

  it("Brand and Label have no menu", () => {
    expect(columnMenuItems(col("brand", { identity: true }), layout([], []), free)).toEqual([]);
    expect(columnMenuItems(col("name", { identity: true }), layout([], ["x"]), free)).toEqual([]);
  });
});
