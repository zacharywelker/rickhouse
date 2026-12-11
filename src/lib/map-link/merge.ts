import { normalizeLocation, type Location } from "@/lib/places";
import type { MapLinkPin } from "./parse";

const placeFields = ["city", "state", "country"] as const;
export type ImportFields = Record<"name" | (typeof placeFields)[number], string>;
export type ImportDetails = { name: string | null; place: Location; pin: MapLinkPin | null };
export type ImportProposal = {
  values: ImportFields;
  filled: (keyof ImportFields)[];
  conflicts: (keyof Location)[];
  pin: MapLinkPin | null;
};

export function sameImportPlace(a: Location, b: Location): boolean {
  return placeFields.every((key) => a[key] === b[key]);
}

export function proposeMapImport(
  current: ImportFields,
  details: ImportDetails,
  { online }: { online?: boolean },
): ImportProposal {
  const values = { ...current };
  const filled: ImportProposal["filled"] = [];
  if (!current.name.trim() && details.name) {
    values.name = details.name;
    filled.push("name");
  }
  if (online) return { values, filled, conflicts: [], pin: null };

  const comparable = normalizeLocation({ ...current, country: current.country.trim() || details.place.country });
  const conflicts = placeFields.filter((key) => current[key].trim() && details.place[key] &&
    comparable[key]?.toLowerCase() !== details.place[key]?.toLowerCase());
  if (conflicts.length) return { values, filled, conflicts, pin: null };

  for (const key of placeFields) {
    const value = details.place[key];
    if (!current[key].trim() && value) {
      values[key] = value;
      filled.push(key);
    }
  }
  return { values, filled, conflicts, pin: details.pin };
}
