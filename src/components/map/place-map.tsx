"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { Map as MapLibreMap, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toBounds, type PlacePoint } from "@/lib/map/geojson";
import type { MapBasemapSettings } from "@/lib/map/settings";
import type { RegionShape } from "@/lib/map/place-regions";
import { MAP_PALETTES, placeMapBaseStyle, withPlaceLayers, type MapTheme } from "./place-map-style";
import { RegionCard } from "./region-card";

declare global {
  interface Window {
    /** What the map reports about itself, for tests: canvas pins cannot be clicked by selector. */
    __placeMap?: { ready: boolean; pins: number; regions: number; failed: boolean; openRegion: (key: string) => void };
  }
}

// MapLibre does its tile and cluster work in a web worker, which Next's bundler does not find by itself ("Worker failed to load" and
// no pins). This is the setup MapLibre documents for Next with Turbopack.
setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

const NO_REGIONS: RegionShape[] = [];

type Props = {
  points: PlacePoint[];
  regions?: RegionShape[];
  /** With `{z}`, `{x}` and `{y}`. */
  tileUrl: string;
  attribution: string;
  styleUrls?: MapBasemapSettings["styleUrls"];
  /** One place on an entity page: no clustering, no clicking through. */
  single?: boolean;
  height?: number;
  reportStatus?: boolean;
  fallback?: string;
};

/**
 * A map of places with a themed basemap, clustered pins, and a count on each cluster. Loaded only in the browser. If it cannot
 * start (no WebGL, a script error) it says so in one line and nothing else on the page changes.
 */
export default function PlaceMap({
  points,
  regions = NO_REGIONS,
  tileUrl,
  attribution,
  styleUrls,
  single = false,
  height = 360,
  reportStatus = true,
  fallback = "The map couldn’t start. The table below has everything.",
}: Props) {
  const container = React.useRef<HTMLDivElement>(null);
  const router = useRouter();
  // The latest `push`, kept in a ref so the map is not rebuilt whenever the router object changes.
  const push = React.useRef(router.push);
  React.useEffect(() => {
    push.current = router.push;
  });
  const [failed, setFailed] = React.useState(false);
  const [selectedKey, setSelectedKey] = React.useState<string | null>(null);
  const regionButtons = React.useRef(new Map<string, HTMLButtonElement>());
  const selected = regions.find(({ key }) => key === selectedKey);
  const closeCard = React.useCallback(() => {
    setSelectedKey(null);
    if (selectedKey) regionButtons.current.get(selectedKey)?.focus();
  }, [selectedKey]);

  React.useEffect(() => {
    const element = container.current;
    if (!element) return;
    const buttons = regionButtons.current;
    const openRegion = (key: string) => {
      if (!single && regions.some((region) => region.key === key)) setSelectedKey(key);
    };
    const status = { ready: false, pins: points.length, regions: regions.length, failed: false, openRegion };
    if (reportStatus) window.__placeMap = status;
    const clearStatus = () => {
      if (window.__placeMap === status) delete window.__placeMap;
    };
    const markers = new Map<number, Marker>();
    const regionMarkers: Marker[] = [];
    let map: MapLibreMap | null = null;
    const fail = () => {
      status.failed = true;
      setFailed(true);
    };

    const root = document.documentElement;
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
    const currentTheme = (): MapTheme => {
      const preference = root.dataset.theme;
      return preference === "light" || preference === "dark" ? preference : systemDark.matches ? "dark" : "light";
    };
    const stampTheme = (theme: MapTheme) => {
      const palette = MAP_PALETTES[theme];
      element.dataset.mapTheme = theme;
      element.style.setProperty("--map-region", palette.region);
      element.style.setProperty("--map-contrast", palette.contrast);
    };
    const firstTheme = currentTheme();
    const raster = { url: tileUrl, attribution };
    stampTheme(firstTheme);

    try {
      const bounds = toBounds(points, regions);
      const first = points[0];
      map = new MapLibreMap({
        container: element,
        style: withPlaceLayers(placeMapBaseStyle(firstTheme, styleUrls ? undefined : raster), firstTheme, points, regions, single),
        ...(single && first ? { center: [first.lng, first.lat] as [number, number], zoom: 11 } : {}),
        ...((!single || !first) && bounds ? { bounds, fitBoundsOptions: { padding: 48, maxZoom: 12 } } : {}),
      });
    } catch {
      fail();
      return clearStatus;
    }

    const instance = map;
    let loadingBasemap = Boolean(styleUrls);
    let requestedTheme: MapTheme | undefined = styleUrls ? undefined : firstTheme;
    let styleRequest: AbortController | undefined;

    async function applyTheme() {
      const theme = currentTheme();
      if (theme === requestedTheme) return;
      requestedTheme = theme;
      status.ready = false;
      loadingBasemap = true;
      styleRequest?.abort();
      const request = new AbortController();
      styleRequest = request;
      let base = placeMapBaseStyle(theme, raster);
      if (styleUrls) {
        try {
          const response = await fetch(styleUrls[theme], {
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(6000)]),
          });
          if (response.ok) {
            const style: StyleSpecification = await response.json();
            if (style.version === 8 && style.sources && Array.isArray(style.layers)) base = style;
          }
        } catch {
          // Raster fallback keeps the map usable if the hosted style is unavailable.
        }
      }
      if (request.signal.aborted) return;
      instance.setStyle(withPlaceLayers(base, theme, points, regions, single));
      stampTheme(theme);
      loadingBasemap = false;
    }

    const syncTheme = () => { void applyTheme(); };
    const themeObserver = new MutationObserver(syncTheme);

    instance.on("load", () => {
      if (regions.length > 0) {
        const markerGroups = new Map<string, HTMLElement>();
        for (const region of regions) {
          // A country, nation, and subdivision can share the same label point.
          const anchor = region.labelPoint.join(",");
          let group = markerGroups.get(anchor);
          if (!group) {
            group = document.createElement("div");
            group.className = "pointer-events-none flex items-center gap-1";
            markerGroups.set(anchor, group);
            regionMarkers.push(new Marker({ element: group }).setLngLat(region.labelPoint).addTo(instance));
          }

          const label = single ? document.createElement("span") : document.createElement("button");
          label.textContent = String(region.count);
          label.className = "grid size-6 place-items-center rounded-full border text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2";
          label.style.cssText = "background:var(--map-region);color:var(--map-contrast);border-color:var(--map-contrast)";
          if (label instanceof HTMLButtonElement) {
            label.type = "button";
            label.setAttribute("aria-label", `${region.label}, ${region.count} ${region.count === 1 ? "record" : "records"}`);
            label.classList.add("pointer-events-auto");
            label.addEventListener("click", (event) => {
              event.stopPropagation();
              openRegion(region.key);
            });
            buttons.set(region.key, label);
          } else {
            label.setAttribute("aria-hidden", "true");
            label.style.pointerEvents = "none";
          }
          group.append(label);
        }
      }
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
        if (regions.length > 0) {
          instance.on("click", "region-fill", (event) => {
            // Pins already handle their own clicks above the region fill.
            if (instance.queryRenderedFeatures(event.point, { layers: ["clusters", "pins"] }).length > 0) return;
            const key = event.features?.[0]?.properties?.key;
            if (typeof key === "string") openRegion(key);
          });
        }
        const clickableLayers = regions.length > 0 ? ["clusters", "pins", "region-fill"] : ["clusters", "pins"];
        for (const layer of clickableLayers) {
          instance.on("mouseenter", layer, () => (instance.getCanvas().style.cursor = "pointer"));
          instance.on("mouseleave", layer, () => (instance.getCanvas().style.cursor = ""));
        }
      }

      // The count on each cluster is a small HTML marker, so the map needs no font server.
      const syncCounts = () => {
        if (!instance.getSource("places")) return;
        const seen = new Set<number>();
        for (const feature of instance.querySourceFeatures("places", { filter: ["has", "point_count"] })) {
          const id = feature.properties.cluster_id as number;
          if (seen.has(id)) continue;
          seen.add(id);
          if (markers.has(id)) continue;
          const label = document.createElement("div");
          label.textContent = String(feature.properties.point_count_abbreviated ?? feature.properties.point_count);
          label.style.cssText = "pointer-events:none;color:var(--map-contrast);font:600 12px/1 system-ui,sans-serif";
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
        status.ready = !loadingBasemap;
      });
      themeObserver.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
      systemDark.addEventListener("change", syncTheme);
      syncTheme();
    });

    return () => {
      themeObserver.disconnect();
      systemDark.removeEventListener("change", syncTheme);
      styleRequest?.abort();
      for (const marker of markers.values()) marker.remove();
      for (const marker of regionMarkers) marker.remove();
      buttons.clear();
      instance.remove();
      clearStatus();
    };
  }, [points, regions, tileUrl, attribution, styleUrls, single, reportStatus]);

  return (
    <div>
      <div
        ref={container}
        data-testid="place-map"
        data-pin-count={points.length}
        data-region-count={regions.length}
        style={{ height, display: failed ? "none" : "block" }}
        className="w-full border border-border bg-muted"
      />
      {failed ? <p className="text-sm text-muted-foreground">{fallback}</p> : null}
      {selected && !failed ? <RegionCard region={selected} onClose={closeCard} /> : null}
    </div>
  );
}
