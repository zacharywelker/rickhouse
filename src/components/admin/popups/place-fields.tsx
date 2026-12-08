"use client";

import { Input } from "@/components/ui/input";
import { normalizeCountry, normalizeState } from "@/lib/places";

export type PlaceValue = { city: string; state: string; country: string };

/** City, state and country on one line, as in the distillery popup. State and country are tidied when the field loses focus. */
export function PlaceFields({ value, onChange }: { value: PlaceValue; onChange: (next: PlaceValue) => void }) {
  const country = value.country.trim() === "" ? "" : normalizeCountry(value.country);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input aria-label="City" placeholder="City" value={value.city} onChange={(event) => onChange({ ...value, city: event.target.value })} className="h-10 w-32" />
      <Input
        aria-label="State"
        placeholder="State"
        value={value.state}
        onChange={(event) => onChange({ ...value, state: event.target.value })}
        onBlur={() => onChange({ ...value, state: normalizeState(value.state, normalizeCountry(value.country)) })}
        className="h-10 w-24"
      />
      <Input
        aria-label="Country"
        placeholder="Country"
        value={value.country}
        onChange={(event) => onChange({ ...value, country: event.target.value })}
        onBlur={() => onChange({ ...value, country })}
        className="h-10 w-28"
      />
    </div>
  );
}
