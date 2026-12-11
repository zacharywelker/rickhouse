"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { Map as MapLibreMap, Marker, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toBounds, toGeoJSON, type PlacePoint } from "@/lib/map/geojson";

declare global {
  interface Window {
    /** What the map reports about itself, for tests: canvas pins cannot be clicked by selector. */
    __placeMap?: { ready: boolean; pins: number; failed: boolean };
  }
}

// MapLibre does its tile and cluster work in a web worker, which Next's bundler does not find by itself ("Worker failed to load" and
// no pins). This is the setup MapLibre documents for Next with Turbopack.
setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

// MapLibre paints with literal colours (it cannot read CSS variables): these are today's ink and ivory.
const INK = "#14213D";
const IVORY = "#FFF8E7";

type Props = {
  points: PlacePoint[];
  /** With `{z}`, `{x}` and `{y}`. */
  tileUrl: string;
  attribution: string;
  /** One place on an entity page: no clustering, no clicking through. */
  single?: boolean;
  height?: number;
  reportStatus?: boolean;
  fallback?: string;
};

/**
 * A map of places: raster tiles from the tile host, clustered pins, a count on each cluster. Loaded only in the browser. If it cannot
 * start (no WebGL, a script error) it says so in one line and nothing else on the page changes.
 */
export default function PlaceMap({ points, tileUrl, attribution, single = false, height = 360, reportStatus = true, fallback = "The map couldn’t start. The table below has everything." }: Props) {
  const container = React.useRef<HTMLDivElement>(null);
  const router = useRouter();
  // The latest `push`, kept in a ref so the map is not rebuilt whenever the router object changes.
  const push = React.useRef(router.push);
  React.useEffect(() => {
    push.current = router.push;
  });
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    const element = container.current;
    if (!element) return;
    const status = { ready: false, pins: points.length, failed: false };
    if (reportStatus) window.__placeMap = status;
    const clearStatus = () => {
      if (window.__placeMap === status) delete window.__placeMap;
    };
    const markers = new Map<number, Marker>();
    let map: MapLibreMap | null = null;
    const fail = () => {
      status.failed = true;
      setFailed(true);
    };

    try {
      const bounds = toBounds(points);
      const first = points[0];
      map = new MapLibreMap({
        container: element,
        style: {
          version: 8,
          sources: { tiles: { type: "raster", tiles: [tileUrl], tileSize: 256, maxzoom: 19, attribution } },
          layers: [{ id: "tiles", type: "raster", source: "tiles" }],
        },
        ...(single && first ? { center: [first.lng, first.lat] as [number, number], zoom: 11 } : {}),
        ...(!single && bounds ? { bounds, fitBoundsOptions: { padding: 48, maxZoom: 12 } } : {}),
      });
    } catch {
      fail();
      return clearStatus;
    }

    const instance = map;
    instance.on("load", () => {
      instance.addSource("places", { type: "geojson", data: toGeoJSON(points), cluster: !single, clusterRadius: 50, clusterMaxZoom: 14 });
      instance.addLayer({
        id: "clusters",
        type: "circle",
        source: "places",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": INK,
          "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26],
          "circle-stroke-width": 2,
          "circle-stroke-color": IVORY,
        },
      });
      instance.addLayer({
        id: "pins",
        type: "circle",
        source: "places",
        filter: ["!", ["has", "point_count"]],
        paint: { "circle-color": INK, "circle-radius": 7, "circle-stroke-width": 2, "circle-stroke-color": IVORY },
      });

      if (!single) {
        instance.on("click", "clusters", async (event) => {
          const feature = instance.queryRenderedFeatures(event.point, { layers: ["clusters"] })[0];
          if (!feature) return;
          const zoom = await (instance.getSource("places") as GeoJSONSource).getClusterExpansionZoom(feature.properties.cluster_id as number);
          instance.easeTo({ center: (feature.geometry as unknown as { coordinates: [number, number] }).coordinates, zoom });
        });
        instance.on("click", "pins", (event) => {
          const href = event.features?.[0]?.properties?.href;
          if (typeof href === "string") push.current(href as Route);
        });
        for (const layer of ["clusters", "pins"]) {
          instance.on("mouseenter", layer, () => (instance.getCanvas().style.cursor = "pointer"));
          instance.on("mouseleave", layer, () => (instance.getCanvas().style.cursor = ""));
        }
      }

      // The count on each cluster is a small HTML marker, so the map needs no font server.
      const syncCounts = () => {
        const seen = new Set<number>();
        for (const feature of instance.querySourceFeatures("places", { filter: ["has", "point_count"] })) {
          const id = feature.properties.cluster_id as number;
          if (seen.has(id)) continue;
          seen.add(id);
          if (markers.has(id)) continue;
          const label = document.createElement("div");
          label.textContent = String(feature.properties.point_count_abbreviated ?? feature.properties.point_count);
          label.style.cssText = `pointer-events:none;color:${IVORY};font:600 12px/1 system-ui,sans-serif`;
          markers.set(id, new Marker({ element: label }).setLngLat((feature.geometry as unknown as { coordinates: [number, number] }).coordinates).addTo(instance));
        }
        for (const [id, marker] of markers) {
          if (seen.has(id)) continue;
          marker.remove();
          markers.delete(id);
        }
      };
      instance.on("idle", () => {
        syncCounts();
        status.ready = true;
      });
    });

    return () => {
      for (const marker of markers.values()) marker.remove();
      instance.remove();
      clearStatus();
    };
  }, [points, tileUrl, attribution, single, reportStatus]);

  return (
    <div>
      <div
        ref={container}
        data-testid="place-map"
        data-pin-count={points.length}
        style={{ height, display: failed ? "none" : "block" }}
        className="w-full border border-border bg-muted"
      />
      {failed ? <p className="text-sm text-muted-foreground">{fallback}</p> : null}
    </div>
  );
}
