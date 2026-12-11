import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { stores } from "@/db/schema";
import type { PlacePoint } from "./geojson";
import type { PinnableResource } from "./pinnable";
import { getPlaceRegions, hasPlaceCity, PINNABLE_TABLES } from "./place-regions";

export type { PlacePoint } from "./geojson";

function notOnline(resource: PinnableResource) {
  return resource === "stores" ? sql`NOT ${stores.isOnline}` : sql`TRUE`;
}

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
  const t = PINNABLE_TABLES[resource];
  const rows = (await db.execute(sql`
    SELECT ${t.id} AS id, ${t.name}::text AS name, ${t.slug} AS slug, ${t.latitude} AS latitude, ${t.longitude} AS longitude
    FROM ${t} WHERE ${t.ownerId} = ${ownerId} AND ${t.latitude} IS NOT NULL AND ${notOnline(resource)}
    ORDER BY ${t.name}, ${t.id}
  `)) as unknown as PointRow[];
  return rows.map((row) => toPoint(resource, row));
}

/** One row's point, for an entity page's map; null when it has no pin or is not this account's. */
export async function getPlacePoint(resource: PinnableResource, id: number, ownerId: number): Promise<PlacePoint | null> {
  const t = PINNABLE_TABLES[resource];
  const rows = (await db.execute(sql`
    SELECT ${t.id} AS id, ${t.name}::text AS name, ${t.slug} AS slug, ${t.latitude} AS latitude, ${t.longitude} AS longitude
    FROM ${t} WHERE ${t.id} = ${id} AND ${t.ownerId} = ${ownerId} AND ${t.latitude} IS NOT NULL AND ${notOnline(resource)}
  `)) as unknown as PointRow[];
  return rows[0] ? toPoint(resource, rows[0]) : null;
}

/**
 * Counts for the map section. Online stores are excluded, and the shaded count comes from matched
 * unpinned rows. Reuse the region query when the page already needs the shapes and unmatched rows.
 */
export async function placeCounts(
  resource: PinnableResource,
  ownerId: number,
  places: Promise<{ shadedRows: number }> = getPlaceRegions(resource, ownerId),
): Promise<{ total: number; pinned: number; pinnable: number; shaded: number }> {
  const t = PINNABLE_TABLES[resource];
  const visible = notOnline(resource);
  const [result, { shadedRows }] = await Promise.all([db.execute(sql`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE ${t.latitude} IS NOT NULL)::int AS pinned,
           count(*) FILTER (WHERE ${hasPlaceCity(t.city)} AND ${t.latitude} IS NULL)::int AS pinnable
    FROM ${t} WHERE ${t.ownerId} = ${ownerId} AND ${visible}
  `), places]);

  const rows = result as unknown as Array<{ total: number; pinned: number; pinnable: number }>;
  return { ...(rows[0] ?? { total: 0, pinned: 0, pinnable: 0 }), shaded: shadedRows };
}
