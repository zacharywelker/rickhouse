import { requireSession } from "@/lib/auth";
import { getPlacePoint } from "@/lib/map/points";
import type { PinnableResource } from "@/lib/map/pinnable";
import { getMapSettings } from "@/lib/map/settings";
import { PlaceMapLazy } from "./place-map-lazy";

/** A small map of one place on its entity page; nothing when maps are off or the row has no pin. */
export async function EntityPlaceMap({ resource, id }: { resource: PinnableResource; id: number }) {
  const settings = getMapSettings();
  if (settings.tileUrl === null) return null;
  const user = await requireSession();
  const point = await getPlacePoint(resource, id, user.id);
  if (!point) return null;
  return <PlaceMapLazy points={[point]} tileUrl={settings.tileUrl} attribution={settings.attribution} single height={220} />;
}
