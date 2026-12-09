import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { companies, cooperages, distilleries, stores } from "@/db/schema";
import type { PlacePoint } from "./geojson";
import type { PinnableResource } from "./pinnable";

export type { PlacePoint } from "./geojson";

const TABLES = { stores, cooperages, distilleries, companies } as const;

type PointRow = { id: number; name: string; slug: string; latitude: number; longitude: number };
const toPoint = (resource: PinnableResource, row: PointRow): PlacePoint => ({
  id: row.id,
  name: row.name,
  href: `/${resource}/${row.slug}`,
  lat: row.latitude,
  lng: row.longitude,
});

/** Every pinned row of the account, for the list page's map. */
export async function getPlacePoints(resource: PinnableResource, ownerId: number): Promise<PlacePoint[]> {
  const t = TABLES[resource];
  const rows = (await db.execute(sql`
    SELECT ${t.id} AS id, ${t.name}::text AS name, ${t.slug} AS slug, ${t.latitude} AS latitude, ${t.longitude} AS longitude
    FROM ${t} WHERE ${t.ownerId} = ${ownerId} AND ${t.latitude} IS NOT NULL ORDER BY ${t.name}, ${t.id}
  `)) as unknown as PointRow[];
  return rows.map((row) => toPoint(resource, row));
}

/** One row's point, for an entity page's map; null when it has no pin or is not this account's. */
export async function getPlacePoint(resource: PinnableResource, id: number, ownerId: number): Promise<PlacePoint | null> {
  const t = TABLES[resource];
  const rows = (await db.execute(sql`
    SELECT ${t.id} AS id, ${t.name}::text AS name, ${t.slug} AS slug, ${t.latitude} AS latitude, ${t.longitude} AS longitude
    FROM ${t} WHERE ${t.id} = ${id} AND ${t.ownerId} = ${ownerId} AND ${t.latitude} IS NOT NULL
  `)) as unknown as PointRow[];
  return rows[0] ? toPoint(resource, rows[0]) : null;
}

/**
 * What the list page says about the account's places. `total` leaves out online stores (they have no place to pin), `pinned` is rows
 * with a point, and `pinnable` is rows that have a city and no point yet, which the "Pin N places" button can fill.
 */
export async function placeCounts(resource: PinnableResource, ownerId: number): Promise<{ total: number; pinned: number; pinnable: number }> {
  const t = TABLES[resource];
  const notOnline = resource === "stores" ? sql`NOT ${stores.isOnline}` : sql`TRUE`;
  const rows = (await db.execute(sql`
    SELECT count(*) FILTER (WHERE ${notOnline})::int AS total,
           count(*) FILTER (WHERE ${t.latitude} IS NOT NULL)::int AS pinned,
           count(*) FILTER (WHERE ${t.city} IS NOT NULL AND ${t.latitude} IS NULL AND ${notOnline})::int AS pinnable
    FROM ${t} WHERE ${t.ownerId} = ${ownerId}
  `)) as unknown as Array<{ total: number; pinned: number; pinnable: number }>;
  return rows[0] ?? { total: 0, pinned: 0, pinnable: 0 };
}
