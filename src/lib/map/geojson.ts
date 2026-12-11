import type { RegionShape } from "./place-regions";

/** One place on a map. `href` is the page a click on it opens. */
export type PlacePoint = { id: number; name: string; href: string; lat: number; lng: number };

export type Bounds = [[number, number], [number, number]];

/** The places as GeoJSON points (longitude first), the one source the map's clusters and pins are drawn from. */
export function toGeoJSON(points: readonly PlacePoint[]) {
  return {
    type: "FeatureCollection" as const,
    features: points.map((point) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [point.lng, point.lat] as [number, number] },
      properties: { id: point.id, name: point.name, href: point.href },
    })),
  };
}

type RegionGeometry = Pick<RegionShape, "key" | "polygons">;

// A country's fill sits under its nations, and nations sit under their subdivisions.
function regionOrder(key: string): number {
  if (key.startsWith("country:")) return 0;
  if (key.startsWith("nation:")) return 1;
  return 2;
}

export function toRegionGeoJSON(regions: readonly RegionGeometry[]) {
  return {
    type: "FeatureCollection" as const,
    features: regions.map(({ key, polygons }) => ({
      type: "Feature" as const,
      geometry: { type: "MultiPolygon" as const, coordinates: polygons.map((ring) => [ring]) },
      properties: { key, order: regionOrder(key) },
    })).sort((a, b) => a.properties.order - b.properties.order),
  };
}

/** The box around every pin and outer ring, south-west then north-east. */
export function toBounds(points: readonly PlacePoint[], regions: readonly RegionGeometry[] = []): Bounds | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  function extend(lng: number, lat: number) {
    west = Math.min(west, lng);
    south = Math.min(south, lat);
    east = Math.max(east, lng);
    north = Math.max(north, lat);
  }
  for (const { lng, lat } of points) extend(lng, lat);
  for (const { polygons } of regions) {
    for (const ring of polygons) {
      for (const vertex of ring) extend(vertex[0]!, vertex[1]!);
    }
  }
  return west === Infinity ? null : [[west, south], [east, north]];
}
