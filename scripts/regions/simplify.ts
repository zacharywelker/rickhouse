function squaredDistanceToSegment(point: number[], start: number[], end: number[]): number {
  const offsetX = point[0]! - start[0]!;
  const offsetY = point[1]! - start[1]!;
  const dx = end[0]! - start[0]!;
  const dy = end[1]! - start[1]!;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return offsetX * offsetX + offsetY * offsetY;

  const projection = (offsetX * dx + offsetY * dy) / lengthSquared;
  const fraction = Math.max(0, Math.min(1, projection));
  return (offsetX - fraction * dx) ** 2 + (offsetY - fraction * dy) ** 2;
}

export function signedRingArea(ring: number[][]): number {
  if (ring.length < 4) return 0;
  const originX = ring[0]![0]!;
  const originY = ring[0]![1]!;
  let doubledArea = 0;
  for (let index = 1; index < ring.length - 1; index++) {
    const [point, next] = [ring[index]!, ring[index + 1]!];
    doubledArea += (point[0]! - originX) * (next[1]! - originY)
      - (next[0]! - originX) * (point[1]! - originY);
  }
  return doubledArea / 2;
}

export function isOuterRing(ring: number[][]): boolean {
  return signedRingArea(ring) < 0;
}

export function simplifyRing(ring: number[][], tolerance: number): number[][] {
  if (ring.length <= 4) return ring;

  const last = ring.length - 1;
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[last] = 1;
  const pending: Array<[number, number]> = [[0, last]];
  const toleranceSquared = tolerance * tolerance;

  // Douglas–Peucker, using a stack so dense coastlines don't exhaust recursion.
  while (pending.length > 0) {
    const [start, end] = pending.pop()!;
    let farthest = start;
    let maxDistance = toleranceSquared;
    for (let index = start + 1; index < end; index++) {
      const distance = squaredDistanceToSegment(ring[index]!, ring[start]!, ring[end]!);
      if (distance > maxDistance) {
        farthest = index;
        maxDistance = distance;
      }
    }
    if (farthest !== start) {
      keep[farthest] = 1;
      pending.push([start, farthest], [farthest, end]);
    }
  }

  const simplified = ring.filter((_, index) => keep[index]);
  return simplified.length >= 4 ? simplified : ring;
}
