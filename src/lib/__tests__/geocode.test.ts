import { beforeEach, describe, expect, it, vi } from "vitest";
import { geocodePlace, resetGeocoderThrottle } from "../geocode";
import { readMapSettings } from "../map/settings";

const settings = readMapSettings({ GEOCODER_URL: "http://geo.test", GEOCODER_USER_AGENT: "Test/1" });
const place = { city: "Louisville", state: "Kentucky", country: "USA" };

/** A fetch that answers with `body` and records what it was asked. */
function fetching(body: unknown, init: { status?: number } = {}) {
  const calls: Array<{ url: URL; headers: Record<string, string> }> = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, request?: RequestInit) => {
    calls.push({ url: new URL(String(input)), headers: (request?.headers ?? {}) as Record<string, string> });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status: init.status ?? 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const instant = { sleep: async () => {}, now: () => 1_000_000 };

beforeEach(() => resetGeocoderThrottle());

describe("geocodePlace", () => {
  it("asks the structured search for one result, with the settings' user agent", async () => {
    const { fetchImpl, calls } = fetching([{ lat: "38.2527", lon: "-85.7585" }]);
    const point = await geocodePlace(place, { fetchImpl, settings, ...instant });
    expect(point).toEqual({ lat: 38.2527, lng: -85.7585 });
    const { url, headers } = calls[0]!;
    expect(url.origin + url.pathname).toBe("http://geo.test/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({ format: "jsonv2", limit: "1", city: "Louisville", state: "Kentucky", country: "USA" });
    expect(headers["User-Agent"]).toBe("Test/1");
  });

  it("leaves out a state or country the place does not have", async () => {
    const { fetchImpl, calls } = fetching([{ lat: "1", lon: "2" }]);
    await geocodePlace({ city: "Paris", state: null, country: null }, { fetchImpl, settings, ...instant });
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({ format: "jsonv2", limit: "1", city: "Paris" });
  });

  it("returns null for no result, a bad status, bad JSON, a thrown fetch or an impossible point", async () => {
    for (const fetchImpl of [
      fetching([]).fetchImpl,
      fetching([], { status: 500 }).fetchImpl,
      fetching("not json").fetchImpl,
      (async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
      fetching([{ lat: "91", lon: "10" }]).fetchImpl,
      fetching([{ lat: "10", lon: "181" }]).fetchImpl,
      fetching([{ lat: "abc", lon: "10" }]).fetchImpl,
    ]) {
      expect(await geocodePlace(place, { fetchImpl, settings, ...instant })).toBeNull();
    }
  });

  it("gives up on a request that never answers", async () => {
    const fetchImpl = ((_: RequestInfo | URL, request?: RequestInit) =>
      new Promise((_resolve, reject) => request?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
    expect(await geocodePlace(place, { fetchImpl, settings, timeoutMs: 20, ...instant })).toBeNull();
  });

  it("sends nothing when lookups are off", async () => {
    const { fetchImpl } = fetching([{ lat: "1", lon: "2" }]);
    const off = readMapSettings({ GEOCODING: "false" });
    expect(await geocodePlace(place, { fetchImpl, settings: off, ...instant })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("waits so requests are at least 1.1 seconds apart", async () => {
    const { fetchImpl } = fetching([{ lat: "1", lon: "2" }]);
    let clock = 0;
    const slept: number[] = [];
    const options = { fetchImpl, settings, now: () => clock, sleep: async (ms: number) => { slept.push(ms); clock += ms; } };
    await geocodePlace(place, options);
    clock += 300;
    await geocodePlace(place, options);
    await geocodePlace(place, options);
    expect(slept).toEqual([800, 1100]);
  });
});
