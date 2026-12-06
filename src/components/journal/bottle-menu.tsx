"use client";

import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ADD_CHIP, CHIP } from "@/components/sheet/chip-styles";
import { cn } from "@/lib/utils";
import { fillWords } from "@/lib/journal/fill";
import type { PickBottle } from "@/lib/nav-search/journal-pick";

export const CHIP_BUTTON = cn(CHIP, "cursor-pointer hover:bg-foreground/7");

/** The mock's `.chv` caret (line 247). */
export const Caret = () => <i aria-hidden="true" className="text-[11px] not-italic text-muted-foreground">▾</i>;

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
  const at = items.indexOf(document.activeElement as HTMLElement);
  event.preventDefault();
  items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
}

/** A chip that opens a listbox of options (the mock's `.bmenu`, lines 249-250). Children are `MenuOption`s. */
export function MenuChip({ trigger, label, open, onOpenChange, children }: {
  trigger: ReactNode;
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="start" sideOffset={5}
        className="w-auto min-w-[200px] rounded-none border-foreground bg-background py-[3px] shadow-[2px_2px_0_color-mix(in_srgb,var(--foreground)_18%,transparent)]"
      >
        <div role="listbox" aria-label={label} onKeyDown={moveFocus}>{children}</div>
      </PopoverContent>
    </Popover>
  );
}

export function MenuOption({ selected, onSelect, children }: { selected: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <button type="button" role="option" aria-selected={selected} onClick={onSelect} className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left hover:bg-foreground/7 focus-visible:bg-foreground/7 focus-visible:outline-none">
      {children}
      {selected ? <span aria-hidden="true" className="ml-auto pl-3 text-xs">✓</span> : null}
    </button>
  );
}

const opened = (bottle: PickBottle) => (bottle.isOpen ? `Open, ${fillWords(bottle.fillPct, false).toLowerCase()}` : "Sealed");

/**
 * Which bottle of this label: a chip that lists each owned bottle by its variant, then Elsewhere. Opens by itself the first time,
 * as the mock does for a label with several bottles. `bottleId` null with `chosen` is Elsewhere.
 */
export function BottleMenu({ bottles, bottleId, chosen, onBottle, onElsewhere }: {
  bottles: PickBottle[];
  bottleId: number | null;
  chosen: boolean;
  onBottle: (bottle: PickBottle) => void;
  onElsewhere: () => void;
}) {
  const [open, setOpen] = useState(false);
  const autoOpen = !chosen;
  // Opens once the click that picked the label is over, so that click cannot close it again.
  useEffect(() => {
    if (!autoOpen) return;
    const timer = window.setTimeout(() => setOpen(true), 0);
    return () => window.clearTimeout(timer);
  }, [autoOpen]);

  const current = bottles.find((bottle) => bottle.id === bottleId);
  const trigger = chosen ? (
    <button type="button" data-testid="bottle-chip" aria-haspopup="listbox" className={CHIP_BUTTON}>
      <span className="font-semibold">{current ? current.variant : "Elsewhere"}</span><Caret />
    </button>
  ) : (
    <button type="button" data-testid="bottle-chip" aria-haspopup="listbox" className={ADD_CHIP}>Which bottle? ▾</button>
  );

  return (
    <MenuChip trigger={trigger} label="Which bottle" open={open} onOpenChange={setOpen}>
      {bottles.map((bottle) => (
        <MenuOption key={bottle.id} selected={chosen && bottle.id === bottleId} onSelect={() => { onBottle(bottle); setOpen(false); }}>
          <div>
            <div className="text-[13px] font-semibold">{bottle.variant}</div>
            <div className="text-[11.5px] text-muted-foreground">{opened(bottle)}</div>
          </div>
        </MenuOption>
      ))}
      <div className="my-[3px] border-t border-foreground/18" />
      <MenuOption selected={chosen && bottleId === null} onSelect={() => { onElsewhere(); setOpen(false); }}>
        <div>
          <div className="text-[13px] font-semibold">Elsewhere</div>
          <div className="text-[11.5px] text-muted-foreground">Bar, sample, bottle share or store pour</div>
        </div>
      </MenuOption>
    </MenuChip>
  );
}
