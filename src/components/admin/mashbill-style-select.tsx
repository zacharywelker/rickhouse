"use client";

import * as React from "react";
import { FAMILIES, UNKNOWN, assignmentLabel, readAssignment } from "@/lib/mashbill-styles/catalog";
import { classifyMashbill } from "@/lib/mashbill-styles/rule";

/**
 * The Style field. Blank is Automatic, which shows what the recipe as typed would give; a Generic mashbill has no
 * recipe to read, so its blank is "Not set". Otherwise a value is a family ("corn") or "family/style".
 */
export function MashbillStyleSelect({
  id,
  value,
  onChange,
  isGeneric,
  isPartial,
  grains,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  isGeneric: boolean;
  isPartial: boolean;
  grains: readonly { grain: string; percent: string }[];
}) {
  const assignment = isGeneric ? UNKNOWN : classifyMashbill({ grains, isPartial });
  const blank = isGeneric
    ? "Not set"
    : assignment.family === "unknown"
      ? "Automatic: Unknown, pick one if you know it"
      : `Automatic: ${assignmentLabel(assignment)}`;

  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-10 w-full border border-input bg-card px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <option value="">{blank}</option>
      {FAMILIES.map((family) =>
        family.styles.length === 0 ? (
          <option key={family.key} value={family.key}>
            {family.name}
          </option>
        ) : (
          <optgroup key={family.key} label={family.name}>
            <option value={family.key}>{family.name}</option>
            {family.styles.map((style) => (
              <option key={style.key} value={`${family.key}/${style.key}`}>
                {assignmentLabel(readAssignment(family.key, style.key))}
              </option>
            ))}
          </optgroup>
        ),
      )}
    </select>
  );
}
