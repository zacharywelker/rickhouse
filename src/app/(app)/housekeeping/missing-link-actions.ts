"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { categories, distilleries, expressions, mashbills } from "@/db/schema";
import { REFERENCE_OPTION_LOADERS } from "@/lib/admin/registry";
import type { ActionResult, Option } from "@/lib/admin/types";
import { requireSession } from "@/lib/auth";
import { patchLabelRow } from "@/lib/bulk-editor/rows";
import type { LinkedRow } from "@/components/expressions/ordered-picker";
import { loadLinks } from "@/lib/expressions/form-data";
import { linksPayload } from "@/lib/expressions/links";
import { categoryFieldGroups, categoryKindsById } from "@/lib/expressions/queries";
import { isSingleMaltCategory, type CategoryKind } from "@/lib/expressions/rules";
import { missingBelongsTo, stillLacking } from "@/lib/housekeeping/missing-queries";
import { suggestionToAccept } from "@/lib/housekeeping/missing-record-queries";
import { RecordBusy, withRecordLock } from "@/lib/housekeeping/patch-reference";

/**
 * The Mashbill and Distillery pills of Missing details: Accept a suggestion drawn from the brand's other labels, or choose with
 * the label form's own picker. Both save through the bulk editor's partial label save, which takes a label's three ordered
 * lists together; the list not being changed is read here, fresh, never from the page.
 */

type Field = "mashbill" | "distillery";
const fieldOf = (value: unknown): Field | null => (value === "mashbill" || value === "distillery" ? value : null);
const idOf = (value: unknown): number | null => (typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null);
const BAD_REQUEST: ActionResult = { ok: false, error: "That request did not make sense. Reload the page and try again." };
const GONE: ActionResult = { ok: false, error: "That label is gone." };
const FILLED: ActionResult = { ok: false, error: "That one has been filled in since this page loaded. Reload to see it." };
const BUSY: ActionResult = { ok: false, error: "That label is being changed right now. Try again in a moment." };
const tidyName = (name: unknown) => (typeof name === "string" ? name : "").replace(/\s+/g, " ").trim().slice(0, 200) || "that label";

type Lists = { distilleries: LinkedRow[]; mashbills: LinkedRow[]; finishes: LinkedRow[] };

/** The save's body: the three lists, as `linksPayload` writes them. */
const bodyOf = (lists: Lists) => ({
  distilleries: JSON.parse(linksPayload(lists.distilleries)),
  mashbills: JSON.parse(linksPayload(lists.mashbills)),
  finishes: JSON.parse(linksPayload(lists.finishes)),
});

async function save(ownerId: number, labelId: number, lists: Lists, name: unknown): Promise<ActionResult> {
  const saved = await patchLabelRow(ownerId, labelId, bodyOf(lists));
  if (!saved.ok) return { ok: false, error: saved.error };
  revalidatePath("/housekeeping");
  return { ok: true, message: `Saved “${tidyName(name)}”.` };
}

/** Links the suggested distillery or mashbill, worked out again here from the brand's other labels, as an inferred link. */
export async function acceptSuggestionAction(input: { field: string; id: number; name?: string }): Promise<ActionResult> {
  const user = await requireSession();
  const field = fieldOf(input?.field);
  const id = idOf(input?.id);
  if (!field || !id) return BAD_REQUEST;
  try {
    if (!(await missingBelongsTo(user.id, "labels", id))) return GONE;
    return await withRecordLock("labels", id, async (): Promise<ActionResult> => {
      if (!(await stillLacking(user.id, "labels", field, id))) return FILLED;
      const chosen = await suggestionToAccept(user.id, field, id);
      if (!chosen) return { ok: false, error: "There is nothing to accept for that label now. Reload to see why." };
      const loaded = await loadLinks(id);
      const lists: Lists = { distilleries: loaded.distilleries, mashbills: loaded.mashbills, finishes: loaded.finishes };
      if (field === "distillery") {
        lists.distilleries = (chosen.distilleryIds ?? []).map((distilleryId): LinkedRow => ({ id: distilleryId, label: "", amount: "", inferred: true }));
      } else {
        lists.mashbills = (chosen.mashbillIds ?? []).map((mashbillId): LinkedRow => ({ id: mashbillId, label: "", amount: "", distilleryId: null }));
      }
      return save(user.id, id, lists, input.name);
    });
  } catch (error) {
    if (error instanceof RecordBusy) return BUSY;
    console.error("[housekeeping] accepting a suggestion failed", error);
    return { ok: false, error: "That did not save. Try again." };
  }
}

export type PickerData = {
  links: { distilleries: LinkedRow[]; mashbills: LinkedRow[]; finishes: LinkedRow[] };
  options: Option[];
  fieldGroup: string;
  kind: CategoryKind | null;
  singleMalt: boolean;
  categoryName: string;
  /** "bourbon" or "rye" when the label is one, for the picker's recipe warning. */
  mashbillCategory: string | null;
};

/** What the label form's picker needs for this label: its current lists, the owner's options, and its category. Null when it is not the owner's. */
export async function labelPickerAction(input: { field: string; id: number }): Promise<PickerData | null> {
  const user = await requireSession();
  const field = fieldOf(input?.field);
  const id = idOf(input?.id);
  if (!field || !id) return null;
  const [label] = await db
    .select({ categoryId: expressions.categoryId, categoryName: categories.name, slug: categories.slug })
    .from(expressions)
    .innerJoin(categories, eq(expressions.categoryId, categories.id))
    .where(and(eq(expressions.id, id), eq(expressions.ownerId, user.id)))
    .limit(1);
  if (!label) return null;
  const [loaded, options, groups, kinds] = await Promise.all([
    loadLinks(id),
    field === "distillery" ? REFERENCE_OPTION_LOADERS.distilleries(user.id) : REFERENCE_OPTION_LOADERS.mashbills(user.id),
    categoryFieldGroups(),
    categoryKindsById(),
  ]);
  return {
    links: { distilleries: loaded.distilleries, mashbills: loaded.mashbills, finishes: loaded.finishes },
    options,
    fieldGroup: groups[label.categoryId] ?? "other",
    kind: kinds[label.categoryId] ?? null,
    singleMalt: isSingleMaltCategory(label.slug),
    categoryName: label.categoryName,
    mashbillCategory: label.slug === "bourbon" || label.slug === "rye" ? label.slug : null,
  };
}

const shareOf = (value: unknown): string => (typeof value === "string" && /^\d{1,3}(\.\d{1,2})?$/.test(value.trim()) ? value.trim() : "");
/** A place field the picker may leave empty (its tick makes the city optional, clears it for several states, and defaults the country): trimmed, "" when empty, null when it is not text or too long. */
const placeField = (value: unknown): string | null => (typeof value === "string" && value.trim().length <= 80 ? value.trim() : null);

/**
 * The rows to save, rebuilt from checked values only: never the client's objects. A row is its id (the account's own), its share, and
 * for a distillery whether it was inferred, or an undisclosed place typed into the picker (a negative id; the save makes the account's
 * placeholder for it). A mashbill's `distilleryId` (which of the label's distilleries made it) is kept only when it is one of the
 * label's own distilleries, so a row cannot point at another account's. Anything else a row carries is dropped. Null: a row that
 * is not one of these.
 */
function cleanRows(field: Field, rows: unknown[], owned: ReadonlySet<number>, labelDistilleries: ReadonlySet<number>): LinkedRow[] | null {
  const seen = new Set<number>();
  const out: LinkedRow[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") return null;
    const row = raw as Record<string, unknown>;
    const id = row.id;
    if (typeof id !== "number" || !Number.isSafeInteger(id)) return null;
    if (id < 0) {
      if (field !== "distillery") return null;
      const place = row.place as Record<string, unknown> | undefined;
      const city = placeField(place?.city);
      const state = placeField(place?.state);
      const country = placeField(place?.country);
      if (city === null || state === null || country === null || (!city && !state && !country)) return null;
      out.push({ id, label: "", amount: "", place: { city, state, country } });
      continue;
    }
    if (id === 0 || !owned.has(id)) return null;
    if (seen.has(id)) continue;
    seen.add(id);
    const distilleryId = typeof row.distilleryId === "number" && labelDistilleries.has(row.distilleryId) ? row.distilleryId : null;
    out.push(field === "distillery" ? { id, label: "", amount: shareOf(row.amount), inferred: row.inferred === true } : { id, label: "", amount: shareOf(row.amount), distilleryId });
  }
  return out.length > 0 ? out : null;
}

/**
 * Saves what the picker holds for the pill's own list. The ids are checked to be the signed-in account's (the save links
 * what it is given), the other two lists are read fresh, and an empty choice is refused (it would not fill the pill).
 */
export async function saveLinkChoiceAction(input: { field: string; id: number; name?: string; rows: LinkedRow[] }): Promise<ActionResult> {
  const user = await requireSession();
  const field = fieldOf(input?.field);
  const id = idOf(input?.id);
  const rows = Array.isArray(input?.rows) ? input.rows.slice(0, 50) : null;
  if (!field || !id || !rows) return BAD_REQUEST;
  const wanted = [...new Set(rows.map((row) => row?.id).filter((value): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0))];
  // An undisclosed place typed into the picker is a choice too (a negative id with its place); the save makes the placeholder.
  const placed = field === "distillery" && rows.some((row) => typeof row?.id === "number" && row.id < 0 && typeof row.place === "object" && row.place !== null);
  if (wanted.length === 0 && !placed) return { ok: false, error: field === "distillery" ? "Choose a distillery." : "Choose a mashbill." };
  try {
    if (!(await missingBelongsTo(user.id, "labels", id))) return GONE;
    // A distillery or mashbill the picker made on the spot is the account's already; anything else must be.
    const owned = field === "distillery"
      ? await db.select({ id: distilleries.id }).from(distilleries).where(and(eq(distilleries.ownerId, user.id), inArray(distilleries.id, wanted)))
      : await db.select({ id: mashbills.id }).from(mashbills).where(and(eq(mashbills.ownerId, user.id), inArray(mashbills.id, wanted)));
    if (owned.length !== wanted.length) return BAD_REQUEST;
    const ownedIds = new Set(owned.map((row) => row.id));
    return await withRecordLock("labels", id, async (): Promise<ActionResult> => {
      if (!(await stillLacking(user.id, "labels", field, id))) return FILLED;
      const loaded = await loadLinks(id);
      const lists: Lists = { distilleries: loaded.distilleries, mashbills: loaded.mashbills, finishes: loaded.finishes };
      const clean = cleanRows(field, rows, ownedIds, new Set(loaded.distilleries.map((row) => row.id)));
      if (!clean) return BAD_REQUEST;
      if (field === "distillery") lists.distilleries = clean;
      else lists.mashbills = clean;
      return save(user.id, id, lists, input.name);
    });
  } catch (error) {
    if (error instanceof RecordBusy) return BUSY;
    console.error("[housekeeping] saving a picked link failed", error);
    return { ok: false, error: "That did not save. Try again." };
  }
}
