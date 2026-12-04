import { unitOf, type Layout } from "./layout";
import type { SheetColumn } from "./sheet";

/**
 * The right-click menu on a column header: which items a column gets and which it cannot use right now. No React.
 * Like the row menu, an item that does not apply stays in the menu, dimmed with its reason, so the menu keeps its shape.
 */

export type ColumnMenuId = "pin" | "unpin" | "moveLeft" | "moveRight" | "unpinAll" | "reset";
export type ColumnMenuItem = {
  id: ColumnMenuId;
  label: string;
  /** Present when the column cannot use the item: the reason, shown as its tooltip. */
  disabled?: string;
  /** 0 Pin or Unpin, 1 the moves, 2 the resets. A separator is drawn between groups. */
  group: 0 | 1 | 2;
};

/** What the sheet knows that the menu needs: why this column cannot be pinned (null: it can), and whether it can move either way. */
export type ColumnMenuContext = { problem: string | null; canMoveLeft: boolean; canMoveRight: boolean };

export function columnMenuItems(column: SheetColumn, layout: Layout, ctx: ColumnMenuContext): ColumnMenuItem[] {
  // Brand and Label are always held first: nothing to choose.
  if (column.identity) return [];
  const pinned = layout.pinned.includes(unitOf(column));
  return [
    pinned ? { id: "unpin", label: "Unpin column", group: 0 } : { id: "pin", label: "Pin column", group: 0, ...(ctx.problem ? { disabled: ctx.problem } : {}) },
    { id: "moveLeft", label: "Move left", group: 1, ...(ctx.canMoveLeft ? {} : { disabled: "Already the first" }) },
    { id: "moveRight", label: "Move right", group: 1, ...(ctx.canMoveRight ? {} : { disabled: "Already the last" }) },
    { id: "unpinAll", label: "Unpin all columns", group: 2, ...(layout.pinned.length > 0 ? {} : { disabled: "Nothing is pinned" }) },
    { id: "reset", label: "Reset column order", group: 2, ...(layout.order.length > 0 ? {} : { disabled: "Already in the usual order" }) },
  ];
}
