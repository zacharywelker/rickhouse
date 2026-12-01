import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { RESOURCES, type SaveOutcome } from "@/lib/admin/registry";
import { mapDbError, pgCode } from "@/lib/db-errors";
import type { MissingTab } from "./missing-rules";

/**
 * Changes some fields of a distillery, finish or store and leaves the rest as they were, through the admin form's own
 * save (so validation, normalisation, slugs and other names stay in one place).
 *
 * The admin save writes the whole row from a full form, and an absent field becomes null, so a partial payload would
 * blank everything it left out. This loads the row the way the edit form does (`list` gives each row's `values`, keyed
 * by form field), turns them back into what a form posts, overlays the changes, and saves that.
 *
 * The admin save is the form's, so it applies the form's own rules to the whole row, not only to the fixed field: a
 * Scotch region is cleared on a US distillery, a DSP number on a Mexican one, and a place is re-spelled the way the form
 * spells it. A fix therefore never leaves a row in a state the admin form would not have saved.
 *
 * One `list` per save: an owner's distilleries, finishes or stores are hundreds, not millions. ponytail: a per-row
 * loader if a very large account makes a run of fixes slow.
 */

/**
 * One fix at a time per record. A fix checks the record still lacks the field, loads the whole row and saves it back, so
 * two fixes of the same record (two tabs, or two pills) running together would each save the row as it was when they
 * loaded it, and the second would put back what the first just filled in. An advisory lock held for the whole fix makes
 * the second wait and then load the first's result. It does not stop an admin form edit landing in between, which is a
 * much smaller window. ponytail: a row-level lock inside one transaction if that ever matters.
 */
export async function withRecordLock<T>(tab: MissingTab, id: number, run: () => Promise<T>, waitFor = "5s"): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      // The lock holds a pooled connection while the fix uses others, so a waiter gives up after a few seconds rather than
      // sitting on a connection (many waiters on one record could otherwise use the pool up).
      await tx.execute(sql`select set_config('lock_timeout', ${waitFor}, true)`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`missing:${tab}:${id}`}, 0))`);
      return await run();
    });
  } catch (error: unknown) {
    if (pgCode(error) === "55P03") throw new RecordBusy();
    throw error;
  }
}

/** Another fix of the same record is still running. */
export class RecordBusy extends Error {
  constructor() {
    super("busy");
  }
}

type Posted = Record<string, string>;

/** What a form posts for a loaded value: blank for none, "on" for a ticked box, nothing for an unticked one. */
function posted(values: Record<string, string | number | boolean | null | undefined>): Posted {
  const out: Posted = {};
  for (const [name, value] of Object.entries(values)) {
    if (value === true) out[name] = "on";
    else if (value === false) continue;
    else out[name] = value === null || value === undefined ? "" : String(value);
  }
  return out;
}

export type ReferenceOutcome = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function patchReference(ownerId: number, tab: MissingTab, id: number, changes: Record<string, string | boolean>): Promise<ReferenceOutcome> {
  const config = RESOURCES[tab];
  const row = (await config.list(ownerId)).find((item) => item.id === id);
  if (!row) return { ok: false, error: "That no longer exists." };
  if (row.locked) return { ok: false, error: row.locked.reason };
  const raw: Posted = posted(row.values as Parameters<typeof posted>[0]);
  for (const [name, value] of Object.entries(changes)) {
    if (value === true) raw[name] = "on";
    else if (value === false) delete raw[name];
    else raw[name] = value;
  }
  let outcome: SaveOutcome;
  try {
    outcome = await config.save(raw, id, ownerId);
  } catch (error: unknown) {
    // A store is unique by name and place: this place is another store's, so these two are the same store.
    if (tab === "stores" && pgCode(error) === "23505") {
      return { ok: false, error: "You already have a store with that name in that place. They look like the same store: merge them under Duplicates › Stores." };
    }
    const mapped = mapDbError(error, { singular: config.singular });
    return mapped.ok ? { ok: false, error: "That did not save. Try again." } : { ok: false, error: mapped.error };
  }
  return outcome.ok ? { ok: true } : { ok: false, error: outcome.error, ...(outcome.fieldErrors ? { fieldErrors: outcome.fieldErrors } : {}) };
}
