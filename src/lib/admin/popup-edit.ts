import type { CellValue } from "@/lib/admin/types";

/**
 * The form an edit popup submits. The server's `save` overwrites every column, so a field the popup does not show
 * would be erased unless it is sent back. Everything in `initial` is carried; `shown` (the popup's own state) wins.
 * A string is sent as is, so "" clears a field; `true` is "on"; `false` and `null` leave the key out.
 * The slug follows the name: kept while the name is unchanged, left out when it changes so the server regenerates it.
 */
export function editFormData(
  initial: Record<string, CellValue>,
  shown: Record<string, string | boolean | null>,
  omit: readonly string[] = [],
): FormData {
  const merged = new Map<string, string>();
  const put = (key: string, value: CellValue | string | boolean | undefined) => {
    if (value === true) merged.set(key, "on");
    else if (value === false || value === null || value === undefined) merged.delete(key);
    else merged.set(key, String(value));
  };
  for (const [key, value] of Object.entries(initial)) if (!omit.includes(key)) put(key, value);
  for (const [key, value] of Object.entries(shown)) put(key, value);
  if ("name" in shown && shown.name !== initial.name) merged.delete("slug");

  const form = new FormData();
  for (const [key, value] of merged) form.set(key, value);
  return form;
}
