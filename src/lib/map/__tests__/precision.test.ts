import { describe, expect, it } from "vitest";
import { placePrecision } from "../precision";

describe("place precision", () => {
  it.each([
    [{ city: "Louisville", state: "Kentucky", country: "USA" }, "city"],
    [{ city: null, state: "Ontario", country: null }, "state"],
    [{ city: null, state: "Ontario", country: "Canada" }, "state"],
    [{ city: null, state: null, country: "Canada" }, "country"],
    [{ city: null, state: null, country: null }, "none"],
    [{ city: "  ", state: "\t", country: " \n" }, "none"],
    [{ city: "  ", state: "\t", country: " Canada " }, "country"],
  ] as const)("classifies %j as %s", (place, expected) => {
    expect(placePrecision(place, { resource: "stores" })).toBe(expected);
  });

  it.each(["USA", "usa", "U.S.", "United States"])("ignores the old distillery default %s when it stands alone", (country) => {
    const place = { city: null, state: null, country };
    expect(placePrecision(place, { resource: "distilleries" })).toBe("none");
    expect(placePrecision(place, { resource: "stores" })).toBe("country");
  });

  it("keeps a real distillery country or state", () => {
    expect(placePrecision({ city: null, state: null, country: "Scotland" }, { resource: "distilleries" })).toBe("country");
    expect(placePrecision({ city: null, state: "Kentucky", country: "USA" }, { resource: "distilleries" })).toBe("state");
  });

  it("puts an online store in No place even when it has a city", () => {
    const place = { city: "Louisville", state: "Kentucky", country: "USA" };
    expect(placePrecision(place, { resource: "stores", online: true })).toBe("none");
  });
});
