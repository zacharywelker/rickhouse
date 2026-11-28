"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["S", "M", "T", "W", "T", "F", "S"];

const pad = (n: number) => String(n).padStart(2, "0");
/** A date as YYYY-MM-DD in the viewer's own calendar (not UTC, which shifts the day near midnight). */
export const isoOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** A real YYYY-MM-DD, or null. */
export function parseIso(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

/**
 * A month grid in the sheet's own type: ruled cells, the picked day inverted, today outlined. No library: the value is
 * an ISO string, and `max` (an ISO string) greys out the days after it, as the forms' date fields do.
 */
export function Calendar({ value, onPick, max, onClear }: { value: string; onPick: (iso: string) => void; max?: string | undefined; onClear?: (() => void) | undefined }) {
  const picked = parseIso(value);
  const today = new Date();
  const [view, setView] = React.useState(() => new Date((picked ?? today).getFullYear(), (picked ?? today).getMonth(), 1));
  const first = view.getDay();
  const count = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const lead: Array<number | null> = [...Array.from({ length: first }, () => null), ...Array.from({ length: count }, (_, i) => i + 1)];
  // Whole weeks, so no ragged end shows the grid's background.
  const cells: Array<number | null> = [...lead, ...Array.from({ length: (7 - (lead.length % 7)) % 7 }, () => null)];
  const step = (by: number) => setView(new Date(view.getFullYear(), view.getMonth() + by, 1));
  const nav = "inline-flex size-6 items-center justify-center border border-foreground bg-card hover:bg-foreground hover:text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div className="flex w-[224px] flex-col gap-1.5 p-2 text-[12px]" role="group" aria-label="Calendar">
      <div className="flex items-center justify-between gap-1">
        <button type="button" className={nav} aria-label="Previous month" onClick={() => step(-1)}><ChevronLeft className="size-3" /></button>
        <span className="font-semibold" aria-live="polite">{MONTHS[view.getMonth()]} {view.getFullYear()}</span>
        <button type="button" className={nav} aria-label="Next month" onClick={() => step(1)}><ChevronRight className="size-3" /></button>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
        {DAYS.map((d, i) => <span key={i}>{d}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-px bg-border">
        {cells.map((day, i) => {
          if (day === null) return <span key={`b${i}`} className="bg-card" />;
          const iso = isoOf(new Date(view.getFullYear(), view.getMonth(), day));
          const disabled = max !== undefined && iso > max;
          const isPicked = iso === value;
          return (
            <button
              key={iso} type="button" disabled={disabled} aria-label={iso} aria-pressed={isPicked} onClick={() => onPick(iso)}
              className={cn("h-7 bg-card tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:text-muted-foreground/50 disabled:hover:bg-card", iso === isoOf(today) && "font-semibold underline", isPicked && "bg-foreground text-background hover:bg-foreground")}
            >
              {day}
            </button>
          );
        })}
      </div>
      <div className="flex justify-between text-[11px]">
        <button type="button" className="underline underline-offset-2" onClick={() => { const t = isoOf(today); if (max === undefined || t <= max) onPick(t); }}>Today</button>
        {onClear && value !== "" ? <button type="button" className="underline underline-offset-2" onClick={onClear}>Clear</button> : null}
      </div>
    </div>
  );
}
