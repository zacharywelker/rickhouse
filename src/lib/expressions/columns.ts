import type { FieldSpec } from "@/lib/admin/types";
import type { FieldGroup } from "@/db/schema";
import { EXPRESSION_SECTIONS, sectionVisible, type FormSection } from "./fields";
import type { LabelSort } from "./filters";

/**
 * The labels table's columns.
 *
 * Every field on the label form has a column, so anything you can set on a
 * label you can also see — and, with the grid unlocked, correct — without
 * opening it. That is far too many to show at once, so only the ones that
 * answer "which label is this, and what does it cost" are on by default; the
 * rest are a click away in the column picker.
 *
 * Grouped the way the form is, so the picker reads like the form and a whole
 * section (Rum detail, say) can be switched on or off at once. A column whose
 * section does not apply to a row's category — esters on a bourbon — shows
 * nothing for that row, the same rule that hides the section on the form.
 */
export type LabelColumn = {
  id: string;
  label: string;
  /** The form fields behind this column. Empty for derived columns. */
  specs: FieldSpec[];
  sort?: LabelSort;
  numeric?: boolean;
  /** A row without its name is not identifiable, so that one never hides. */
  locked?: boolean;
};

export type LabelColumnGroup = {
  id: string;
  title: string;
  /** The form section behind the group, for the per-category rule. */
  section?: FormSection;
  columns: LabelColumn[];
};

function section(id: string): FormSection {
  const found = EXPRESSION_SECTIONS.find((s) => s.id === id);
  if (!found) throw new Error(`No label form section "${id}"`);
  return found;
}

function spec(name: string): FieldSpec {
  for (const s of EXPRESSION_SECTIONS) {
    const found = s.fields.find((f) => f.name === name);
    if (found) return found;
  }
  throw new Error(`No label form field "${name}"`);
}

/** Form fields that are too long or too internal to be a table column. */
const NOT_COLUMNS: ReadonlySet<string> = new Set(["slug", "description"]);

/** Shorter header text for the table than the form's label. */
const SHORT_LABELS: Readonly<Record<string, string>> = { isBottledInBond: "BiB" };

function field(name: string, extra: Partial<LabelColumn> = {}): LabelColumn {
  const s = spec(name);
  return { id: name, label: SHORT_LABELS[name] ?? s.label, specs: [s], numeric: s.kind === "number", ...extra };
}

/** Every field of a section, in form order. */
const all = (id: string) =>
  section(id)
    .fields.filter((f) => !NOT_COLUMNS.has(f.name))
    .map((f) => field(f.name, {
      ...(id === "agave" && f.name === "isAdditiveFree" ? { id: "agaveAdditiveFree" } : {}),
      ...(id === "liqueur" && ["originCountry", "originRegion"].includes(f.name) ? { id: `liqueur-${f.name}` } : {}),
    }));

export const LABEL_COLUMN_GROUPS: ReadonlyArray<LabelColumnGroup> = [
  {
    id: "identity",
    title: "Identity",
    section: section("identity"),
    columns: [
      field("brandId", { id: "brand", sort: "brand" }),
      field("name", { label: "Label", sort: "name", locked: true }),
      field("categoryId", { id: "category", sort: "category" }),
    ],
  },
  {
    id: "strength",
    title: "Strength and age",
    section: section("strength"),
    columns: [
      field("proof", { sort: "proof" }),
      { id: "abv", label: "ABV", specs: [], numeric: true },
      // One column over the three fields, the way the form shows them.
      { id: "age", label: "Age", specs: [spec("ageYears"), spec("ageMonths"), spec("ageDays")], sort: "age", numeric: true },
      field("tequilaClass"),
      field("brandyGrade"),
      field("isAgedGin"),
      field("isAged"),
      field("ageStatement"),
      // Navy Strength or Overproof, worked out from the proof and the category.
      { id: "strength", label: "Strength", specs: [] },
      field("isCaskStrength"),
      field("alwaysSingleBarrel"),
      field("barrelFilledOn"),
      field("bottledOn"),
      field("isStraight"),
      field("isNas"),
    ],
  },
  { id: "still", title: "Still", section: section("still"), columns: all("still") },
  { id: "process", title: "Process", section: section("process"), columns: all("process") },
  { id: "rum", title: "Rum detail", section: section("rum"), columns: all("rum") },
  { id: "gin", title: "Gin detail", section: section("gin"), columns: all("gin") },
  { id: "agave", title: "Agave detail", section: section("agave"), columns: all("agave") },
  { id: "brandy", title: "Brandy detail", section: section("brandy"), columns: all("brandy") },
  { id: "amaro", title: "Amaro detail", section: section("amaro"), columns: all("amaro") },
  { id: "liqueur", title: "Liqueur detail", section: section("liqueur"), columns: all("liqueur") },
  {
    id: "commercial",
    title: "On the shelf",
    section: section("identity"),
    columns: [field("msrp", { sort: "msrp" }), field("sizeMl"), field("upc")],
  },
  {
    id: "links",
    title: "Where it came from",
    columns: [
      { id: "distilleries", label: "Distilleries", specs: [] },
      { id: "mashbills", label: "Mashbills", specs: [] },
      { id: "ingredients", label: "Ingredients / Flavors", specs: [] },
      { id: "finishes", label: "Finishes / Cask Types", specs: [] },
    ],
  },
  {
    id: "collection",
    title: "Collection",
    columns: [{ id: "bottles", label: "Bottles", specs: [], sort: "bottles", numeric: true }],
  },
];

export const LABEL_COLUMNS: ReadonlyArray<LabelColumn> = LABEL_COLUMN_GROUPS.flatMap((group) => group.columns);

export const LABEL_COLUMN_IDS: ReadonlySet<string> = new Set(LABEL_COLUMNS.map((column) => column.id));

/** What the table shows until you choose otherwise. */
export const DEFAULT_LABEL_COLUMNS: ReadonlyArray<string> = ["brand", "name", "category", "proof", "msrp", "bottles"];

/**
 * Known ids only, the locked ones always included, in table order — so two
 * choices of the same columns compare equal whatever order they were made in.
 */
export function normaliseLabelColumns(ids: Iterable<string>): string[] {
  const chosen = new Set(ids);
  return LABEL_COLUMNS.filter((column) => column.locked || chosen.has(column.id)).map((column) => column.id);
}

/** Whether a group's form section applies to a label of this spirit: the form's own rule. */
export function groupApplies(group: LabelColumnGroup, fieldGroup: FieldGroup): boolean {
  return !group.section || sectionVisible(group.section, fieldGroup, {});
}
