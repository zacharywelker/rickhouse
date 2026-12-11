import { describe, expect, it } from "vitest";
import { toGeoJSON, toBounds, toRegionGeoJSON } from "../geojson";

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

describe("region geometries", () => {
  const ring = [[-6, 55], [-6, 58], [-2, 58], [-6, 55]];
  const island = [[-8, 57], [-8, 59], [-7, 59], [-8, 57]];
  const scotland = { key: "nation:Scotland", polygons: [ring, island] };

  it("wraps each outer ring as a polygon and layers whole countries below nations and council areas", () => {
    const features = toRegionGeoJSON([
      { key: "region:GB-MRY", polygons: [ring] },
      scotland,
      { key: "country:GBR", polygons: [ring, island] },
    ]).features;

    expect(features.map(({ properties }) => properties.key)).toEqual(["country:GBR", "nation:Scotland", "region:GB-MRY"]);
    expect(features[1]?.geometry).toEqual({ type: "MultiPolygon", coordinates: [[ring], [island]] });
  });

  it("fits a region and pin across the antimeridian without zooming out to the whole world", () => {
    const fiji = {
      key: "country:FJI",
      polygons: [
        [[177, -18], [179, -17], [179, -18], [177, -18]],
        [[-179, -17], [-175, -16], [-175, -17], [-179, -17]],
      ],
    };
    const pin = { id: 3, name: "Nearby", href: "/stores/nearby", lng: -174, lat: -15 };

    expect(toBounds([pin], [fiji])).toEqual([[177, -18], [186, -15]]);
  });

  it("fits all region vertices and pins, including region-only maps", () => {
    expect(toBounds([], [scotland])).toEqual([[-8, 55], [-2, 59]]);
    expect(toBounds(points, [scotland])).toEqual([[-85.76, 38.04], [-2, 59]]);
  });
});
