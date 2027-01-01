"use client";

import * as React from "react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { serialiseFilters, type BottleFilters } from "@/lib/bottles/filters";

/**
 * The URL is the state. Every change writes a new query string and navigates,
 * which makes any view bookmarkable and the back button meaningful (SPEC M4).
 */
export function useGridFilters(filters: BottleFilters) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = React.useTransition();
  // The latest state, picked up by the next click at once: the server's filters only change when the page answers, so two quick
  // changes made from them would drop the first. It follows the URL again when the navigation settles, fails or goes Back.
  const [current, setCurrent] = React.useOptimistic(filters);

  const apply = React.useCallback(
    (patch: Partial<BottleFilters>) => {
      // Any change to what is being shown sends you back to page one;
      // staying on page 7 of a list that now has two pages is a dead end.
      const resetsPage = Object.keys(patch).some((key) => key !== "page");
      const next: BottleFilters = { ...current, ...patch, ...(resetsPage ? { page: 1 } : {}) };
      const query = serialiseFilters(next);
      startTransition(() => {
        setCurrent(next);
        // pathname is this page's own route; typedRoutes cannot see that.
        router.push((query === "" ? pathname : `${pathname}?${query}`) as Route, { scroll: false });
      });
    },
    [current, setCurrent, pathname, router],
  );

  /** Adds or removes one id from a multi-select filter. */
  const toggleId = React.useCallback(
    (key: "categoryIds" | "brandIds" | "distilleryIds" | "mashbillIds" | "finishIds" | "storeIds" | "tagIds",
      id: number) => {
      const ids = current[key];
      apply({ [key]: ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id] });
    },
    [current, apply],
  );

  return { apply, toggleId, pending, current };
}
