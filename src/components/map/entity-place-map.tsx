import { requireSession } from "@/lib/auth";
import { getPlacePoint } from "@/lib/map/points";
import { getPlaceRegion } from "@/lib/map/place-regions";
import type { PinnableResource } from "@/lib/map/pinnable";
import { getMapSettings } from "@/lib/map/settings";
import { PlaceMapLazy } from "./place-map-lazy";

/** A small map of an entity’s pin or matched region. */
export async function EntityPlaceMap({ resource, id }: { resource: PinnableResource; id: number }) {
  const settings = getMapSettings();
  if (settings.tileUrl === null) return null;
  const user = await requireSession();
  const point = await getPlacePoint(resource, id, user.id);
  const region = point ? null : await getPlaceRegion(resource, id, user.id);
  if (!point && !region) return null;
  return (
    <PlaceMapLazy
      points={point ? [point] : []}
      regions={region ? [region] : undefined}
      tileUrl={settings.tileUrl}
      attribution={settings.attribution}
      styleUrls={settings.styleUrls}
      single
      height={220}
    />
  );
}
