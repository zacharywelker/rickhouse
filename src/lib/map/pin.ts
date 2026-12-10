import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { companies, cooperages, distilleries, stores } from "@/db/schema";
import { geocodePlace } from "@/lib/geocode";
import type { PinRequest } from "./place-change";
import type { PinnableResource } from "./pinnable";

const TABLES = { stores, cooperages, distilleries, companies } as const;

/**
 * Looks a row's place up and stores the point. One conditional UPDATE decides: it writes only if the row is this account's, still has
 * no pin, and still has exactly the place that was looked up, so a later edit (which clears the pin and asks for its own lookup) is
 * never overwritten by a slow earlier one. Never throws; true when a point was stored.
 */
export async function pinRow(
  resource: PinnableResource,
  id: number,
  ownerId: number,
  place: PinRequest,
  deps: { geocode?: typeof geocodePlace } = {},
): Promise<boolean> {
  try {
    const point = await (deps.geocode ?? geocodePlace)(place);
    if (!point) return false;
    const t = TABLES[resource];
    // An online store has no pin: a store switched to Online since the lookup was asked for must not get one back.
    const notOnline = resource === "stores" ? sql`AND NOT ${stores.isOnline}` : sql``;
    const rows = (await db.execute(sql`
      UPDATE ${t} SET latitude = ${point.lat}, longitude = ${point.lng}
      WHERE ${t.id} = ${id} AND ${t.ownerId} = ${ownerId} AND ${t.latitude} IS NULL ${notOnline}
        AND ${t.city} IS NOT DISTINCT FROM ${place.city}
        AND ${t.state} IS NOT DISTINCT FROM ${place.state}
        AND ${t.country} IS NOT DISTINCT FROM ${place.country}
      RETURNING ${t.id}
    `)) as unknown as unknown[];
    return rows.length > 0;
  } catch {
    return false;
  }
}
