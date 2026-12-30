import { assignmentLabel, choiceOf, readAssignment } from "../mashbill-styles/catalog";
import type { DuplicateKind } from "./duplicate-kinds";

export type Adoptable = {
  field: string;
  label: string;
  value: unknown;
  /** How the value reads on the card, when the raw value would not (a category's name, not its id). */
  display?: string;
  /** What the survivor has instead, when it has something different: a conflict, not a gap. */
  current?: string | null;
  /** Ticked when the card opens. Absent or true: yes. False: a conflict, kept as the survivor's until the owner chooses. */
  defaultOn?: boolean;
};

export const ADOPTABLE: Record<DuplicateKind, readonly { field: string; label: string }[]> = {
  // Labels carry facts through the picker (`KEEPABLE_FACTS`), not through adoption.
  labels: [],
  brands: [
    { field: "companyId", label: "Company" },
    { field: "notes", label: "Notes" },
  ],
  distilleries: [
    { field: "city", label: "City" },
    { field: "state", label: "State" },
    { field: "region", label: "Region" },
    { field: "dspNumber", label: "DSP number" },
    { field: "nomNumber", label: "NOM number" },
    { field: "founded", label: "Founded" },
    { field: "companyId", label: "Company" },
    { field: "notes", label: "Notes" },
  ],
  companies: [
    { field: "city", label: "City" },
    { field: "state", label: "State" },
    { field: "country", label: "Country" },
    { field: "notes", label: "Notes" },
  ],
  finishes: [
    { field: "finishType", label: "Finish type" },
    { field: "notes", label: "Notes" },
  ],
  ingredients: [{ field: "family", label: "Family" }],
  mashbills: [{ field: "styleChoice", label: "Style" }],
  cooperages: [
    { field: "city", label: "City" },
    { field: "state", label: "State" },
    { field: "country", label: "Country" },
    { field: "notes", label: "Notes" },
  ],
  stores: [
    { field: "city", label: "City" },
    { field: "state", label: "State" },
    { field: "country", label: "Country" },
    { field: "url", label: "URL" },
    { field: "notes", label: "Notes" },
  ],
  tags: [{ field: "color", label: "Color" }],
};

const isEmpty = (value: unknown) => value === null || value === undefined || (typeof value === "string" && value.trim() === "");

/** A field's value on a loaded row. A mashbill's `styleChoice` is its hand pick ("family/style"), empty when Automatic. */
export function adoptableValue(field: string, row: Record<string, unknown>): unknown {
  if (field !== "styleChoice") return row[field];
  return row.stylePicked === true ? choiceOf(readAssignment(row.styleFamily as string | null ?? null, row.styleLevel as string | null ?? null)) : "";
}

const styleLabel = (choice: unknown): string => {
  const [family = null, style = null] = String(choice).split("/");
  return assignmentLabel(readAssignment(family, style));
};

export function planAdoption(kind: DuplicateKind, survivor: Record<string, unknown>, removed: Record<string, unknown>): Adoptable[] {
  const offered: Adoptable[] = [];
  for (const { field, label } of ADOPTABLE[kind]) {
    const value = adoptableValue(field, removed);
    if (isEmpty(value)) continue;
    if (field === "styleChoice") {
      const current = adoptableValue(field, survivor);
      if (current === value) continue;
      offered.push(isEmpty(current)
        ? { field, label, value, display: styleLabel(value) }
        : { field, label, value, display: styleLabel(value), current: styleLabel(current), defaultOn: false });
      continue;
    }
    if (kind === "finishes" && field === "finishType") {
      if (survivor[field] !== "other" || value === "other") continue;
    } else if (!isEmpty(survivor[field])) continue;
    offered.push({ field, label, value });
  }
  return offered;
}

export function allowedAdoptions(kind: DuplicateKind, requested: readonly string[]): string[] {
  const allowed = new Set(ADOPTABLE[kind].map(({ field }) => field));
  return [...new Set(requested)].filter((field) => allowed.has(field));
}
