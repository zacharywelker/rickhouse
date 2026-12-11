import { beforeEach, describe, expect, it, vi } from "vitest";
import { geocodePlace, resetGeocoderThrottle, reverseGeocodePlace } from "../../geocode";
import { readMapSettings } from "../../map/settings";

const settings = readMapSettings({ GEOCODER_URL: "https://geo.example", GEOCODER_USER_AGENT: "Test/1" });
const point = { latitude: 40.7, longitude: -73.98 };
const address = { city: "Brooklyn", state: "New York", country: "United States", country_code: "us" };
beforeEach(resetGeocoderThrottle);

describe("reverse geocoding", () => {
  it("sends only coordinates and format and reads a structured response", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ address })));
    expect(await reverseGeocodePlace(point, { fetchImpl, settings })).toEqual({ city: "Brooklyn", state: "New York", country: "USA" });
    const [input, init] = fetchImpl.mock.calls[0]!;
    const url = new URL(String(input));
    expect(url.pathname).toBe("/reverse");
    expect(Object.fromEntries(url.searchParams)).toEqual({ format: "jsonv2", lat: "40.7", lon: "-73.98" });
    expect(init?.headers).toEqual({ "User-Agent": "Test/1", Accept: "application/json" });
  });
  it("skips disabled lookups and shares spacing with forward geocoding", async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify([{ lat: "40.7", lon: "-73.98" }])))
      .mockResolvedValueOnce(new Response(JSON.stringify({ address })));
    expect(await reverseGeocodePlace(point, { fetchImpl, settings: { ...settings, geocoding: false } })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    const sleep = vi.fn(async () => {});
    const options = { settings, fetchImpl, now: () => 5000, sleep };
    await geocodePlace({ city: "Brooklyn", state: null, country: null }, options);
    await reverseGeocodePlace(point, options);
    expect(sleep).toHaveBeenCalledExactlyOnceWith(1100);
  });
});
