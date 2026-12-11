type Point = [number, number];

function area(ring: number[][]): number {
  let twiceArea = 0;
  for (let index = 1; index < ring.length; index++) {
    const previous = ring[index - 1]!;
    const current = ring[index]!;
    twiceArea += previous[0]! * current[1]! - current[0]! * previous[1]!;
  }
  return Math.abs(twiceArea) / 2;
}

function widestInteriorLongitude(ring: number[][], lat: number): number | undefined {
  const crossings: number[] = [];
  for (let index = 1; index < ring.length; index++) {
    const a = ring[index - 1]!;
    const b = ring[index]!;
    const ay = a[1]!;
    const by = b[1]!;
    if ((ay > lat) !== (by > lat)) {
      crossings.push(a[0]! + (lat - ay) * (b[0]! - a[0]!) / (by - ay));
    }
  }
  crossings.sort((a, b) => a - b);

  let widest = 0;
  let lng: number | undefined;
  for (let index = 1; index < crossings.length; index += 2) {
    const west = crossings[index - 1]!;
    const east = crossings[index]!;
    if (east - west > widest) {
      widest = east - west;
      lng = (west + east) / 2;
    }
  }
  return lng;
}

/** The centre of the widest interior stretch across the largest outer ring. */
export function labelPoint(polygons: number[][][]): Point {
  let largest: number[][] | undefined;
  let largestArea = 0;
  for (const ring of polygons) {
    const size = area(ring);
    if (size > largestArea) {
      largest = ring;
      largestArea = size;
    }
  }
  if (!largest) throw new Error("A label point needs a region with a nonempty outer ring");

  let south = Infinity;
  let north = -Infinity;
  for (const point of largest) {
    south = Math.min(south, point[1]!);
    north = Math.max(north, point[1]!);
  }

  const middle = (south + north) / 2;
  // A scanline through a vertex can land on the boundary or a doubled-back edge.
  const meetsVertex = largest.some((point) => Math.abs(point[1]! - middle) < 1e-10);
  if (!meetsVertex) {
    const lng = widestInteriorLongitude(largest, middle);
    if (lng !== undefined) return [lng, middle];
  }

  const vertices = [...new Set(largest.map((point) => point[1]!))].sort((a, b) => a - b);
  const scanlines = vertices.slice(1).map((top, index) => (top + vertices[index]!) / 2)
    .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
  for (const lat of scanlines) {
    const lng = widestInteriorLongitude(largest, lat);
    if (lng !== undefined) return [lng, lat];
  }
  throw new Error("No interior found for the region label");
}
