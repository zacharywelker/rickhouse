import type { SheetRow } from "./sheet";

/**
 * The page a row opens in its own tab: the bottle's, or, when the row has no bottle (the Labels-only view, or a label
 * with none), the label's. A new, unsaved row has no page yet. No React, no network.
 */
export function pageFor(row: SheetRow): { href: string; label: string } | null {
  if (row.draft) return null;
  if (row.bottle !== null) return { href: `/bottles/${row.bottle.id}`, label: "Open bottle page" };
  return { href: `/expressions/${row.label.id}`, label: "Open label page" };
}
