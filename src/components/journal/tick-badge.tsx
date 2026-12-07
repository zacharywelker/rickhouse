"use client";

import { useRouter } from "next/navigation";
import type { Route } from "next";
import { latestSelection, recordSelection, useSettleSelection } from "@/components/journal/compare-selection";
import { journalHref, type JournalUrl } from "@/lib/journal/url";
import { cn } from "@/lib/utils";

export const MAX_COMPARE = 4;

/**
 * The round tick badge that chooses a pour for comparing (the mock's `.tkb` and `.tkc`, journal-interactive-final.html lines 320-325).
 * Hidden until its row is hovered or focused; once anything is chosen it shows on every row. `url.cmp` holds the pours that really
 * exist. Choosing changes only `cmp` (with `replace`, so Back is not spammed) and never the selected tasting; a click is not the row's.
 */
export function TickBadge({ id, date, url, className }: { id: number; date: string; url: JournalUrl; className?: string }) {
  const router = useRouter();
  useSettleSelection(url);
  const checked = url.cmp.includes(id);
  const full = !checked && url.cmp.length >= MAX_COMPARE;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-disabled={full || undefined}
      aria-label={`Select for comparing: the pour of ${date}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const now = latestSelection(url).cmp;
        const on = now.includes(id);
        if (!on && now.length >= MAX_COMPARE) return;
        const next = { cmp: on ? now.filter((other) => other !== id) : [...now, id], cv: false };
        recordSelection(next);
        router.replace(journalHref({ ...url, ...next }) as Route, { scroll: false });
      }}
      className={cn(
        "inline-flex size-[19px] flex-none cursor-pointer items-center justify-center rounded-full border-[1.5px] border-foreground bg-background p-0 text-[11px] leading-none text-transparent opacity-0",
        "group-hover/pick:opacity-100 group-focus-within/pick:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        url.cmp.length > 0 && "opacity-100",
        "aria-checked:bg-foreground aria-checked:text-background aria-disabled:cursor-not-allowed aria-disabled:opacity-30!",
        className,
      )}
    >
      {"✓"}
    </button>
  );
}
