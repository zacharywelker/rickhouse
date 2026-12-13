import type { Location } from "@/lib/places";
import type { MapLinkPin } from "./parse";

const placeFields = ["city", "state", "country"] as const;
export type ImportFields = Record<"name" | (typeof placeFields)[number], string>;
export type ImportDetails = { name: string | null; place: Location; pin: MapLinkPin | null };
export type ImportProposal = {
  values: ImportFields;
  updated: (keyof ImportFields)[];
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
  const updated: ImportProposal["updated"] = [];
  const fields = { name: details.name, ...details.place };
  const importedFields = online ? ["name"] as const : ["name", ...placeFields] as const;

  for (const key of importedFields) {
    const value = fields[key];
    if (value && value !== current[key]) {
      values[key] = value;
      updated.push(key);
    }
  }
  return { values, updated, pin: online ? null : details.pin };
}
