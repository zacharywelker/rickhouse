import { entityHref } from "./entity-href";
import type { CellValue } from "./types";

export function pathAfterEdit(
  resource: string,
  row: { id: number; values: Record<string, CellValue> },
  currentPath: string,
): string | null {
  const target = entityHref(resource, row);
  return target !== null && target !== currentPath ? target : null;
}
