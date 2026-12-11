import { normalizeLocation, type Location } from "@/lib/places";
import { getMapSettings, type MapSettings } from "@/lib/map/settings";
import type { PinRequest } from "@/lib/map/place-change";

/** Nominatim's usage policy: at most one request a second; a little more for safety. */
const MIN_GAP_MS = 1100;
const DEFAULT_TIMEOUT_MS = 5000;

export type GeocodeOptions = {
  fetchImpl?: typeof fetch;
  settings?: MapSettings;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
};

// One request at a time, spaced apart, for this process (the app is one process; see the design's note on scaling out).
let chain: Promise<unknown> = Promise.resolve();
let lastRequestAt: number | null = null;

/** For tests: forget the last request so the next one is not delayed. */
export function resetGeocoderThrottle(): void {
  chain = Promise.resolve();
  lastRequestAt = null;
}

type Point = { latitude: number; longitude: number };

export function geocodePlace(place: PinRequest, options: GeocodeOptions = {}): Promise<{ lat: number; lng: number } | null> {
  const params = new URLSearchParams({ format: "jsonv2", limit: "1", city: place.city });
  if (place.state) params.set("state", place.state);
  if (place.country) params.set("country", place.country);
  return queueLookup("/search", params, options, (results) => {
    const first = Array.isArray(results) ? (results[0] as { lat?: unknown; lon?: unknown } | undefined) : undefined;
    const lat = Number(first?.lat);
    const lng = Number(first?.lon);
    return validPoint(lat, lng) ? { lat, lng } : null;
  });
}

export function reverseGeocodePlace(point: Point, options: GeocodeOptions = {}): Promise<Location | null> {
  if (!validPoint(point.latitude, point.longitude)) return Promise.resolve(null);
  const params = new URLSearchParams({ format: "jsonv2", lat: String(point.latitude), lon: String(point.longitude) });
  return queueLookup("/reverse", params, options, (result) => {
    if (!result || typeof result !== "object" || !("address" in result) ||
      !result.address || typeof result.address !== "object") return null;
    const address = result.address as Record<string, unknown>;
    const text = (key: string) => typeof address[key] === "string" ? address[key] : null;
    const place = normalizeLocation({
      city: text("city") ?? text("town") ?? text("village") ?? text("municipality"),
      state: text("state"),
      country: text("country_code")?.toLowerCase() === "us" ? "USA" : text("country"),
    });
    return place.city || place.state || place.country ? place : null;
  });
}

function validPoint(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** Forward and reverse use the same queue, timeout, and privacy settings. */
function queueLookup<T>(
  path: "/search" | "/reverse",
  params: URLSearchParams,
  options: GeocodeOptions,
  read: (value: unknown) => T | null,
): Promise<T | null> {
  const settings = options.settings ?? getMapSettings();
  if (!settings.geocoding) return Promise.resolve(null);
  const run = chain.then(async () => {
    const now = options.now ?? Date.now;
    const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const wait = lastRequestAt === null ? 0 : Math.max(0, MIN_GAP_MS - (now() - lastRequestAt));
    if (wait > 0) await sleep(wait);
    lastRequestAt = now();

    const url = new URL(path, settings.geocoderUrl);
    url.search = params.toString();
    const response = await (options.fetchImpl ?? fetch)(url, {
      headers: { "User-Agent": settings.userAgent, Accept: "application/json" },
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    return response.ok ? read(await response.json()) : null;
  }).catch(() => null);
  chain = run;
  return run;
}
