import type { StyleSpecification } from "maplibre-gl";
import { toGeoJSON, toRegionGeoJSON, type PlacePoint } from "@/lib/map/geojson";
import type { RegionShape } from "@/lib/map/place-regions";

export const MAP_PALETTES = {
  light: { background: "#f4eedc", pin: "#14213d", contrast: "#fff8e7", region: "#a44219", fillOpacity: 0.3 },
  dark: { background: "#142033", pin: "#f4bd84", contrast: "#14213d", region: "#e6925b", fillOpacity: 0.26 },
};

export type MapTheme = keyof typeof MAP_PALETTES;

export function placeMapBaseStyle(
  theme: MapTheme,
  tiles?: { url: string; attribution: string },
): StyleSpecification {
  return {
    version: 8,
    sources: tiles ? {
      tiles: { type: "raster", tiles: [tiles.url], tileSize: 256, maxzoom: 19, attribution: tiles.attribution },
    } : {},
    layers: [
      { id: "map-background", type: "background", paint: { "background-color": MAP_PALETTES[theme].background } },
      ...(tiles ? [{
        id: "tiles",
        type: "raster" as const,
        source: "tiles",
        paint: theme === "dark"
          ? { "raster-saturation": -0.62, "raster-contrast": 0.08, "raster-brightness-max": 0.56 }
          : { "raster-saturation": -0.16, "raster-contrast": -0.04 },
      }] : []),
    ],
  };
}

export function withPlaceLayers(
  base: StyleSpecification,
  theme: MapTheme,
  points: PlacePoint[],
  regions: RegionShape[],
  single: boolean,
): StyleSpecification {
  const { pin, contrast, region, fillOpacity } = MAP_PALETTES[theme];
  const layers: StyleSpecification["layers"] = [...base.layers];
  if (regions.length) {
    layers.push({
      id: "region-fill", type: "fill", source: "regions",
      layout: { "fill-sort-key": ["get", "order"] },
      paint: { "fill-color": region, "fill-opacity": fillOpacity },
    }, {
      id: "region-outline", type: "line", source: "regions",
      layout: { "line-sort-key": ["get", "order"] },
      paint: { "line-color": region, "line-width": 1 },
    });
  }
  layers.push({
    id: "clusters", type: "circle", source: "places", filter: ["has", "point_count"],
    paint: {
      "circle-color": pin,
      "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26],
      "circle-stroke-width": 2,
      "circle-stroke-color": contrast,
    },
  }, {
    id: "pins", type: "circle", source: "places", filter: ["!", ["has", "point_count"]],
    paint: { "circle-color": pin, "circle-radius": 7, "circle-stroke-width": 2, "circle-stroke-color": contrast },
  });

  return {
    ...base,
    sources: {
      ...base.sources,
      ...(regions.length ? { regions: { type: "geojson", data: toRegionGeoJSON(regions) } } : {}),
      places: { type: "geojson", data: toGeoJSON(points), cluster: !single, clusterRadius: 50, clusterMaxZoom: 14 },
    },
    layers,
  };
}
