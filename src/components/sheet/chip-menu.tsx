"use client";

import * as React from "react";
import { ChevronsUpDown } from "lucide-react";
import { Command, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { CHIP, CHIP_LABEL } from "./chip-styles";

/**
 * A short choice as a chip that opens the sheet's own menu, in place of a native `<select>` (whose open list the browser draws).
 * Posts through one hidden input like the select did. The menu is a listbox: arrows move, Enter picks, Escape closes.
 */
export function ChipMenu({
  id,
  name,
  label,
  value,
  options,
  onChange,
  error,
  bare = false,
  defaultOpen = false,
  className,
}: {
  id: string;
  /** The posted field; leave out where a parent posts the value itself. */
  name?: string;
  label: string;
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
  error?: string | undefined;
  /** No label inside the chip. */
  bare?: boolean;
  /** Opens at once: the menu a "+" chip stands for. */
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  // The menu a "+" chip stands for opens once the chip that was clicked is gone, so the same click cannot close it again.
  React.useEffect(() => {
    if (!defaultOpen) return;
    const timer = window.setTimeout(() => setOpen(true), 0);
    return () => window.clearTimeout(timer);
  }, [defaultOpen]);
  const listId = React.useId();
  const selected = options.find((option) => option.value === value);
  return (
    <>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            id={id} type="button" role="combobox" aria-label={label} aria-haspopup="listbox" aria-controls={listId} aria-expanded={open} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
            className={cn(CHIP, "cursor-pointer", error && "border-destructive", className)}
          >
            {bare ? null : <span className={CHIP_LABEL}>{label}</span>}
            <span className="font-semibold">{selected?.label ?? ""}</span>
            <ChevronsUpDown className="size-3 shrink-0 opacity-60" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent aria-label={label} className="w-auto p-0" style={{ minWidth: "var(--radix-popover-trigger-width)" }}>
          <Command shouldFilter={false}>
            <CommandList id={listId} role="listbox" aria-label={label}>
              {options.map((option) => (
                <CommandItem
                  key={option.value} value={option.value} role="option" aria-selected={option.value === value}
                  onSelect={() => { onChange(option.value); setOpen(false); }}
                >
                  <span className={cn(option.value === value && "font-semibold")}>{option.label || "None"}</span>
                  {option.value === value ? <span aria-hidden="true" className="ml-auto pl-3 text-[11px]">✓</span> : null}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </>
  );
}
