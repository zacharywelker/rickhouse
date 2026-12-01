import type { FieldGroup } from "@/db/schema";
import type { CategoryKind } from "@/lib/expressions/rules";
import { EDITORS } from "./editors";
import type { SheetBottle, SheetColumn, SheetLabel, SheetRow } from "./sheet";

/** A category as the column rule sees it: its field group, its kind and its slug (single malts have no mashbill, by slug). */
export type CategoryShape = { group: FieldGroup | "other"; kind: CategoryKind; slug?: string | null };

const PROBE_CATEGORY = -1;

/**
 * A row of a spirit in this category with every optional switch on (aged rum, aged gin, a single barrel, a private pick),
 * so a column that only needs a switch still counts: the Fields picker offers what the category can ever use,
 * not what the rows happen to have set today.
 */
function probe({ group, kind, slug }: CategoryShape): { row: SheetRow; kinds: Record<number, CategoryKind> } {
  const label = { fieldGroup: group, categoryId: PROBE_CATEGORY, categorySlug: slug ?? null, isAged: true, isAgedGin: true, tequilaClass: null } as unknown as SheetLabel;
  const bottle = { isSingleBarrel: true, isSingleBarrelPick: true, tequilaClass: null } as unknown as SheetBottle;
  return { row: { key: "probe", label, bottle }, kinds: { [PROBE_CATEGORY]: kind } };
}

/**
 * Whether a column means anything for spirits of this category. It asks the column's own cell rule (the one that says
 * "Not used for this spirit" on a cell), so there is one answer to "does this field apply", not two.
 * A column with no rule applies to every spirit; a column shown with another (the age boxes) follows that one.
 */
export function columnFitsCategory(column: SheetColumn, category: CategoryShape): boolean {
  const editor = EDITORS[column.with ?? column.id];
  if (!editor?.applies) return true;
  const { row, kinds } = probe(category);
  return editor.applies(row, kinds);
}

/** Whether a column fits at least one of the categories. No categories: every column fits. */
export function columnFitsAny(column: SheetColumn, categories: ReadonlyArray<CategoryShape>): boolean {
  return categories.length === 0 || categories.some((category) => columnFitsCategory(column, category));
}
