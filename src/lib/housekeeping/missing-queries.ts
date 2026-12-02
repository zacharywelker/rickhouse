import "server-only";
import { and, asc, count, eq, inArray, notInArray, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { bottles, distilleries, expressionDistilleries, expressionFinishes, finishes, stores } from "@/db/schema";
import { HOME_COUNTRY } from "@/lib/places";
import { listDismissed } from "./dismissals";
import { bottleGapIds, bottleRows, labelGapIds, labelRows, recordBelongsTo, type BottleField, type LabelField } from "./missing-record-queries";
import { MISSING_FIELDS, MISSING_TABS, missingKey, missingScope, type MissingField, type MissingTab } from "./missing-rules";

export { missingKey, missingScope };

/**
 * Records that lack something fillable on the Missing details section, per tab and pill (spec 2026-11-17, "Missing
 * details"). Everything is owner-scoped and excludes what the owner marked "Leave blank" / "Not known". A record that
 * lacks two things is counted under both pills.
 */

export type MissingRow = {
  id: number;
  name: string;
  /** One short line under the name: where it is used. */
  meta: string;
  /** Distilleries only: the country, which decides whether DSP or NOM is asked for. */
  country: string | null;
  /** Bottles only: how it was acquired, which decides whether "It was a gift" is offered. */
  acquisition?: string | null;
  /** Labels, age pill: which age boxes the label has. */
  age?: { years: boolean; months: boolean; nas: boolean };
  /** Labels, mashbill and distillery pills: what the brand's other labels say, and whether there is something to accept. */
  suggestion?: { evidence: string; accept: boolean };
};

/** The tabs read from their own tables by a SQL predicate; labels and bottles have id queues of their own (missing-record-queries). */
type RefTab = "distilleries" | "finishes" | "stores";
const isRecordTab = (tab: MissingTab): tab is "labels" | "bottles" => tab === "labels" || tab === "bottles";
const gapIds = (ownerId: number, tab: "labels" | "bottles", field: MissingField, onlyId?: number): Promise<number[]> =>
  tab === "labels" ? labelGapIds(ownerId, field as LabelField, onlyId) : bottleGapIds(ownerId, field as BottleField, onlyId);

/** No text at all: null, empty or spaces. */
const blank = (column: AnyColumn): SQL => sql`coalesce(btrim(${column}), '') = ''`;

/**
 * Which rows lack the field. Distilleries: a placeholder ("Undisclosed (Kentucky)") is left out of both pills; a place
 * is a city, a state or a region (country alone is required and defaults to the USA, so it says nothing); a DSP number
 * is only asked of a living US distillery and a NOM number only of a living Mexican one (no other country has one).
 * Finishes: the type column is required and defaults to "other", so "missing" means "other". Stores: a store that is
 * online has no place to give.
 */
function lacking(ownerId: number, tab: RefTab, field: MissingField): SQL | undefined {
  switch (`${tab}:${field}`) {
    case "distilleries:location":
      return and(
        eq(distilleries.ownerId, ownerId),
        eq(distilleries.disclosure, "named"),
        blank(distilleries.city),
        blank(distilleries.state),
        blank(distilleries.region),
      );
    case "distilleries:registry":
      return and(
        eq(distilleries.ownerId, ownerId),
        eq(distilleries.disclosure, "named"),
        eq(distilleries.isDefunct, false),
        sql`((${distilleries.country} = ${HOME_COUNTRY} and ${blank(distilleries.dspNumber)}) or (${distilleries.country} = 'Mexico' and ${blank(distilleries.nomNumber)}))`,
      );
    case "finishes:type":
      return and(eq(finishes.ownerId, ownerId), eq(finishes.finishType, "other"));
    case "stores:location":
      return and(eq(stores.ownerId, ownerId), eq(stores.isOnline, false), blank(stores.city), blank(stores.state));
    default:
      return undefined;
  }
}

const idsOf = (rows: Array<{ id: number }>) => rows.map((row) => row.id);

/** The ids the owner marked "Leave blank" for this pill. */
async function skipped(ownerId: number, tab: RefTab, field: MissingField): Promise<number[]> {
  return [...(await listDismissed(ownerId, missingScope(tab, field)))].map(Number).filter((id) => Number.isSafeInteger(id));
}

/** How the rows of a tab are read: the table, its id and name columns. */
const SOURCE = {
  distilleries: { table: distilleries, id: distilleries.id, name: distilleries.name },
  finishes: { table: finishes, id: finishes.id, name: finishes.name },
  stores: { table: stores, id: stores.id, name: stores.name },
} as const;

async function whereOf(ownerId: number, tab: RefTab, field: MissingField): Promise<SQL | undefined> {
  const rule = lacking(ownerId, tab, field);
  const skip = await skipped(ownerId, tab, field);
  return skip.length > 0 ? and(rule, notInArray(SOURCE[tab].id, skip)) : rule;
}

/**
 * A count for every pill, keyed `tab:field`, and for every tab, keyed by the tab: the number of records that lack anything
 * under it, so a distillery missing a place and a number counts once on its tab and once under each pill.
 */
export async function countMissing(ownerId: number): Promise<Record<string, number>> {
  // Labels and bottles: each pill is an id queue, so a pill's count is its length and a tab's is the size of the union.
  const records = await Promise.all(
    MISSING_TABS.filter(isRecordTab).map(async (tab) => {
      const queues = await Promise.all((MISSING_FIELDS[tab] as readonly MissingField[]).map(async (field) => [field, await gapIds(ownerId, tab, field)] as const));
      return [
        [tab, new Set(queues.flatMap(([, ids]) => ids)).size] as const,
        ...queues.map(([field, ids]) => [missingKey(tab, field), ids.length] as const),
      ];
    }),
  );
  const tabs = await Promise.all(
    MISSING_TABS.filter((tab): tab is RefTab => !isRecordTab(tab)).map(async (tab) => {
      const wheres = await Promise.all((MISSING_FIELDS[tab] as readonly MissingField[]).map((field) => whereOf(ownerId, tab, field)));
      const [row] = await db.select({ n: count() }).from(SOURCE[tab].table).where(wheres.length === 1 ? wheres[0] : or(...wheres));
      return [tab, row?.n ?? 0] as const;
    }),
  );
  const entries = await Promise.all(
    MISSING_TABS.filter((tab): tab is RefTab => !isRecordTab(tab)).flatMap((tab) =>
      (MISSING_FIELDS[tab] as readonly MissingField[]).map(async (field) => {
        const [row] = await db
          .select({ n: count() })
          .from(SOURCE[tab].table)
          .where(await whereOf(ownerId, tab, field));
        return [missingKey(tab, field), row?.n ?? 0] as const;
      }),
    ),
  );
  return { ...Object.fromEntries(entries), ...Object.fromEntries(tabs), ...Object.fromEntries(records.flat()) };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One window of a pill's rows, by name, with how much each is used (grouped queries for just this page). */
export async function listMissing(ownerId: number, tab: MissingTab, field: MissingField, offset: number, limit: number): Promise<MissingRow[]> {
  if (isRecordTab(tab)) {
    const page = (await gapIds(ownerId, tab, field)).slice(offset, offset + limit);
    const rows = tab === "labels" ? await labelRows(ownerId, page, field as LabelField) : await bottleRows(ownerId, page);
    return rows.map((row) => ({ ...row, country: null }));
  }
  const where = await whereOf(ownerId, tab, field);
  switch (tab) {
    case "distilleries": {
      const rows = await db
        .select({ id: distilleries.id, name: distilleries.name, country: distilleries.country })
        .from(distilleries)
        .where(where)
        .orderBy(asc(distilleries.name), asc(distilleries.id))
        .offset(offset)
        .limit(limit);
      const uses = await usesOf(
        idsOf(rows),
        (ids) => db.select({ id: expressionDistilleries.distilleryId, n: count() }).from(expressionDistilleries).where(inArray(expressionDistilleries.distilleryId, ids)).groupBy(expressionDistilleries.distilleryId),
      );
      return rows.map((row) => ({ id: row.id, name: row.name, country: row.country, meta: `${row.country} · ${plural(uses.get(row.id) ?? 0, "label", "labels")}` }));
    }
    case "finishes": {
      const rows = await db.select({ id: finishes.id, name: finishes.name }).from(finishes).where(where).orderBy(asc(finishes.name), asc(finishes.id)).offset(offset).limit(limit);
      const uses = await usesOf(
        idsOf(rows),
        (ids) => db.select({ id: expressionFinishes.finishId, n: count() }).from(expressionFinishes).where(inArray(expressionFinishes.finishId, ids)).groupBy(expressionFinishes.finishId),
      );
      return rows.map((row) => ({ id: row.id, name: row.name, country: null, meta: plural(uses.get(row.id) ?? 0, "label", "labels") }));
    }
    case "stores": {
      const rows = await db.select({ id: stores.id, name: stores.name }).from(stores).where(where).orderBy(asc(stores.name), asc(stores.id)).offset(offset).limit(limit);
      const uses = await usesOf(
        idsOf(rows),
        (ids) => db.select({ id: bottles.storeId, n: count() }).from(bottles).where(and(eq(bottles.ownerId, ownerId), inArray(bottles.storeId, ids))).groupBy(bottles.storeId),
      );
      return rows.map((row) => ({ id: row.id, name: row.name, country: null, meta: plural(uses.get(row.id) ?? 0, "bottle", "bottles") }));
    }
  }
}

async function usesOf(ids: number[], load: (ids: number[]) => Promise<Array<{ id: number | null; n: number }>>): Promise<Map<number, number>> {
  if (ids.length === 0) return new Map();
  return new Map((await load(ids)).flatMap((row) => (row.id === null ? [] : [[row.id, row.n] as const])));
}

/** Whether the record belongs to the owner and is in the tab's table (an action checks this before it saves anything). */
export async function missingBelongsTo(ownerId: number, tab: MissingTab, id: number): Promise<boolean> {
  if (isRecordTab(tab)) return recordBelongsTo(ownerId, tab, id);
  const source = SOURCE[tab];
  const owner = tab === "distilleries" ? distilleries.ownerId : tab === "finishes" ? finishes.ownerId : stores.ownerId;
  const [row] = await db.select({ id: source.id }).from(source.table).where(and(eq(source.id, id), eq(owner, ownerId))).limit(1);
  return row !== undefined;
}

/**
 * The owner's record if it still lacks this field (and was not left blank), with its country for a distillery; null when it
 * is gone, someone else's, or already filled in. A fix checks this first, so a stale page cannot write over a value that was
 * entered since.
 */
export async function stillLacking(ownerId: number, tab: MissingTab, field: MissingField, id: number): Promise<{ country: string | null } | null> {
  // One record, not the whole queue: the same rule, asked of this id alone.
  if (isRecordTab(tab)) return (await gapIds(ownerId, tab, field, id)).length > 0 ? { country: null } : null;
  const where = and(await whereOf(ownerId, tab, field), eq(SOURCE[tab].id, id));
  if (tab === "distilleries") {
    const [row] = await db.select({ country: distilleries.country }).from(distilleries).where(where).limit(1);
    return row ? { country: row.country } : null;
  }
  const [row] = await db.select({ id: SOURCE[tab].id }).from(SOURCE[tab].table).where(where).limit(1);
  return row ? { country: null } : null;
}
