import { describe, expect, it } from "vitest";
import { adoptionMovesPlace, placeChange } from "../place-change";

const louisville = { city: "Louisville", state: "Kentucky", country: "USA" };

describe("placeChange", () => {
  it("leaves an unchanged place alone", () => {
    expect(placeChange(louisville, { ...louisville })).toEqual({ clear: false, lookup: false });
  });

  it("looks up a new row that has a city", () => {
    expect(placeChange(null, louisville)).toEqual({ clear: false, lookup: true });
  });

  it("does nothing for a new row with no city", () => {
    expect(placeChange(null, { city: null, state: "Kentucky", country: "USA" })).toEqual({ clear: false, lookup: false });
  });

  it("clears and looks up again when the city changes", () => {
    expect(placeChange(louisville, { ...louisville, city: "Lexington" })).toEqual({ clear: true, lookup: true });
  });

  it("clears and looks up again when only the state or the country changes, with a city present", () => {
    expect(placeChange(louisville, { ...louisville, state: "Indiana" })).toEqual({ clear: true, lookup: true });
    expect(placeChange(louisville, { ...louisville, country: "Canada" })).toEqual({ clear: true, lookup: true });
  });

  it("clears and does not look up when the city is removed", () => {
    expect(placeChange(louisville, { ...louisville, city: null })).toEqual({ clear: true, lookup: false });
  });

  it("treats a missing part on both sides as equal", () => {
    const stateOnly = { city: null, state: "Kentucky", country: null };
    expect(placeChange(stateOnly, { ...stateOnly })).toEqual({ clear: false, lookup: false });
  });

  it("looks the place up again when a store that was online becomes a physical store, though its text is unchanged", () => {
    expect(placeChange({ ...louisville, isOnline: true }, { ...louisville })).toEqual({ clear: false, lookup: true });
  });

  it("asks for nothing when a store that was online becomes physical with no city", () => {
    expect(placeChange({ city: null, state: "Kentucky", country: "USA", isOnline: true }, { city: null, state: "Kentucky", country: "USA" })).toEqual({
      clear: false,
      lookup: false,
    });
  });

  it("clears and never looks up an online store, even with a stored place", () => {
    expect(placeChange(louisville, { ...louisville }, { online: true })).toEqual({ clear: true, lookup: false });
    expect(placeChange(null, louisville, { online: true })).toEqual({ clear: false, lookup: false });
  });
});

describe("adoptionMovesPlace", () => {
  it("is true when a housekeeping merge copies a city, state or country onto a row that can have a pin", () => {
    expect(adoptionMovesPlace("stores", ["state"])).toBe(true);
    expect(adoptionMovesPlace("companies", ["notes", "city"])).toBe(true);
    expect(adoptionMovesPlace("distilleries", ["country"])).toBe(true);
  });

  it("is false for other fields, and for rows that never have a pin", () => {
    expect(adoptionMovesPlace("stores", ["notes", "url"])).toBe(false);
    expect(adoptionMovesPlace("stores", [])).toBe(false);
    expect(adoptionMovesPlace("brands", ["city"])).toBe(false);
  });
});
