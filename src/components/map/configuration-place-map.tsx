"use client";

import { useMemo, useState } from "react";
import type { PlacePoint } from "@/lib/map/geojson";
import type { RegionShape } from "@/lib/map/place-regions";
import type { MapBasemapSettings } from "@/lib/map/settings";
import { PlaceMapLazy } from "./place-map-lazy";

export function ConfigurationPlaceMap({ points, regions, tileUrl, attribution, styleUrls, counts }: {
  points: PlacePoint[];
  regions: RegionShape[];
  tileUrl: string;
  attribution: string;
  styleUrls?: MapBasemapSettings["styleUrls"];
  counts: { pinned: number; shaded: number; total: number };
}) {
  const [showUndisclosed, setShowUndisclosed] = useState(false);
  const filtered = useMemo(() => {
    const visible: RegionShape[] = [];
    let hidden = 0;
    for (const region of regions) {
      const records = region.records.filter((record) => !record.undisclosed);
      hidden += region.records.length - records.length;
      if (records.length === region.records.length) visible.push(region);
      else if (records.length > 0) visible.push({ ...region, count: records.length, records });
    }
    return { visible, hidden };
  }, [regions]);

  const visibleRegions = showUndisclosed ? regions : filtered.visible;
  const located = counts.pinned + counts.shaded - (showUndisclosed ? 0 : filtered.hidden);

  return (
    <>
      {filtered.hidden > 0 ? (
        <label className="flex w-fit items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={showUndisclosed} onChange={(event) => setShowUndisclosed(event.target.checked)} />
          Show undisclosed regions
        </label>
      ) : null}
      {points.length > 0 || visibleRegions.length > 0 ? (
        <PlaceMapLazy points={points} regions={visibleRegions} tileUrl={tileUrl} attribution={attribution} styleUrls={styleUrls} />
      ) : null}
      <p className="text-sm text-muted-foreground" data-testid="place-count">
        {located} of {counts.total} {filtered.hidden > 0 ? "shown on map" : "have a location"}
      </p>
    </>
  );
}
