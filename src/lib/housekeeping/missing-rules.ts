import { HOME_COUNTRY, normalizeCountry } from "../places";
import { parsePhotoParams, type PerPage } from "./photo-params";

export const MISSING_TABS = ["distilleries", "finishes", "stores", "labels", "bottles"] as const;
export type MissingTab = (typeof MISSING_TABS)[number];
export const MISSING_FIELDS = {
  distilleries: ["location", "registry"],
  finishes: ["type"],
  stores: ["location"],
  labels: ["msrp", "proof", "age", "mashbill", "distillery"],
  bottles: ["price", "store", "date"],
} as const satisfies Record<MissingTab, readonly string[]>;
export type MissingField = (typeof MISSING_FIELDS)[MissingTab][number];
export const MISSING_TAB_LABELS: Record<MissingTab, string> = {
  distilleries: "Distilleries",
  finishes: "Finishes",
  stores: "Stores",
  labels: "Labels",
  bottles: "Bottles",
};
export const MISSING_FIELD_LABELS: Record<MissingField, string> = {
  location: "Location",
  registry: "DSP / NOM",
  type: "Type",
  msrp: "MSRP",
  proof: "Proof / ABV",
  age: "Age",
  mashbill: "Mashbill",
  distillery: "Distillery",
  price: "Price paid",
  store: "Store",
  date: "Date acquired",
};
export const DEFAULT_MISSING_TAB: MissingTab = "distilleries";
export const defaultFieldOf = (tab: MissingTab): MissingField => MISSING_FIELDS[tab][0];
export const fieldsOf = (tab: MissingTab): readonly MissingField[] => MISSING_FIELDS[tab];

export function parseMissing(sp: Record<string, string | string[] | undefined>): {
  missingTab: MissingTab;
  missingField: MissingField;
  missingOffset: number;
  missingPer: PerPage;
} {
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const tab = first(sp.mt);
  const field = first(sp.mf);
  const missingTab = MISSING_TABS.find((option) => option === tab) ?? DEFAULT_MISSING_TAB;
  const photos = parsePhotoParams({ offset: sp.mo, per: sp.mp });
  return {
    missingTab,
    missingField: fieldsOf(missingTab).find((option) => option === field) ?? defaultFieldOf(missingTab),
    missingOffset: photos.offset,
    missingPer: photos.per,
  };
}

export function registryKind(country: string | null | undefined): "DSP" | "NOM" | null {
  if (!country?.trim()) return null;
  const normalized = normalizeCountry(country);
  if (normalized === HOME_COUNTRY) return "DSP";
  if (normalized === "Mexico") return "NOM";
  return null;
}

/** What "Leave blank" is filed under in the decisions table; the key is the record's id. */
export const missingScope = (tab: MissingTab, field: MissingField): string => `missing:${tab}:${field}`;
/** A pill's count is keyed `tab:field` in `countMissing`; a tab's count is keyed by the tab alone. */
export const missingKey = (tab: MissingTab, field: MissingField): string => `${tab}:${field}`;
