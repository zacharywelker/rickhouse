import { pairCost } from "./pair";
import { affinity, realmKeys } from "./realm";
import { evenSizes, flightCountFor } from "./sizes";
import type { SmartSettings } from "./settings";
import type { ResolvedProof, SmartBottle } from "./types";

const MAX_FLIGHT = 6;
const MAX_PASSES = 60;
const EPS = 1e-9;

const TWIN_PENALTY = 10; // same as the identical-expression penalty in pairCost

/** Penalty for identical expressions that would share the flight srt[from..from+size). */
function twinPenalty(srt: readonly SmartBottle[], from: number, size: number): number {
  let p = 0;
  for (let a = from; a < from + size; a++) {
    const ka = srt[a]?.expressionKey;
    if (ka == null) continue;
    for (let b = a + 1; b < from + size; b++) if (srt[b]?.expressionKey === ka) p += TWIN_PENALTY;
  }
  return p;
}

const twins = (a: SmartBottle, b: SmartBottle) => a.expressionKey !== null && a.expressionKey === b.expressionKey;

const differentOther = (a: SmartBottle, b: SmartBottle) =>
  a.spiritGroup === "other" &&
  b.spiritGroup === "other" &&
  (a.category ?? "").trim().toLowerCase() !== (b.category ?? "").trim().toLowerCase();

/** The part of the leftover cost that is not pair cost: spirit distance and a finished-flag nudge. */
export function leftoverExtra(a: SmartBottle, b: SmartBottle): number {
  return 3 * (differentOther(a, b) ? 3 : affinity(a.spiritGroup, b.spiritGroup)) + (a.finished !== b.finished ? 2 : 0);
}

/**
 * Cuts one field of bottles into flights of about `size`: by realm, proof-ordered,
 * improved by swaps, with leftovers seated or pooled. Pure and order independent.
 * Flights come back in no particular order.
 */
export function cutIntoFlights(
  bottles: readonly SmartBottle[],
  size: number,
  s: SmartSettings,
  proofs: ReadonlyMap<number, ResolvedProof>,
  withProof: boolean,
): SmartBottle[][] {
  const pv = (b: SmartBottle): number | null => proofs.get(b.id)?.value ?? null;
  const cmp = (x: SmartBottle, y: SmartBottle): number => {
    if (withProof) {
      const px = pv(x);
      const py = pv(y);
      if (px !== py) {
        if (px === null) return 1;
        if (py === null) return -1;
        return px - py;
      }
    }
    return x.name.localeCompare(y.name) || x.id - y.id;
  };

  const index = new Map<number, number>();
  bottles.forEach((b, i) => index.set(b.id, i));
  const n = bottles.length;
  const cache = new Float64Array(n * n).fill(Number.NaN);
  const pc = (a: SmartBottle, b: SmartBottle): number => {
    const i = index.get(a.id) as number;
    const j = index.get(b.id) as number;
    const key = i < j ? i * n + j : j * n + i;
    let v = cache[key] as number;
    if (Number.isNaN(v)) {
      const pa = withProof ? pv(a) : null;
      const pb = withProof ? pv(b) : null;
      // ids decide the argument order so the result never depends on it
      const [lo, hi] = a.id < b.id ? [a, b] : [b, a];
      v = pairCost(lo, hi, s, pa !== null && pb !== null ? Math.abs(pa - pb) : null);
      cache[key] = v;
    }
    return v;
  };
  // leftover cost: pair cost plus spirit distance and finished nudge
  const pf = (a: SmartBottle, b: SmartBottle): number => pc(a, b) + leftoverExtra(a, b);

  // Best single swap between two flights, repeated; mutates the given flights.
  const climb = (fl: SmartBottle[][], g: (a: SmartBottle, b: SmartBottle) => number) => {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let bestD = -EPS;
      let best: [number, number, number, number] | null = null;
      for (let i = 0; i < fl.length; i++) {
        const fi = fl[i] as SmartBottle[];
        for (let j = i + 1; j < fl.length; j++) {
          const fj = fl[j] as SmartBottle[];
          for (let a = 0; a < fi.length; a++) {
            const x = fi[a] as SmartBottle;
            for (let b = 0; b < fj.length; b++) {
              const y = fj[b] as SmartBottle;
              let d = 0;
              for (const o of fi) if (o !== x) d += g(y, o) - g(x, o);
              for (const o of fj) if (o !== y) d += g(x, o) - g(y, o);
              if (d < bestD) {
                bestD = d;
                best = [i, j, a, b];
              }
            }
          }
        }
      }
      if (!best) return;
      const [i, j, a, b] = best;
      const fi = fl[i] as SmartBottle[];
      const fj = fl[j] as SmartBottle[];
      [fi[a], fj[b]] = [fj[b] as SmartBottle, fi[a] as SmartBottle];
    }
  };

  // Cut a sorted realm into full flights, choosing the n mod size left-outs that
  // keep the cut flights' proof spread smallest.
  const fullAndLeft = (srt: SmartBottle[]) => {
    const len = srt.length;
    const r = len % size;
    if (r === 0) {
      const fl: SmartBottle[][] = [];
      for (let i = 0; i < len; i += size) fl.push(srt.slice(i, i + size));
      return { fl, left: [] as SmartBottle[] };
    }
    const INF = 1e9;
    // State (i, j, first): i bottles seen, j skipped, `first` = index of the first skipped (len when none).
    // A skipped set also pays its own proof spread when it completes, so the left-outs
    // (which are later seated or pooled together) are close in proof, not the two extremes.
    const W = len + 1;
    const at = (j: number, first: number) => j * W + first;
    const f = Array.from({ length: len + 1 }, () => Array<number>((r + 1) * W).fill(INF));
    const ch = Array.from({ length: len + 1 }, () =>
      Array<["s" | "f", number, number, number] | null>((r + 1) * W).fill(null),
    );
    (f[0] as number[])[at(0, len)] = 0;
    for (let i = 0; i <= len; i++) {
      for (let j = 0; j <= r; j++) {
        for (let first = 0; first <= len; first++) {
          const cur = (f[i] as number[])[at(j, first)] as number;
          if (cur >= INF) continue;
          if (i < len && j < r) {
            const nf = j === 0 ? i : first;
            let c = cur;
            const lo = pv(srt[nf] as SmartBottle);
            const hi = pv(srt[i] as SmartBottle);
            if (withProof && j + 1 === r && lo !== null && hi !== null) c += hi - lo;
            if (c < ((f[i + 1] as number[])[at(j + 1, nf)] as number)) {
              (f[i + 1] as number[])[at(j + 1, nf)] = c;
              (ch[i + 1] as unknown[])[at(j + 1, nf)] = ["s", i, j, first];
            }
          }
          if (i + size <= len) {
            const lo = pv(srt[i] as SmartBottle);
            const hi = pv(srt[i + size - 1] as SmartBottle);
            // a null proof counts as zero spread only because callers pass known-proof bottles when withProof is true
            const c = cur + (withProof && lo !== null && hi !== null ? hi - lo : 0) + twinPenalty(srt, i, size);
            if (c < ((f[i + size] as number[])[at(j, first)] as number)) {
              (f[i + size] as number[])[at(j, first)] = c;
              (ch[i + size] as unknown[])[at(j, first)] = ["f", i, j, first];
            }
          }
        }
      }
    }
    let i = len;
    let j = r;
    let bestFirst = len;
    let bv = INF;
    for (let first = 0; first <= len; first++) {
      const v = (f[len] as number[])[at(r, first)] as number;
      if (v < bv) {
        bv = v;
        bestFirst = first;
      }
    }
    let first = bestFirst;
    const fl: SmartBottle[][] = [];
    const left: SmartBottle[] = [];
    while (i > 0) {
      const [t, pi, pj, pfirst] = (ch[i] as Array<["s" | "f", number, number, number]>)[at(j, first)] as [
        "s" | "f",
        number,
        number,
        number,
      ];
      if (t === "s") left.push(srt[pi] as SmartBottle);
      else fl.push(srt.slice(pi, i));
      i = pi;
      j = pj;
      first = pfirst;
    }
    return { fl: fl.reverse(), left };
  };

  // group by realm
  const keys = realmKeys(bottles, s);
  const realms = new Map<string, SmartBottle[]>();
  for (const b of bottles) {
    const k = keys.get(b.id) as string;
    const list = realms.get(k);
    if (list) list.push(b);
    else realms.set(k, [b]);
  }
  const out: SmartBottle[][] = [];
  let left: SmartBottle[] = [];
  let lastStart = 0; // index in `out` where the last realm's flights begin
  for (const k of [...realms.keys()].sort()) {
    const v = (realms.get(k) as SmartBottle[]).slice().sort(cmp);
    if (v.length < size) {
      left.push(...v);
      continue;
    }
    const r = fullAndLeft(v);
    climb(r.fl, pc);
    lastStart = out.length;
    out.push(...r.fl);
    left.push(...r.left);
  }

  left.sort(cmp);
  const P = left.length;
  if (P === 0) return out;
  const kk = Math.floor(P / size);
  if (kk === 0 && out.length >= P) {
    // one extra seat per flight where possible; never above size + 1 or 6
    const rest: SmartBottle[] = [];
    for (const b of left) {
      let best: SmartBottle[] | null = null;
      let bc = Infinity;
      for (const f of out) {
        if (f.length > size || f.length >= MAX_FLIGHT) continue;
        // a flight already holding an identical expression costs the full penalty, not its average
        const c = f.reduce((sum, x) => sum + pf(b, x), 0) / f.length + (f.some((x) => twins(b, x)) ? TWIN_PENALTY : 0);
        if (c < bc - EPS) {
          bc = c;
          best = f;
        }
      }
      if (best) best.push(b);
      else rest.push(b);
    }
    left = rest;
    if (left.length === 0) return out;
  }
  // One or two bottles never form a flight of their own when flights exist:
  // pool them with the last realm's last flights (fewest that leave sizes within
  // one of each other, else all of that realm) and cut the pool evenly again.
  if (left.length < 3 && left.length < size && out.length > 0) {
    const cand = out.length - lastStart;
    let m = cand;
    for (let t = 1; t <= cand; t++) {
      const total = left.length + out.slice(out.length - t).reduce((a, f) => a + f.length, 0);
      const sizes = [
        ...evenSizes(total, flightCountFor(total, size)),
        ...out.slice(lastStart, out.length - t).map((f) => f.length),
      ];
      if (Math.max(...sizes) - Math.min(...sizes) <= 1) {
        m = t;
        break;
      }
    }
    const pool = [...out.splice(out.length - m).flat(), ...left].sort(cmp);
    const fl: SmartBottle[][] = [];
    let at = 0;
    for (const sz of evenSizes(pool.length, flightCountFor(pool.length, size))) {
      fl.push(pool.slice(at, at + sz));
      at += sz;
    }
    climb(fl, pf);
    out.push(...fl);
    return out;
  }
  const L = left.length;
  const kL = Math.floor(L / size);
  const k = kL === 0 ? 1 : L / kL <= MAX_FLIGHT ? kL : kL + 1;
  const fl: SmartBottle[][] = [];
  let at = 0;
  for (const sz of evenSizes(L, k)) {
    fl.push(left.slice(at, at + sz));
    at += sz;
  }
  climb(fl, pf);
  out.push(...fl);
  return out;
}
