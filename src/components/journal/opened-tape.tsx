"use client";

import { useState } from "react";
import { Calendar } from "@/components/sheet/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-03" as "Dec 3", read from the string so no time zone shifts the day. */
const short = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const LINK = "underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The yellow painter's tape on an opened bottle (the mock's `.tape` / `.tape.tb`, lines 53 and 250, and `tapeHTML` / `bindTape`,
 * lines 538-540). It reads "Opened Dec 3", or "Opened" when the date is unknown; click it for a calendar with "Date unknown" and
 * "Mark sealed". Nothing is written until Save.
 */
export function OpenedTape({ openedOn, today, onDate, onUnknown, onSeal, align = "start" }: {
  openedOn: string;
  today: string;
  onDate: (iso: string) => void;
  onUnknown: () => void;
  onSeal: () => void;
  /** Which edge of the tape the calendar lines up with; "end" opens it leftward, for a tape at a column's right edge. */
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const done = (action: () => void) => () => { action(); setOpen(false); };
  const text = openedOn ? `Opened ${short(openedOn)}` : "Opened";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button" data-testid="opened-tape" title="Change the opened date"
          aria-label={`${openedOn ? `Opened ${short(openedOn)}` : "Opened, date unknown"}. Change the opened date, or mark the bottle sealed`}
          className="inline-block -rotate-[1.5deg] cursor-pointer border-0 bg-[#E7C84A] px-2 py-px text-[11px] font-semibold text-[#242424] hover:bg-[#d9b93a] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {text}
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label="Calendar for Opened" className="w-auto p-0" align={align} style={{ minWidth: 0 }}>
        <Calendar value={openedOn} max={today || undefined} onPick={(iso) => { onDate(iso); setOpen(false); }} />
        <div className="flex justify-between border-t border-foreground/18 px-2 pt-1.5 pb-2 text-[11px]">
          <button type="button" className={LINK} onClick={done(onUnknown)}>Date unknown</button>
          <button type="button" className={LINK} onClick={done(onSeal)}>Mark sealed</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
