"use client";

import { Button } from "@/components/ui/button";
import type { Precision } from "@/lib/map/precision";

type PlaceFilterValue = Precision | "all";

const choices = [
  ["all", "All"],
  ["city", "City"],
  ["state", "State only"],
  ["country", "Country only"],
  ["none", "No place"],
] as const;

export function PlaceFilter({ value, counts, onChange }: {
  value: PlaceFilterValue;
  counts: Record<PlaceFilterValue, number>;
  onChange: (next: PlaceFilterValue) => void;
}) {
  return (
    <div role="group" aria-label="Place precision" className="flex flex-wrap gap-1.5">
      {choices.map(([choice, label]) => (
        <Button
          key={choice}
          type="button"
          variant={value === choice ? "default" : "outline"}
          size="sm"
          aria-pressed={value === choice}
          onClick={() => onChange(choice)}
        >
          {label} ({counts[choice]})
        </Button>
      ))}
    </div>
  );
}
