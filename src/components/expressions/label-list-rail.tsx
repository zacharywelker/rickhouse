"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { serialiseListState, type LabelListPage, type LabelListState, type RailItem } from "@/lib/expressions/list-types";
import { cn } from "@/lib/utils";
import { useCurrencySymbol } from "@/components/currency-context";

/** What the table listens for when a jump lands on the page it is already showing. */
export const JUMP_EVENT = "label-list-jump";

const ALPHABET = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

/**
 * The jump rail (spec 5.11): a vertical strip of letters or value ticks. A jump goes to the page where the place begins and
 * lands on its row; the table unfolds the row's group and highlights it.
 */
export function LabelListRail({ rail, page, state }: { rail: LabelListPage["rail"]; page: number; state: LabelListState }) {
  const router = useRouter();
  const symbol = useCurrencySymbol();
  if (rail.caption === null) return null;

  const letters = rail.caption === "Brand" || rail.caption === "Label";
  const byLabel = new Map(rail.items.map((item) => [item.label, item]));
  const order = letters ? (state.group !== "brand" && state.desc ? [...ALPHABET.slice(1).reverse(), "#"] : ALPHABET) : rail.items.map((i) => i.label);

  const hrefFor = (item: RailItem): Route => {
    const query = serialiseListState({ ...state, page: item.page });
    return `${query === "" ? "/expressions" : `/expressions?${query}`}#label-${item.rowId}` as Route;
  };
  const jump = (event: React.MouseEvent, item: RailItem) => {
    event.preventDefault();
    if (item.page === page) {
      window.dispatchEvent(new CustomEvent(JUMP_EVENT, { detail: item.rowId }));
      return;
    }
    router.push(hrefFor(item), { scroll: false });
  };

  return (
    <nav aria-label={`Jump by ${rail.caption}`} className="sticky top-24 flex w-11 shrink-0 flex-col items-center gap-0.5 self-start text-xs">
      <span className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">{rail.caption}</span>
      {order.map((label) => {
        const item = byLabel.get(label);
        return item ? (
          <Link key={label} href={hrefFor(item)} onClick={(e) => jump(e, item)} className="px-1.5 py-0.5 tabular-nums hover:bg-muted">
            {rail.caption === "MSRP" ? `${symbol}${label}` : label}
          </Link>
        ) : (
          <span key={label} className={cn("px-1.5 py-0.5 tabular-nums text-muted-foreground/40")}>{label}</span>
        );
      })}
    </nav>
  );
}
