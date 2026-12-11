import { describe, expect, it, vi } from "vitest";
import { getRegionData, matchPlace } from "../regions";

vi.mock("server-only", () => ({}));

const match = (state: string | null, country: string | null) =>
  matchPlace({ state, country }, getRegionData());

describe("matching with shipped Natural Earth data", () => {
  it.each([
    ["Kentucky", null, "region:US-KY"],
    ["Kentucky", "USA", "region:US-KY"],
    ["Ontario", null, "region:CA-ON"],
    ["Jalisco", null, "region:MX-JAL"],
    ["Jalisco", "Mexico", "region:MX-JAL"],
    ["Georgia", null, "region:US-GA"],
    [null, "Georgia", "country:GEO"],
  ])("matches state %s and country %s to %s", (state, country, key) => {
    expect(match(state, country)).toMatchObject({ ok: true, hit: { key } });
  });

  it.each(["England", "Scotland", "Wales", "Northern Ireland"])("infers the UK from %s in the state field", (nation) => {
    expect(match(nation, null)).toMatchObject({ ok: true, hit: { key: `nation:${nation}` } });
  });

  it("matches the whole United Kingdom and a council in Scotland", () => {
    expect(match(null, "United Kingdom")).toMatchObject({ ok: true, hit: { key: "country:GBR" } });
    expect(match("Moray", "Scotland")).toMatchObject({ ok: true, hit: { key: "region:GB-MRY" } });
  });

  it.each([
    ["Kentucky", "Canada"],
    ["Speyside", "Scotland"],
  ])("reports %s as unmatched in %s", (state, country) => {
    expect(match(state, country)).toMatchObject({ ok: false, reason: "unknown-state" });
  });

  it("uses all 74 outer rings across Scotland's 32 councils", () => {
    const result = match(null, "Scotland");
    expect(result).toMatchObject({ ok: true, hit: { key: "nation:Scotland", label: "Scotland" } });
    if (result.ok) expect(result.hit.polygons).toHaveLength(74);
  });

  it("reports the two countries that match QC without a country", () => {
    expect(match("QC", null)).toMatchObject({
      ok: false, reason: "ambiguous", detail: expect.stringMatching(/Canada.*Guatemala/),
    });
  });

  it("reuses the parsed data and combined polygons between calls", () => {
    expect(getRegionData()).toBe(getRegionData());
    const first = match(null, "Scotland");
    const second = match("Scotland", "United Kingdom");
    expect(second).toEqual(first);
    if (first.ok && second.ok) expect(second.hit.polygons).toBe(first.hit.polygons);
  });
});
