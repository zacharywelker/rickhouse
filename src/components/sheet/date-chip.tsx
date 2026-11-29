"use client";

import * as React from "react";
import { CalendarDays } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { BARE_INPUT, CHIP, CHIP_LABEL } from "./chip-styles";
import { Calendar } from "./calendar";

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
        <input
          id={id} {...(name ? { name } : {})} ref={inputRef} type="text" inputMode="numeric" autoComplete="off" placeholder="YYYY-MM-DD" aria-label={label}
          value={value} onChange={(event) => onChange(event.target.value)} aria-invalid={error ? true : undefined} aria-describedby={errorId}
          className={cn(BARE_INPUT, "w-[78px]")}
        />
        <PopoverTrigger asChild>
          <button type="button" aria-label="Open calendar" className="-mr-1 inline-flex size-4 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <CalendarDays className="size-3.5" aria-hidden="true" />
          </button>
        </PopoverTrigger>
      </label>
      <PopoverContent className="w-auto p-0" align="start" style={{ minWidth: 0 }}>
        <Calendar value={value} max={max} onPick={(iso) => { onChange(iso); setOpen(false); }} onClear={() => { onChange(""); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
}
