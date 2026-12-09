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

/**
 * Where a city is, from Nominatim's structured search; null for anything else. Never throws, never sends a request when lookups are
 * off, identifies itself only with the generic user agent from the settings, and waits its turn so requests are spaced.
 */
export function geocodePlace(place: PinRequest, options: GeocodeOptions = {}): Promise<{ lat: number; lng: number } | null> {
  const settings = options.settings ?? getMapSettings();
  if (!settings.geocoding) return Promise.resolve(null);
  const run = chain.then(() => lookUp(place, settings, options));
  chain = run.catch(() => undefined);
  return run.catch(() => null);
}

async function lookUp(place: PinRequest, settings: MapSettings, options: GeocodeOptions): Promise<{ lat: number; lng: number } | null> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const wait = lastRequestAt === null ? 0 : Math.max(0, MIN_GAP_MS - (now() - lastRequestAt));
  if (wait > 0) await sleep(wait);
  lastRequestAt = now();

  try {
    const url = new URL("/search", settings.geocoderUrl);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("city", place.city);
    if (place.state) url.searchParams.set("state", place.state);
    if (place.country) url.searchParams.set("country", place.country);
    const response = await (options.fetchImpl ?? fetch)(url, {
      headers: { "User-Agent": settings.userAgent, Accept: "application/json" },
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const results: unknown = await response.json();
    const first = Array.isArray(results) ? (results[0] as { lat?: unknown; lon?: unknown } | undefined) : undefined;
    const lat = Number(first?.lat);
    const lng = Number(first?.lon);
    const valid = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    return valid ? { lat, lng } : null;
  } catch {
    return null;
  }
}
