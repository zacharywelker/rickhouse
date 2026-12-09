"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { PAGE_SIZES } from "@/lib/expressions/filters";
import { serialiseListState, type LabelListState } from "@/lib/expressions/list-types";
import { cn } from "@/lib/utils";
import { useLabelListState } from "./label-list-filters";

/** First, last, the current page and one either side, with an ellipsis where numbers are left out. */
export function pageWindow(page: number, pageCount: number): Array<number | "…"> {
  const wanted = new Set([1, pageCount, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pageCount));
  const out: Array<number | "…"> = [];
  let last = 0;
  for (const n of [...wanted].sort((a, b) => a - b)) {
    if (n - last > 1) out.push("…");
    out.push(n);
    last = n;
  }
  return out;
}

const hrefFor = (state: LabelListState, page: number): Route => {
  const query = serialiseListState({ ...state, page });
  return (query === "" ? "/expressions" : `/expressions?${query}`) as Route;
};

const cell = "inline-flex h-8 min-w-8 items-center justify-center px-2 text-sm tabular-nums";

export function LabelListPager({ state, page, pageCount, total }: { state: LabelListState; page: number; pageCount: number; total: number }) {
  const { apply } = useLabelListState(state);
  const from = total === 0 ? 0 : (page - 1) * state.pageSize + 1;
  const to = Math.min(total, page * state.pageSize);
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-muted-foreground">{`Showing ${from}–${to} of ${total} ${total === 1 ? "label" : "labels"}`}</p>
      <div className="flex items-center gap-1">
        {page > 1 ? <Link href={hrefFor(state, page - 1)} className={cell}>Previous</Link> : <span aria-disabled="true" className={cn(cell, "text-muted-foreground")}>Previous</span>}
        {pageWindow(page, pageCount).map((n, index) =>
          n === "…" ? (
            <span key={`gap-${index}`} aria-hidden className={cn(cell, "text-muted-foreground")}>…</span>
          ) : n === page ? (
            <span key={n} aria-current="page" className={cn(cell, "border border-foreground font-medium")}>{n}</span>
          ) : (
            <Link key={n} href={hrefFor(state, n)} className={cn(cell, "hover:bg-muted")}>{n}</Link>
          ),
        )}
        {page < pageCount ? <Link href={hrefFor(state, page + 1)} className={cell}>Next</Link> : <span aria-disabled="true" className={cn(cell, "text-muted-foreground")}>Next</span>}
      </div>
      <label className="flex items-center gap-2 text-muted-foreground">
        Per Page
        <select value={state.pageSize} onChange={(e) => apply({ pageSize: Number(e.target.value) })} className="h-8 border border-input bg-background px-2 text-foreground">
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </label>
    </nav>
  );
}
