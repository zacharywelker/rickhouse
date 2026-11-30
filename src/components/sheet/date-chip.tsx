"use client";

import * as React from "react";
import { CalendarDays } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { BARE_INPUT, CHIP, CHIP_LABEL } from "./chip-styles";
import { Calendar, parseIso } from "./calendar";

const pad = (n: number) => String(n).padStart(2, "0");
/** What the box shows: MM-DD-YYYY for a real date, and whatever was typed for anything else (so a half-typed date is not rewritten under the cursor). */
export const toDisplay = (value: string): string => {
  const date = parseIso(value);
  return date ? `${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${date.getFullYear()}` : value;
};
/** A typed MM-DD-YYYY (or MM/DD/YYYY) as the ISO date the form posts; anything else comes back as typed, for the server to say what is wrong with it. */
export const fromTyped = (typed: string): string => {
  const match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(typed.trim());
  if (!match) return typed;
  const iso = `${match[3]}-${pad(Number(match[1]))}-${pad(Number(match[2]))}`;
  return parseIso(iso) ? iso : typed;
};

/**
 * A date as a chip: type YYYY-MM-DD straight in (it posts as typed, as the native date box did), or open the sheet's calendar.
 * `bare` drops the label (the opened-on date has its own caption).
 */
export function DateChip({
  id,
  name,
  label,
  value,
  onChange,
  max,
  error,
  errorId,
  inputRef,
  className,
}: {
  id: string;
  name?: string | undefined;
  label: string;
  value: string;
  onChange: (value: string) => void;
  max?: string | undefined;
  error?: boolean;
  errorId?: string | undefined;
  inputRef?: ((node: HTMLInputElement | null) => void) | undefined;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <label className={cn(CHIP, error && "border-destructive", className)}>
        <span className={CHIP_LABEL}>{label}</span>
        {/* The box shows MM-DD-YYYY; the form posts the ISO date through the hidden input. */}
        {name ? <input type="hidden" name={name} value={value} /> : null}
        <input
          id={id} ref={inputRef} type="text" inputMode="numeric" autoComplete="off" placeholder="MM-DD-YYYY" aria-label={label}
          value={toDisplay(value)} onChange={(event) => onChange(fromTyped(event.target.value))} aria-invalid={error ? true : undefined} aria-describedby={errorId}
          className={cn(BARE_INPUT, "w-[78px]")}
        />
        <PopoverTrigger asChild>
          <button type="button" aria-label="Open calendar" className="-mr-1 inline-flex size-4 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <CalendarDays className="size-3.5" aria-hidden="true" />
          </button>
        </PopoverTrigger>
      </label>
      <PopoverContent aria-label={`Calendar for ${label}`} className="w-auto p-0" align="start" style={{ minWidth: 0 }}>
        <Calendar value={value} max={max} onPick={(iso) => { onChange(iso); setOpen(false); }} onClear={() => { onChange(""); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
}
