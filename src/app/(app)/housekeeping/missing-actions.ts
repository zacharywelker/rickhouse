"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import type { ActionResult } from "@/lib/admin/types";
import { FINISH_TYPES } from "@/db/schema";
import { dismiss } from "@/lib/housekeeping/dismissals";
import { missingBelongsTo, missingScope, stillLacking } from "@/lib/housekeeping/missing-queries";
import { MISSING_TABS, fieldsOf, registryKind, type MissingField, type MissingTab } from "@/lib/housekeeping/missing-rules";
import { patchBottleRow, patchLabelRow } from "@/lib/bulk-editor/rows";
import { hiddenFields } from "@/lib/expressions/rules";
import { labelAgeContext } from "@/lib/housekeeping/missing-record-queries";
import { recordChanges } from "@/lib/housekeeping/missing-record-changes";
import { patchReference, RecordBusy, withRecordLock } from "@/lib/housekeeping/patch-reference";

const tabOf = (value: unknown): MissingTab | null => (typeof value === "string" ? (MISSING_TABS.find((tab) => tab === value) ?? null) : null);
const idOf = (value: unknown): number | null => (typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null);
const BAD_REQUEST: ActionResult = { ok: false, error: "That request did not make sense. Reload the page and try again." };
const GONE: ActionResult = { ok: false, error: "That record is gone." };
const FILLED: ActionResult = { ok: false, error: "That one has been filled in since this page loaded. Reload to see it." };
const tidyName = (name: unknown) => (typeof name === "string" ? name : "").replace(/\s+/g, " ").trim().slice(0, 200) || "that record";
/** The trimmed text, "" when nothing was sent, or null when it is longer than allowed. */
const text = (value: unknown, max: number): string | null => {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length <= max ? trimmed : null;
};

/** The form fields each pill edits, so an error about any other field can say it is not fixable here. */
const OWN_FIELDS: Record<string, readonly string[]> = {
  "distilleries:location": ["city", "state", "country"],
  "stores:location": ["city", "state", "country", "isOnline"],
  "distilleries:registry": ["dspNumber", "nomNumber"],
  "finishes:type": ["finishType"],
};

/** The form fields a fix writes, from what the row sent; or the reason it cannot. Only the pill's own fields get through. */
function changesFor(tab: MissingTab, field: MissingField, values: Record<string, unknown>, country: string | null): { changes: Record<string, string | boolean> } | { error: string } {
  switch (`${tab}:${field}`) {
    case "distilleries:location":
    case "stores:location": {
      if (tab === "stores" && values.isOnline === true) return { changes: { isOnline: true } };
      const city = text(values.city, 80);
      const state = text(values.state, 40);
      if (city === null || state === null) return { error: "That is too long." };
      if (!city && !state) return { error: tab === "stores" ? "Enter a city or a state, or say it is online." : "Enter a city or a state." };
      return { changes: { city, state } };
    }
    case "distilleries:registry": {
      const kind = registryKind(country);
      const number = text(values.number, 40);
      if (!kind) return { error: "That country has no DSP or NOM number to enter." };
      if (number === null) return { error: "That is too long." };
      if (!number) return { error: `Enter the ${kind} number.` };
      return { changes: { [kind === "DSP" ? "dspNumber" : "nomNumber"]: number } };
    }
    case "finishes:type": {
      const type = typeof values.finishType === "string" ? values.finishType : "";
      if (type === "other") return { error: "Choose a type, or use Leave as Other." };
      if (!(FINISH_TYPES as readonly string[]).includes(type)) return { error: "Choose a type." };
      return { changes: { finishType: type } };
    }
    default:
      return { error: "That request did not make sense. Reload the page and try again." };
  }
}

/**
 * A label or bottle: the same checks (still lacking, only the pill's own fields), then the bulk editor's partial save, which
 * writes only the fields sent and validates them with the forms' own rules. A partial save has no whole row to put back, so it
 * needs no record lock.
 */
async function fixRecord(ownerId: number, tab: "labels" | "bottles", field: MissingField, id: number, name: unknown, values: Record<string, unknown>): Promise<ActionResult> {
  if (!(await stillLacking(ownerId, tab, field, id))) return FILLED;
  let hidden = new Set<string>();
  if (tab === "labels" && field === "age") {
    const context = await labelAgeContext(ownerId, id);
    if (!context) return GONE;
    hidden = hiddenFields({ ...context, ginAged: context.isAgedGin });
  }
  const planned = recordChanges(tab, field, values, hidden);
  if ("error" in planned) return { ok: false, error: planned.error };
  const saved = tab === "labels" ? await patchLabelRow(ownerId, id, planned.raw) : await patchBottleRow(ownerId, id, planned.raw);
  if (!saved.ok) return { ok: false, error: saved.error };
  revalidatePath("/housekeeping");
  return { ok: true, message: `Saved “${tidyName(name)}”.` };
}

/**
 * Fills in one thing a record is missing. The account is the signed-in one, never anything in the request; the tab, pill,
 * id and values are checked here, the record must still lack the field, and the save goes through the admin form's own
 * save with every other field carried over (`patchReference`).
 */
export async function fixMissingAction(input: { tab: string; field: string; id: number; name?: string; values: Record<string, unknown> }): Promise<ActionResult> {
  const user = await requireSession();
  const tab = tabOf(input?.tab);
  const id = idOf(input?.id);
  const field = tab ? (fieldsOf(tab).find((option) => option === input.field) ?? null) : null;
  const values = input?.values && typeof input.values === "object" && !Array.isArray(input.values) ? input.values : null;
  if (!tab || !field || !id || !values) return BAD_REQUEST;

  try {
    if (!(await missingBelongsTo(user.id, tab, id))) return GONE;
    // One fix at a time per record, so two tabs cannot both pass the "still lacking" check and then both save.
    if (tab === "labels" || tab === "bottles") return await withRecordLock(tab, id, () => fixRecord(user.id, tab, field, id, input.name, values));
    // The check, the load and the save happen one fix at a time for this record, so a second tab sees the first's result.
    return await withRecordLock(tab, id, async (): Promise<ActionResult> => {
      const lacking = await stillLacking(user.id, tab, field, id);
      if (!lacking) return FILLED;
      const planned = changesFor(tab, field, values, lacking.country);
      if ("error" in planned) return { ok: false, error: planned.error };
      const saved = await patchReference(user.id, tab, id, planned.changes);
      if (!saved.ok) {
        // The save validates the whole record. A problem in a field this page does not edit cannot be fixed from here.
        const outside = Object.keys(saved.fieldErrors ?? {}).filter((name) => !OWN_FIELDS[`${tab}:${field}`]?.includes(name));
        return { ok: false, error: outside.length > 0 ? `${saved.error} (That is in the ${outside.join(", ")} field, which this page does not edit: correct it in Admin first.)` : saved.error };
      }
      revalidatePath("/housekeeping");
      return { ok: true, message: `Saved “${tidyName(input.name)}”.` };
    });
  } catch (error) {
    if (error instanceof RecordBusy) return { ok: false, error: "That record is being changed right now. Try again in a moment." };
    console.error("[housekeeping] filling in a missing detail failed", error);
    return { ok: false, error: "That did not save. Try again." };
  }
}

/** Remembers that a record is meant to lack this field ("Leave blank", "Not known", "Leave as Other"), so it is not listed again. */
export async function leaveBlankAction(input: { tab: string; field: string; id: number; name?: string }): Promise<ActionResult> {
  const user = await requireSession();
  const tab = tabOf(input?.tab);
  const id = idOf(input?.id);
  const field = tab ? (fieldsOf(tab).find((option) => option === input.field) ?? null) : null;
  if (!tab || !field || !id) return BAD_REQUEST;
  try {
    if (!(await missingBelongsTo(user.id, tab, id))) return GONE;
    await dismiss(user.id, missingScope(tab, field), String(id));
    revalidatePath("/housekeeping");
    return { ok: true, message: `Left “${tidyName(input.name)}” as it is. It won’t be listed again.` };
  } catch (error) {
    console.error("[housekeeping] leaving a missing detail blank failed", error);
    return { ok: false, error: "That did not save. Try again." };
  }
}
