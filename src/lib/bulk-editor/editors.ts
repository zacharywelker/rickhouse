import type { FieldSpec } from "@/lib/admin/types";
import { proofToAbv } from "@/lib/bottles/proof";
import { BOTTLE_FIELDS } from "@/lib/expressions/bottle-fields";
import { EXPRESSION_SECTIONS } from "@/lib/expressions/fields";
import { formatDate, formatMoney, formatNumeric, humanise } from "@/lib/utils";
import { BOTTLE_AGE, LABEL_AGE } from "./age";
import { LINK_KEYS, linkEditor } from "./links";
import { designationEditor, GENERATED, storeEditor, type Kinds } from "./fields";
import type { LinkKey } from "./links";
import { PANEL_KEYS, panelEditor, type PanelKey } from "./panels";
import type { RefKind } from "./references";
import type { Cell, SheetColumn, SheetContext, SheetRow, SheetView } from "./sheet";

/**
 * Which cells can be edited, and how. An editor is the form's own field definition for the column (so a price is money
 * input and a date is a date input here exactly as on the bottle form), plus how to read the cell's value as the text
 * an input holds and how to show an edited value back.
 *
 * Only plain typed-in columns are here. Brand, Label, Category and Store need their autocompletes, a label's facts on a
 * bottle row need the lock that says they change every bottle on it, and the composite cells (age, designations) have
 * several fields behind one. Those come in later steps, and until they do those cells are simply not editable.
 */

/** The cells that pick from a list instead of taking a value: a brand, a label under it, a category. */
export type ComboKind = "brand" | "label" | "category";

export type CellEditor = {
  column: string;
  /** Set for a cell that picks from a list. Its `spec` is then unused, and what is chosen is kept with the row, not in the edits. */
  combo?: ComboKind;
  /** Set for a cell that opens the label form's own control for regions, older names or vintages (see `panels.ts`). */
  panel?: PanelKey;
  /** Set for a cell that opens the label form's own picker for one of its lists (distilleries, mashbills, finishes, ingredients). What is kept in the edits is that list as JSON (see `links.ts`). */
  links?: LinkKey;
  /** Set for a cell that picks a store, a cooperage, or one of the label's releases or names. What is chosen is kept in the edits as `id:12` or `new:Name` (see `references.ts`). */
  reference?: RefKind;
  /** The field's name on the form, and so on the server's patch. */
  field: string;
  /** A label column changes the label and every bottle on it; a bottle column changes that bottle only. */
  scope: "label" | "bottle";
  spec: FieldSpec;
  /** Blank is not allowed. */
  required?: boolean;
  /** A date that has to have already happened. */
  pastOnly?: boolean;
  /** Whether the cell means anything on this row, by the form's own rule (for the spirit, and what the row has already said). Where it does not, it is not editable. */
  applies?: (row: SheetRow, kinds: Kinds) => boolean;
  /** For one cell that sets several form fields from one choice (Cask / Bonded): the fields a value stands for. Otherwise `field` is the one it sets. */
  fieldsOf?: (value: string) => Record<string, boolean | string | null>;
  /** Why the cell is locked on this row, or null: another cell it excludes is filled in. A locked cell opens with a triple-click, like a label's facts on a bottle row. */
  lock?: (row: SheetRow, kinds: Kinds) => string | null;
  /** A message when a value is not allowed on this row, which the choice or the form's list alone cannot say. */
  check?: (value: string, row: SheetRow, kinds: Kinds) => string | null;
  /** Typing a character on the selected cell starts an edit that replaces the value. Not for dates: those are typed segment by segment. */
  typeToReplace: boolean;
  /** The cell's value as the text an input holds. */
  initial: (row: SheetRow) => string;
  /** An edited value as the cell shows it. */
  display: (value: string, ctx: SheetContext, row: SheetRow) => Cell;
};

const DASH: Cell = { text: "—", muted: true };
const bottleSpec = (name: string): FieldSpec => {
  const spec = BOTTLE_FIELDS.find((field) => field.name === name);
  if (!spec) throw new Error(`The bottle form has no field "${name}".`);
  return spec;
};

/**
 * The Status cell offers Owned and Open only. The sheet lists open and unopened bottles, so a bottle set to anything
 * else would leave it; finishing a bottle is done on its page or on the phone.
 */
const STATUSES_HERE = ["owned", "open"];
const statusSpec = (): FieldSpec => {
  const spec = bottleSpec("status");
  return spec.kind === "select" ? { ...spec, options: STATUSES_HERE.flatMap((value) => spec.options.filter((o) => o.value === value)) } : spec;
};
const labelSpec = (name: string): FieldSpec => {
  const spec = EXPRESSION_SECTIONS.flatMap((section) => section.fields).find((field) => field.name === name);
  if (!spec) throw new Error(`The label form has no field "${name}".`);
  return spec;
};
/** What a picking cell's `spec` holds: it is never shown. */
const NO_SPEC: FieldSpec = { kind: "text", name: "combo", label: "" };
const text = (value: string): Cell => (value === "" ? DASH : { text: value });
const money = (value: string, ctx: SheetContext): Cell => (value === "" ? DASH : { text: formatMoney(value, ctx.currency) });
const mL = (value: string): Cell => (value === "" ? DASH : { text: `${value} mL` });

/**
 * ABV is the same number as Proof, half of it, and is stored as proof at the same level a Proof edit would be. Like the
 * form's pair: the one that has a value drives and the other is calculated, so ABV is locked (triple-click to edit anyway)
 * while there is a proof, and typing a proof recalculates it.
 */
function abvEditor(proof: CellEditor): CellEditor {
  return {
    ...proof,
    column: "abv",
    spec: { kind: "number", name: "abv", label: "ABV %", min: 0, max: 100, step: 0.01 },
    lock: (r) => ((r.bottle?.proof ?? r.label.proof ?? "") === "" ? null : "Calculated from Proof. Triple-click to enter an ABV instead"),
    initial: (r) => proofToAbv(proof.initial(r)),
    display: (v) => text(v),
  };
}

/** The proof an ABV column's staged value stands for: edits of both columns are kept under `proof`. */
export const staged = (column: string, value: string | undefined): string | undefined => (column === "abv" && value !== undefined ? proofToAbv(value) : value);

const BY_HAND: Readonly<Record<string, CellEditor>> = {
  // The picking cells, on a new row only for now. On a saved row they come with the rules for moving a bottle and renaming a label.
  brand: { column: "brand", field: "brand", scope: "label", combo: "brand", spec: NO_SPEC, typeToReplace: true, initial: (r) => r.label.brand, display: (v) => text(v) },
  name: { column: "name", field: "label", scope: "label", combo: "label", spec: NO_SPEC, typeToReplace: true, initial: (r) => r.label.name, display: (v) => text(v) },
  // A saved label's category is kept in an edit as `id:N` and shown by name (`ctx.categories`).
  category: { column: "category", field: "categoryId", scope: "label", combo: "category", spec: NO_SPEC, typeToReplace: true, initial: (r) => r.label.category, display: (v, c) => text(v.startsWith("id:") ? (c.categories?.[Number(v.slice(3))] ?? "") : v) },
  // Where the bottle is in its life: held to the same rules as the bottle page (see `status-rules.ts`).
  status: { column: "status", field: "status", scope: "bottle", spec: statusSpec(), required: true, typeToReplace: false, initial: (r) => r.bottle?.status ?? "", display: (v) => ({ text: humanise(v) }) },
  // The bottle's own.
  pricePaid: { column: "pricePaid", field: "pricePaid", scope: "bottle", spec: bottleSpec("pricePaid"), typeToReplace: true, initial: (r) => r.bottle?.pricePaid ?? "", display: (v, c) => money(v, c) },
  dateAcquired: { column: "dateAcquired", field: "dateAcquired", scope: "bottle", spec: bottleSpec("dateAcquired"), pastOnly: true, typeToReplace: false, initial: (r) => r.bottle?.dateAcquired ?? "", display: (v) => (v === "" ? DASH : { text: formatDate(v) }) },
  releaseYear: { column: "releaseYear", field: "releaseYear", scope: "bottle", spec: bottleSpec("releaseYear"), typeToReplace: true, initial: (r) => (r.bottle?.releaseYear == null ? "" : String(r.bottle.releaseYear)), display: (v) => text(v) },
  // The form shows a pick name only for a private selection.
  pickName: { column: "pickName", field: "pickName", scope: "bottle", spec: bottleSpec("pickName"), typeToReplace: true, applies: (r) => r.bottle?.isSingleBarrelPick === true, initial: (r) => r.bottle?.pickName ?? "", display: (v) => text(v) },
  location: { column: "location", field: "location", scope: "bottle", spec: bottleSpec("location"), typeToReplace: true, initial: (r) => r.bottle?.location ?? "", display: (v) => text(v) },
  notes: { column: "notes", field: "notes", scope: "bottle", spec: bottleSpec("notes"), typeToReplace: true, initial: (r) => r.bottle?.notes ?? "", display: (v) => text(v) },
  // This bottle's own proof and size: blank falls back to the label's, shown in grey.
  ownProof: {
    column: "ownProof", field: "proof", scope: "bottle", spec: bottleSpec("proof"), typeToReplace: true,
    initial: (r) => (r.bottle?.proof == null ? "" : formatNumeric(r.bottle.proof)),
    display: (v, _c, r) => (v !== "" ? { text: v } : r.label.proof === null ? DASH : { text: formatNumeric(r.label.proof), muted: true }),
  },
  ownSize: {
    column: "ownSize", field: "sizeMl", scope: "bottle", spec: bottleSpec("sizeMl"), typeToReplace: true,
    initial: (r) => (r.bottle?.sizeMl == null ? "" : String(r.bottle.sizeMl)),
    display: (v, _c, r) => (v !== "" ? mL(v) : { text: `${r.label.sizeMl} mL`, muted: true }),
  },
  // A label's own facts.
  proof: { column: "proof", field: "proof", scope: "label", spec: labelSpec("proof"), typeToReplace: true, initial: (r) => (r.label.proof === null ? "" : formatNumeric(r.label.proof)), display: (v) => text(v) },
  sizeMl: { column: "sizeMl", field: "sizeMl", scope: "label", spec: labelSpec("sizeMl"), required: true, typeToReplace: true, initial: (r) => String(r.label.sizeMl), display: (v) => mL(v) },
  msrp: { column: "msrp", field: "msrp", scope: "label", spec: labelSpec("msrp"), typeToReplace: true, initial: (r) => r.label.msrp ?? "", display: (v, c) => money(v, c) },
};

/** Every cell that can be edited, by its column's id: the ones made by hand, the two composites, and one for each simple form field. */
export const EDITORS: Readonly<Record<string, CellEditor>> = {
  ...BY_HAND,
  abv: abvEditor(BY_HAND.proof!),
  ...Object.fromEntries([...GENERATED, ...LABEL_AGE, ...BOTTLE_AGE].map((g) => [g.column.id, g.editor])),
  designation: designationEditor(),
  store: storeEditor(),
  ...Object.fromEntries(LINK_KEYS.map((key) => [key, linkEditor(key)])),
  ...Object.fromEntries(PANEL_KEYS.map((key) => [key, panelEditor(key)])),
};

/** The cells a person has triple-clicked open, as `labelId:columnId` (or the bottle's). Unlocking is per label and per column. */
/** The cells that are a vintage's own on a row that makes one. */
const VINTAGE_COLUMNS: ReadonlySet<string> = new Set(["proof", "ageYears", "ageMonths", "ageDays", "ageStatement"]);
export type Unlocked = ReadonlySet<string>;
export const unlockKey = (labelId: number, column: string): string => `${labelId}:${column}`;
const NOTHING_UNLOCKED: Unlocked = new Set();

/** What opens a locked cell: the bottle for a bottle's own cell (its own age), otherwise the label. */
export const lockKeyOf = (editor: CellEditor, row: SheetRow, column: string): string => unlockKey(editor.scope === "bottle" ? -(row.bottle?.id ?? 0) : row.label.id, column);

/** Renaming a label, in the Labels-only view: typed text, since it is the label's own name and not a choice among others. */
const NAME_TEXT: CellEditor = { column: "name", field: "name", scope: "label", spec: labelSpec("name"), required: true, typeToReplace: true, initial: (r) => r.label.name, display: (v) => text(v) };

/**
 * Whether a cell is locked until it is triple-clicked: only one whose value is filled in from another cell (the age
 * and its statement, `lock`), where typing over it would fight the fill. A label's own facts are not locked on a bottle
 * row: they can be edited there, and the cell says how many bottles that reaches.
 */
export function isLocked(column: SheetColumn, view: SheetView, row: SheetRow, unlocked: Unlocked = NOTHING_UNLOCKED, kinds: Kinds = {}): boolean {
  const editor = EDITORS[column.id];
  if (!editor || editor.combo) return false;
  // A cell that is not used for this spirit has nothing to unlock.
  if (editor.applies?.(row, kinds) === false) return false;
  if (unlocked.has(lockKeyOf(editor, row, column.id))) return false;
  // Another cell it excludes is filled in (the age and its statement).
  return editor.lock?.(row, kinds) != null;
}

/**
 * The editor for a cell, or null when it cannot be edited here.
 *
 * - A bottle's own plain cells: on a bottle row.
 * - A label's plain facts: where the row is the label (Labels without Bottles), where a new label is being made, or on a
 *   bottle row, where they belong to every bottle on the label (the cell says how many). With Labels off they are not
 *   shown and nothing changes them.
 * - Brand and Label: on a new row, they choose or create. On a saved bottle they *move* it to another label that exists
 *   (never renaming the label); with only Labels on, Brand is a choice that may create and Label is typed, which is how a
 *   label is renamed or fixed. Category is for a new label, since an existing label has one already.
 */
export function editorFor(column: SheetColumn, view: SheetView, row: SheetRow, unlocked: Unlocked = NOTHING_UNLOCKED, kinds: Kinds = {}): CellEditor | null {
  const editor = EDITORS[column.id];
  if (!editor || editor.applies?.(row, kinds) === false) return null;
  if (editor.lock?.(row, kinds) != null && !unlocked.has(lockKeyOf(editor, row, column.id))) return null;
  const draft = row.draft;
  if (editor.combo) {
    if (!draft) {
      // A saved label's category is the label's to change, on its own row or on a bottle row (it then reaches every bottle).
      if (editor.combo === "category") return view.labels ? editor : null;
      if (row.bottle) return editor;
      return editor.combo === "label" ? NAME_TEXT : editor;
    }
    if (editor.combo === "brand") return editor;
    if (editor.combo === "label") return draft.brandChosen ? editor : null;
    return draft.labelChosen && draft.labelIsNew ? editor : null;
  }
  if (editor.scope === "bottle") return row.bottle ? editor : null;
  // A new row that names a label that exists is that label's, not a new one to fill in; except for the proof and age of a vintage the row makes.
  if (draft?.labelChosen && !draft.labelIsNew && !(draft.vintageName !== undefined && VINTAGE_COLUMNS.has(column.id))) return null;
  if (!view.bottles) return editor;
  if (draft) return draft.labelChosen ? editor : null;
  return view.labels ? editor : null;
}

export type Parsed = { ok: true; value: string } | { ok: false; message: string };
const fail = (message: string): Parsed => ({ ok: false, message });

/**
 * Checks what was typed before it is kept. The server checks again when it saves; this only stops an obvious slip
 * from sitting in a cell. A blank is kept as blank (it clears the value) unless the field is required.
 */
export function parseCell(editor: CellEditor, raw: string, today: string = new Date().toISOString().slice(0, 10), row?: SheetRow, kinds: Kinds = {}): Parsed {
  let value = raw.trim();
  if (value === "") return editor.required ? fail(editor.spec.kind === "select" ? "Choose one." : "Enter a value.") : { ok: true, value: "" };
  const { spec } = editor;
  if ((spec.kind === "select" || spec.kind === "slider") && !spec.options.some((o) => o.value === value)) return fail("Choose one of the options.");
  if (spec.kind === "checkbox" && value !== "true" && value !== "false") return fail("Choose yes or no.");
  if (spec.kind === "number") {
    // Typed freehand: ".5" means 0.5 and "5." means 5.
    value = value.replace(/^(-?)\./, (_, sign: string) => `${sign}0.`).replace(/\.$/, "");
    const n = Number(value);
    if (!Number.isFinite(n)) return fail("Enter a number.");
    if (spec.min !== undefined && n < spec.min) return fail(`At least ${spec.min}.`);
    if (spec.max !== undefined && n > spec.max) return fail(`At most ${spec.max}.`);
    if (spec.step === 1 && !Number.isInteger(n)) return fail("Use a whole number.");
    if (spec.money === true && !/^\d+(\.\d{1,2})?$/.test(value)) return fail("Use at most two decimals.");
  }
  if (spec.kind === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) return fail("Use a date.");
    if (editor.pastOnly && value > today) return fail("That date is in the future.");
  }
  const message = row ? editor.check?.(value, row, kinds) : null;
  if (message) return fail(message);
  return { ok: true, value };
}

/** Edits not yet saved, by row key then column id, holding the text the cell now has. */
export type Edits = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** Records an edit, or forgets it when the value is back to what it was. Returns the same object when nothing changes. */
export function setEdit(edits: Edits, rowKey: string, column: string, value: string, original: string): Edits {
  const row = edits[rowKey] ?? {};
  if (value === original) {
    if (!(column in row)) return edits;
    const { [column]: _gone, ...rest } = row;
    const { [rowKey]: _row, ...others } = edits;
    return Object.keys(rest).length > 0 ? { ...others, [rowKey]: rest } : others;
  }
  if (row[column] === value) return edits;
  return { ...edits, [rowKey]: { ...row, [column]: value } };
}

export const countEdits = (edits: Edits): number => Object.values(edits).reduce((n, row) => n + Object.keys(row).length, 0);
