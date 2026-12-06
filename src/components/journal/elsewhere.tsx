"use client";

import { useState } from "react";
import { BARE_INPUT, CHIP } from "@/components/sheet/chip-styles";
import type { TastingSource } from "@/db/schema";
import { CHIP_BUTTON, Caret, MenuChip, MenuOption } from "./bottle-menu";

/**
 * The data model's remote sources, in menu order. The mock also lists "Other", but TASTING_SOURCES (src/db/schema.ts) has no such
 * value, so it is left out here rather than invented.
 */
export const ELSEWHERE_SOURCES: ReadonlyArray<{ value: Exclude<TastingSource, "owned">; label: string }> = [
  { value: "bar", label: "Bar" },
  { value: "bottle_share", label: "Bottle share" },
  { value: "sample", label: "Sample" },
  { value: "store_pour", label: "Store pour" },
];

/** The `[source ▾][Where?]` half of the joined Elsewhere chips (the `.joined` rule, mock line 306); the first part is the caller's. */
export function ElsewhereParts({ source, place, onSource, onPlace }: {
  source: TastingSource;
  place: string;
  onSource: (source: TastingSource) => void;
  onPlace: (place: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = ELSEWHERE_SOURCES.find((option) => option.value === source) ?? ELSEWHERE_SOURCES[0]!;
  return (
    <>
      <MenuChip
        label="Source" open={open} onOpenChange={setOpen}
        trigger={
          <button type="button" data-testid="source-chip" aria-haspopup="listbox" aria-label={`Source: ${current.label}`} className={CHIP_BUTTON}>
            <span className="font-semibold">{current.label}</span><Caret />
          </button>
        }
      >
        {ELSEWHERE_SOURCES.map((option) => (
          <MenuOption key={option.value} selected={option.value === current.value} onSelect={() => { onSource(option.value); setOpen(false); }}>
            <span className={option.value === current.value ? "font-semibold" : undefined}>{option.label}</span>
          </MenuOption>
        ))}
      </MenuChip>
      <label className={CHIP}>
        <input
          aria-label="Where was it" placeholder="Where?" size={12} autoComplete="off" value={place}
          onChange={(event) => onPlace(event.target.value)}
          className={`${BARE_INPUT} w-24`}
        />
      </label>
    </>
  );
}
