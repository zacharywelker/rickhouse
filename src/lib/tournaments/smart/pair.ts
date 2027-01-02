import { mashbillKey } from "../grains";
import type { MashbillInput } from "../types";
import type { SmartSettings } from "./settings";
import type { SmartBottle } from "./types";

// An unknown share is an infinite sentinel in the key: it carries no information, so a position where
// either side is unknown is skipped. Two sentinels are equal.
const diff = (a: number, b: number): number =>
  a === b || !Number.isFinite(a) || !Number.isFinite(b) ? 0 : Math.abs(a - b);

/** 1 when two mashbills sit in the same band, 0.5 one band apart, else 0. */
export function mashbillCloseness(a: MashbillInput | null, b: MashbillInput | null): 0 | 0.5 | 1 {
  const ka = mashbillKey(a)?.band;
  const kb = mashbillKey(b)?.band;
  if (!ka || !kb || ka.length !== kb.length || ka[0] !== kb[0] || ka[1] !== kb[1]) return 0;
  let gap = 0;
  for (let i = 2; i < ka.length; i++) gap = Math.max(gap, diff(ka[i] as number, kb[i] as number));
  return gap === 0 ? 1 : gap === 1 ? 0.5 : 0;
}

const lower = (s: string | null | undefined) => s?.trim().toLowerCase() ?? "";

/** Lower is more alike. `proofGap` is null when proof does not lead in this pass. */
export function pairCost(a: SmartBottle, b: SmartBottle, s: SmartSettings, proofGap: number | null): number {
  let cost = proofGap ?? 0;
  const brand = lower(a.brand);
  if (brand && brand === lower(b.brand)) cost -= s.brand;
  const da = lower(a.distilleries[0]);
  if (da && !da.startsWith("undisclosed") && da === lower(b.distilleries[0])) cost -= s.dist;
  if (a.finishTokens.some((t) => b.finishTokens.includes(t))) cost -= s.tok;
  cost -= s.mash * mashbillCloseness(a.mashbill, b.mashbill);
  if (a.bonded && b.bonded) cost -= s.bond;
  if (a.trueAge !== null && b.trueAge !== null && Math.abs(a.trueAge - b.trueAge) <= 2) cost -= s.age;
  if (a.msrp !== null && b.msrp !== null && a.msrp > 0 && b.msrp > 0) {
    cost -= s.price * Math.max(0, 1 - Math.abs(Math.log(a.msrp / b.msrp)));
  }
  if (a.expressionKey !== null && a.expressionKey === b.expressionKey) cost += 10;
  return cost;
}
