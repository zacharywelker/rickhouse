/**
 * Fewest bottles that must move for `mine` to equal `owners`: each owner flight
 * is matched to a distinct flight of `mine` (largest total overlap, found with
 * a bitmask DP over the owner flights); moves = bottles in `owners` minus overlap.
 */
export function bottlesToMove(mine: number[][], owners: number[][]): number {
  const n = owners.length;
  const total = owners.reduce((s, f) => s + f.length, 0);
  const overlap = owners.map((o) => {
    const set = new Set(o);
    return mine.map((m) => m.filter((id) => set.has(id)).length);
  });
  // best[mask] = max overlap having matched the owner flights in `mask` to distinct flights of `mine`
  // (mine flights are consumed in order, each owner flight skipping or taking the next one).
  let best = new Map<number, number>([[0, 0]]);
  for (let j = 0; j < mine.length; j++) {
    const next = new Map(best);
    for (const [mask, v] of best) {
      for (let i = 0; i < n; i++) {
        if (mask & (1 << i)) continue;
        const nm = mask | (1 << i);
        const nv = v + (overlap[i]?.[j] ?? 0);
        if (nv > (next.get(nm) ?? -1)) next.set(nm, nv);
      }
    }
    best = next;
  }
  const matched = Math.max(...best.values());
  return total - matched;
}

const pairs = (flights: number[][]): Set<string> => {
  const out = new Set<string>();
  for (const f of flights) {
    for (let i = 0; i < f.length; i++) {
      for (let j = i + 1; j < f.length; j++) {
        const a = f[i] as number;
        const b = f[j] as number;
        out.add(a < b ? `${a}-${b}` : `${b}-${a}`);
      }
    }
  }
  return out;
};

/** How many of the owner's same-flight pairs `mine` also keeps together. */
export function sharedPairs(
  mine: number[][],
  owners: number[][],
): { shared: number; total: number } {
  const m = pairs(mine);
  const o = pairs(owners);
  let shared = 0;
  for (const p of o) if (m.has(p)) shared++;
  return { shared, total: o.size };
}
