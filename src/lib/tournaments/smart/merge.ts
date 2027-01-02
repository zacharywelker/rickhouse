export type Slot = { ids: number[]; locked: boolean };

/**
 * Locked slots keep their place and bottles. Each unlocked slot takes the next
 * fresh flight in order; leftover fresh flights go after the last slot, and
 * unlocked slots with no fresh flight left are dropped. Inputs are not mutated.
 */
export function mergeLocked(prior: readonly Slot[], fresh: readonly number[][]): Slot[] {
  const out: Slot[] = [];
  const queue = fresh.values();
  for (const slot of prior) {
    if (slot.locked) {
      out.push({ ids: [...slot.ids], locked: true });
      continue;
    }
    const next = queue.next();
    if (!next.done) out.push({ ids: [...next.value], locked: false });
  }
  for (const rest of queue) {
    out.push({ ids: [...rest], locked: false });
  }
  return out;
}
