import { describe, expect, it } from "vitest";
import { toGeoJSON, toBounds } from "../geojson";

const points = [
  { id: 1, name: "A", href: "/stores/a", lat: 38.25, lng: -85.76 },
  { id: 2, name: "B", href: "/stores/b", lat: 38.04, lng: -84.5 },
];

describe("toGeoJSON", () => {
  it("makes one point feature per place, longitude first, with what a click needs", () => {
    expect(toGeoJSON(points)).toEqual({
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: { type: "Point", coordinates: [-85.76, 38.25] }, properties: { id: 1, name: "A", href: "/stores/a" } },
        { type: "Feature", geometry: { type: "Point", coordinates: [-84.5, 38.04] }, properties: { id: 2, name: "B", href: "/stores/b" } },
      ],
    });
  });

  it("is empty for no places", () => {
    expect(toGeoJSON([])).toEqual({ type: "FeatureCollection", features: [] });
  });
});

describe("toBounds", () => {
  it("is the box around the places, south-west then north-east", () => {
    expect(toBounds(points)).toEqual([[-85.76, 38.04], [-84.5, 38.25]]);
  });

  it("is a zero-size box for one place, and null for none", () => {
    expect(toBounds([points[0]!])).toEqual([[-85.76, 38.25], [-85.76, 38.25]]);
    expect(toBounds([])).toBeNull();
  });
});
