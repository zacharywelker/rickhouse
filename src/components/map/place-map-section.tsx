import { requireSession } from "@/lib/auth";
import { getPlacePoints, placeCounts } from "@/lib/map/points";
import type { PinnableResource } from "@/lib/map/pinnable";
import { getMapSettings } from "@/lib/map/settings";
import { PinMissingButton } from "./pin-missing-button";
import { PlaceMapLazy } from "./place-map-lazy";

/**
 * The map and its one line above an admin list: where the account's rows are, and how many have a location. Nothing at all when maps
 * are switched off (an empty MAP_TILE_URL), so no tile host is ever asked. The map itself waits until a row has a pin.
 */
export async function PlaceMapSection({ resource }: { resource: PinnableResource }) {
  const settings = getMapSettings();
  if (settings.tileUrl === null) return null;
  const user = await requireSession();
  const [points, counts] = await Promise.all([getPlacePoints(resource, user.id), placeCounts(resource, user.id)]);
  return (
    <section aria-label="Map" className="flex flex-col gap-2">
      {points.length > 0 ? <PlaceMapLazy points={points} tileUrl={settings.tileUrl} attribution={settings.attribution} /> : null}
      <p className="text-sm text-muted-foreground" data-testid="place-count">
        {counts.pinned} of {counts.total} have a location
      </p>
      {counts.pinnable > 0 && settings.geocoding ? <PinMissingButton resource={resource} count={counts.pinnable} /> : null}
    </section>
  );
}
