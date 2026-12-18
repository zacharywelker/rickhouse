"use client";

import * as React from "react";
import { searchCatalogLabelsAction, type CatalogSearch } from "@/app/(app)/bottles/add/actions";

/**
 * The label search state shared by the Add page and Change label: the query, the category chip, and the debounced
 * answer. Each answer remembers what it answered, so a slower, older one never replaces a newer one, and "searching"
 * is simply "not answered yet". `active` false pauses the searching.
 */
export function useLabelSearch(active: boolean) {
  const [query, setQuery] = React.useState("");
  const [categoryId, setCategoryId] = React.useState<number | null>(null);
  const [answer, setAnswer] = React.useState<{ key: string; search: CatalogSearch } | null>(null);
  const searchKey = `${categoryId ?? ""}|${query}`;
  const search = answer?.search ?? null;
  const searching = active && answer?.key !== searchKey;

  React.useEffect(() => {
    if (!active) return;
    const key = `${categoryId ?? ""}|${query}`;
    let superseded = false;
    const timer = window.setTimeout(async () => {
      const result = await searchCatalogLabelsAction(query, categoryId).catch(() => null);
      if (result && !superseded) setAnswer({ key, search: result });
    }, 120);
    return () => {
      superseded = true;
      window.clearTimeout(timer);
    };
  }, [query, categoryId, active]);

  return { query, setQuery, categoryId, setCategoryId, search, searching };
}
