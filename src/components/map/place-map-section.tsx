import { Fragment } from "react";
import Link from "next/link";
import type { Route } from "next";
import { requireSession } from "@/lib/auth";
import { getPlacePoints, placeCounts } from "@/lib/map/points";
import type { PinnableResource } from "@/lib/map/pinnable";
import { getPlaceRegions } from "@/lib/map/place-regions";
import { getMapSettings } from "@/lib/map/settings";
import { PinMissingButton } from "./pin-missing-button";
import { PlaceMapLazy } from "./place-map-lazy";

/** The map and location summary for an account's configuration list. */
export async function PlaceMapSection({ resource }: { resource: PinnableResource }) {
  const settings = getMapSettings();
  if (settings.tileUrl === null) return null;
  const user = await requireSession();
  const places = getPlaceRegions(resource, user.id);
  const [points, counts, { regions, unmatched }] = await Promise.all([
    getPlacePoints(resource, user.id), placeCounts(resource, user.id, places), places,
  ]);
  if (counts.total === 0) return null;

  return (
    <section aria-label="Map" className="flex flex-col gap-2">
      {points.length > 0 || regions.length > 0 ? (
        <PlaceMapLazy points={points} regions={regions} tileUrl={settings.tileUrl} attribution={settings.attribution} />
      ) : null}
      <p className="text-sm text-muted-foreground" data-testid="place-count">
        {counts.pinned + counts.shaded} of {counts.total} have a location
      </p>
      {unmatched.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          Couldn&apos;t match:{" "}
          {unmatched.map(({ id, name, href, place, reason }, index) => (
            <Fragment key={id}>
              {index > 0 ? ", " : null}
              {place} (<Link href={href as Route} className="underline underline-offset-4">{name}</Link>)
              {reason.startsWith("could be ") ? ` (${reason})` : null}
            </Fragment>
          ))}
        </p>
      ) : null}
      {counts.pinnable > 0 && settings.geocoding ? <PinMissingButton resource={resource} count={counts.pinnable} /> : null}
    </section>
  );
}
