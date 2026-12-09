import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { companies, cooperages, distilleries, stores } from "@/db/schema";
import type { Location } from "@/lib/places";
import type { PinnableResource } from "./pinnable";

/** The place a row has now (what a save compares the new place against), or null if there is no such row for this account. */
export async function currentLocation(resource: PinnableResource, id: number, ownerId: number): Promise<Location | null> {
  const columns = (t: typeof stores | typeof cooperages | typeof distilleries | typeof companies) => ({ city: t.city, state: t.state, country: t.country });
  switch (resource) {
    case "stores": {
      const [row] = await db.select(columns(stores)).from(stores).where(and(eq(stores.id, id), eq(stores.ownerId, ownerId))).limit(1);
      return row ?? null;
    }
    case "cooperages": {
      const [row] = await db.select(columns(cooperages)).from(cooperages).where(and(eq(cooperages.id, id), eq(cooperages.ownerId, ownerId))).limit(1);
      return row ?? null;
    }
    case "distilleries": {
      const [row] = await db.select(columns(distilleries)).from(distilleries).where(and(eq(distilleries.id, id), eq(distilleries.ownerId, ownerId))).limit(1);
      return row ?? null;
    }
    case "companies": {
      const [row] = await db.select(columns(companies)).from(companies).where(and(eq(companies.id, id), eq(companies.ownerId, ownerId))).limit(1);
      return row ?? null;
    }
  }
}
