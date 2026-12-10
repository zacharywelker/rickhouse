import { describe, expect, it } from "vitest";
import { labelPoint } from "../label-point";

type Point = [number, number];

function isInside([x, y]: Point, ring: Point[]): boolean {
  let inside = false;
  for (let index = 1; index < ring.length; index++) {
    const [leftX, leftY] = ring[index - 1]!;
    const [rightX, rightY] = ring[index]!;
    if ((leftY > y) !== (rightY > y) && x < leftX + (rightX - leftX) * (y - leftY) / (rightY - leftY)) {
      inside = !inside;
    }
  }
  return inside;
}

describe("labelPoint", () => {
  it("finds an interior point when the centre of the bounds is outside a C-shaped region", () => {
    const ring: Point[] = [[0, 0], [6, 0], [6, 1], [1, 1], [1, 4], [6, 4], [6, 5], [0, 5], [0, 0]];
    expect(isInside([3, 2.5], ring)).toBe(false);
    const point = labelPoint([ring]);

    expect(isInside(point, ring)).toBe(true);
    expect(point).toEqual([0.5, 2.5]);
  });

  it("centres a square", () => {
    const square = [[-4, -4], [-4, 0], [0, 0], [0, -4], [-4, -4]];
    expect(labelPoint([square])).toEqual([-2, -2]);
  });

  it("uses the largest polygon by area even when another part has a larger bounding box", () => {
    const sliver = [[10, 0], [20, 10], [19.9, 10], [10, 0]];
    const square = [[-4, -4], [-4, 0], [0, 0], [0, -4], [-4, -4]];
    expect(labelPoint([sliver, square])).toEqual([-2, -2]);
  });

  it("falls back to an interior latitude when a doubled-back edge collapses the middle scanline", () => {
    const ring: Point[] = [[0, 0], [0, 2], [0, 4], [0, 2], [2, 2], [2, 0], [0, 0]];
    const point = labelPoint([ring]);
    expect(isInside(point, ring)).toBe(true);
    expect(point).toEqual([1, 1]);
  });

  it("chooses the widest interior stretch when the scanline crosses two arms", () => {
    const fork: Point[] = [[0, 0], [8, 0], [8, 6], [5, 6], [5, 1], [1, 1], [1, 6], [0, 6], [0, 0]];
    const point = labelPoint([fork]);
    expect(isInside(point, fork)).toBe(true);
    expect(point).toEqual([6.5, 3]);
  });
});
