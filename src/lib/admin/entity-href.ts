import type { CellValue } from "./types";

export function entityHref(
  resource: string,
  row: { id: number; values: Record<string, CellValue> },
): string | null {
  switch (resource) {
    case "companies":
    case "brands":
    case "distilleries":
    case "finishes":
    case "stores":
    case "cooperages": {
      const slug = row.values.slug;
      return typeof slug === "string" && slug.trim() ? `/${resource}/${slug}` : null;
    }
    case "mashbills":
    case "ingredients":
      return `/${resource}/${row.id}`;
    default:
      return null;
  }
}
