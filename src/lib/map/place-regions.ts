import "server-only";

import { sql, type SQLWrapper } from "drizzle-orm";
import { db } from "@/db";
import { companies, cooperages, distilleries, stores } from "@/db/schema";
import { labelPoint } from "./label-point";
import type { PinnableResource } from "./pinnable";
import { placePrecision } from "./precision";
import { getRegionData, matchPlace, type RegionData, type RegionHit } from "./regions";

export const PINNABLE_TABLES = { stores, cooperages, distilleries, companies } as const;

export function hasPlaceCity(city: SQLWrapper) {
  return sql`coalesce(${city}, '') ~ '[^[:space:]]'`;
}

type PlaceRow = {
  id: number;
  name: string;
  slug: string;
  city: string | null;
  state: string | null;
  country: string | null;
  isOnline?: boolean;
  disclosure?: typeof distilleries.$inferSelect.disclosure;
};

type RecordLink = { id: number; name: string; href: string; undisclosed?: true };
export type RegionShape = RegionHit & { count: number; labelPoint: [number, number]; records: RecordLink[] };
export type Unmatched = RecordLink & { place: string; reason: string };

type PlaceRegions = { regions: RegionShape[]; unmatched: Unmatched[]; shadedRows: number };

export function groupRegions(rows: PlaceRow[], resource: PinnableResource, data: RegionData): PlaceRegions {
  const regions = new Map<string, RegionShape>();
  const unmatched: Unmatched[] = [];
  let shadedRows = 0;

  for (const row of rows) {
    const precision = placePrecision(row, { resource, online: row.isOnline });
    if (precision !== "state" && precision !== "country") continue;

    const record = { id: row.id, name: row.name, href: `/${resource}/${row.slug}` };
    const match = matchPlace(row, data);
    if (!match.ok) {
      const ambiguous = match.reason === "ambiguous";
      unmatched.push({
        ...record,
        place: ambiguous ? row.state?.trim() ?? "" : match.detail,
        reason: ambiguous ? match.detail : `Couldn't match "${match.detail}"`,
      });
      continue;
    }

    const { hit } = match;
    const regionRecord: RecordLink = row.disclosure === "undisclosed" ? { ...record, undisclosed: true } : record;
    const existing = regions.get(hit.key);
    if (existing) {
      existing.records.push(regionRecord);
      existing.count++;
    } else {
      regions.set(hit.key, { ...hit, count: 1, labelPoint: labelPoint(hit.polygons), records: [regionRecord] });
    }
    shadedRows++;
  }

  return { regions: [...regions.values()], unmatched, shadedRows };
}

/** Only unpinned rows without a city can contribute a shaded region or an unmatched place. */
async function queryRegionRows(resource: PinnableResource, ownerId: number, id?: number): Promise<PlaceRow[]> {
  const table = PINNABLE_TABLES[resource];
  const resourceFields = resource === "stores" ? sql`, ${stores.isOnline} AS "isOnline"`
    : resource === "distilleries" ? sql`, ${distilleries.disclosure} AS disclosure` : sql.empty();
  const oneRow = id === undefined ? sql.empty() : sql`AND ${table.id} = ${id}`;
  return (await db.execute(sql`
    SELECT ${table.id} AS id, ${table.name}::text AS name, ${table.slug} AS slug,
           ${table.city} AS city, ${table.state} AS state, ${table.country} AS country${resourceFields}
    FROM ${table}
    WHERE ${table.ownerId} = ${ownerId} AND ${table.latitude} IS NULL AND NOT (${hasPlaceCity(table.city)}) ${oneRow}
    ORDER BY ${table.name}, ${table.id}
  `)) as unknown as PlaceRow[];
}

export async function getPlaceRegions(resource: PinnableResource, ownerId: number): Promise<PlaceRegions> {
  const rows = await queryRegionRows(resource, ownerId);
  return rows.length ? groupRegions(rows, resource, getRegionData()) : { regions: [], unmatched: [], shadedRows: 0 };
}


export async function getPlaceRegion(resource: PinnableResource, id: number, ownerId: number): Promise<RegionShape | null> {
  const rows = await queryRegionRows(resource, ownerId, id);
  return rows.length ? groupRegions(rows, resource, getRegionData()).regions[0] ?? null : null;
}
