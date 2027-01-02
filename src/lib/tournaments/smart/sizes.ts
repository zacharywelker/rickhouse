export const MAX_FLIGHT = 6;
const EPS = 1e-9;

/**
 * Number of flights k whose average n/k is closest to `size`.
 * Ties go to the smaller k. k is never below ceil(n / 6).
 */
export function flightCountFor(n: number, size: number): number {
  if (n === 0) return 0;
  const minK = Math.ceil(n / MAX_FLIGHT);
  let best = minK;
  let bestDist = Math.abs(n / minK - size);
  for (let k = minK + 1; k <= n; k++) {
    const dist = Math.abs(n / k - size);
    if (dist < bestDist - EPS) {
      best = k;
      bestDist = dist;
    }
  }
  return best;
}

/** k sizes summing to n, differing by at most one, larger first. */
export function evenSizes(n: number, k: number): number[] {
  if (k === 0) return [];
  const base = Math.floor(n / k);
  const extra = n % k;
  return Array.from({ length: k }, (_, i) => (i < extra ? base + 1 : base));
}
