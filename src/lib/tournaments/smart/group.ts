import { cutIntoFlights, flightTools, needsPool, poolTail, seatingCost } from "./cut";
import { resolveAll } from "./proof";
import type { SmartSettings } from "./settings";
import { MAX_FLIGHT } from "./sizes";
import type { ResolvedProof, SmartBottle, SmartFlight } from "./types";

/**
 * Groups a field into flights of about `size`. Bottles with a resolved proof
 * (recorded, fixed or estimated) are cut with proof leading; bottles with none
 * go in flights after all others, or are seated in known flights when there are
 * fewer than 3. Pure: no input is changed.
 */
export function smartGroup(
  bottles: readonly SmartBottle[],
  size: number,
  settings: SmartSettings,
  siblingsByBrand: ReadonlyMap<string, readonly number[]> = new Map(),
): { flights: SmartFlight[]; proofs: Map<number, ResolvedProof> } {
  if (!Number.isInteger(size) || size < 2 || size > MAX_FLIGHT) {
    throw new RangeError("size must be a whole number from 2 to 6");
  }
  const proofs = resolveAll(bottles, siblingsByBrand);
  const pv = (b: SmartBottle): number | null => proofs.get(b.id)?.value ?? null;
  const byName = (x: SmartBottle, y: SmartBottle) => x.name.localeCompare(y.name) || x.id - y.id;
  const byProof = (x: SmartBottle, y: SmartBottle) => {
    const px = pv(x);
    const py = pv(y);
    if (px !== py) return px === null ? 1 : py === null ? -1 : px - py;
    return byName(x, y);
  };

  const known = bottles.filter((b) => pv(b) !== null);
  let unknown = bottles.filter((b) => pv(b) === null);
  const cutInfo = { lastStart: 0 };
  const knownFlights = cutIntoFlights(known, size, settings, proofs, true, cutInfo);
  let unknownFlights: SmartBottle[][] = [];

  const tools = unknown.length > 0 && knownFlights.length > 0 ? flightTools(bottles, settings, proofs, true) : null;
  if (tools && unknown.length < 3) {
    const rest: SmartBottle[] = [];
    for (const b of [...unknown].sort(byName)) {
      let best: SmartBottle[] | null = null;
      let bc = Infinity;
      for (const f of knownFlights) {
        if (f.length > size || f.length >= MAX_FLIGHT) continue;
        const c = seatingCost(b, f, tools.pc);
        if (c < bc - 1e-9) {
          bc = c;
          best = f;
        }
      }
      if (best) best.push(b);
      else rest.push(b);
    }
    unknown = rest;
  }
  if (tools && needsPool(unknown.length, size)) {
    // Too few unseated unknowns for a flight of their own: pool them with the last known flights, as
    // cut.ts does for leftovers. A pooled flight mixing known and unknown counts as a known-proof
    // flight and is ordered by the mean of its known proofs. Only the last realm's flights are touched.
    poolTail(knownFlights, cutInfo.lastStart, unknown.sort(tools.cmp), size, tools);
    // a pooled flight of unknowns only (no mean proof) goes with the unknown flights
    for (let i = knownFlights.length - 1; i >= 0; i--) {
      if ((knownFlights[i] as SmartBottle[]).every((b) => pv(b) === null)) {
        unknownFlights.push(...knownFlights.splice(i, 1));
      }
    }
  } else if (unknown.length > 0) {
    unknownFlights = cutIntoFlights(unknown, size, settings, proofs, false);
  }

  const mean = (f: SmartBottle[]) => {
    const v = f.map(pv).filter((x): x is number => x !== null);
    return v.reduce((a, c) => a + c, 0) / v.length;
  };
  const first = (f: SmartBottle[]) => f.slice().sort(byName)[0] as SmartBottle;
  const byFirst = (x: SmartBottle[], y: SmartBottle[]) => byName(first(x), first(y));
  knownFlights.sort((x, y) => mean(x) - mean(y) || byFirst(x, y));
  unknownFlights.sort(byFirst);

  return {
    flights: [...knownFlights, ...unknownFlights].map((f) => ({ ids: f.slice().sort(byProof).map((b) => b.id) })),
    proofs,
  };
}
