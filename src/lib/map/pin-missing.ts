import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { stores } from "@/db/schema";
import type { geocodePlace } from "@/lib/geocode";
import { formatPlace } from "@/lib/places";
import type { PinMiss } from "./pin-run";
import { pinRow } from "./pin";
import type { PinnableResource } from "./pinnable";
import { hasPlaceCity, PINNABLE_TABLES } from "./place-regions";

/** Rows looked up per call. Each lookup waits its turn (about 1.1 s), so a call stays well inside a request's time. */
const PIN_BATCH = 10;

type PlaceRow = { id: number; name: string; city: string; state: string | null; country: string | null };

/**
 * One batch of "Pin N places": the next few of the account's rows that have a city and no pin (never an online store, never one in
 * `skipIds`, which are the ones an earlier batch could not find), looked up one at a time through the geocoder's spacing. Returns how
 * many got a pin, which records did not, and how many are still waiting (not counting the skipped and the missed).
 */
export async function pinMissingBatch(
  resource: PinnableResource,
  ownerId: number,
  skipIds: readonly number[],
  deps: { geocode?: typeof geocodePlace } = {},
): Promise<{ pinned: number; missed: PinMiss[]; remaining: number }> {
  const t = PINNABLE_TABLES[resource];
  const notOnline = resource === "stores" ? sql`NOT ${stores.isOnline}` : sql`TRUE`;
  const without = (ids: readonly number[]) =>
    ids.length > 0 ? sql`AND ${t.id} NOT IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})` : sql``;
  const waiting = (ids: readonly number[]) => sql`
    FROM ${t} WHERE ${t.ownerId} = ${ownerId} AND ${hasPlaceCity(t.city)} AND ${t.latitude} IS NULL AND ${notOnline} ${without(ids)}`;

  const rows = (await db.execute(
    sql`SELECT ${t.id} AS id, ${t.name} AS name, ${t.city} AS city, ${t.state} AS state, ${t.country} AS country ${waiting(skipIds)} ORDER BY ${t.id} LIMIT ${PIN_BATCH}`,
  )) as unknown as PlaceRow[];

  let pinned = 0;
  const missed: PinMiss[] = [];
  for (const row of rows) {
    const stored = await pinRow(resource, row.id, ownerId, { city: row.city, state: row.state, country: row.country }, deps);
    if (stored) pinned += 1;
    else missed.push({ id: row.id, name: row.name, place: formatPlace(row) ?? row.city });
  }

  const [left] = (await db.execute(sql`SELECT count(*)::int AS n ${waiting([...skipIds, ...missed.map(({ id }) => id)])}`)) as unknown as Array<{ n: number }>;
  return { pinned, missed, remaining: left?.n ?? 0 };
}
