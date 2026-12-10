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

/** The box around the places, south-west then north-east; null for none. */
export function toBounds(points: readonly PlacePoint[]): Bounds | null {
  if (points.length === 0) return null;
  const lngs = points.map((point) => point.lng);
  const lats = points.map((point) => point.lat);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}
