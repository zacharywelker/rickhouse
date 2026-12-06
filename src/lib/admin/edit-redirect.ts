import { entityHref } from "./entity-href";
import type { CellValue } from "./types";

export function movedTo(
  resource: string,
  before: { id: number; values: Record<string, CellValue> },
  after: { id: number; values: Record<string, CellValue> },
): string | null {
  const previous = entityHref(resource, before);
  const target = entityHref(resource, after);
  return previous !== null && target !== null && target !== previous ? target : null;
}
