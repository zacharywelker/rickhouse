"use client";

import { Input } from "@/components/ui/input";
import { normalizeCountry, normalizeState, placeRegionLabel } from "@/lib/places";

export type PlaceValue = { city: string; state: string; country: string };

/** City, region and country on one line. The region and country are tidied on blur. */
export function PlaceFields({ value, onChange }: { value: PlaceValue; onChange: (next: PlaceValue) => void }) {
  const country = value.country.trim() === "" ? "" : normalizeCountry(value.country);
  const regionLabel = placeRegionLabel(country);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input aria-label="City" placeholder="City" value={value.city} onChange={(event) => onChange({ ...value, city: event.target.value })} className="h-10 w-32" />
      <Input
        aria-label={regionLabel}
        placeholder={regionLabel}
        value={value.state}
        onChange={(event) => onChange({ ...value, state: event.target.value })}
        onBlur={() => onChange({ ...value, state: normalizeState(value.state, normalizeCountry(value.country)) })}
        className="h-10 w-28"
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
