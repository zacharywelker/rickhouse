// Pure comparison of two bottles for the bottle page. No DB imports.

export const CLOSE_MASHBILL_POINTS = 3;
export const CLOSE_AGE_MONTHS = 12;

export type CompareComponent = {
  distilleryId: number | null;
  grains: { grain: string; percent: number }[] | null;
};
export type CompareBottle = {
  id: number;
  components: CompareComponent[];
  ageMonths: { min: number; max: number } | null;
  finishIds: number[];
  proof: number | null;
  pricePaid: number | null;
  rating: number | null;
};
export type CompareTarget =
  | { kind: "all" }
  | { kind: "component"; index: number };
export type Verdict = "same" | "close" | "part" | "different" | "unknown";
export type Comparison = {
  score: number;
  mashbill: { verdict: Verdict; matched: number; of: number };
  distillery: { verdict: Verdict; shared: number; of: number };
  age: { verdict: Verdict };
  finish: { verdict: Verdict; shared: number[] };
  proofDelta: number | null;
  priceDelta: number | null;
};

type Grains = NonNullable<CompareComponent["grains"]>;

/** Largest per-grain gap, or null when the grain sets differ. */
function grainGap(a: Grains, b: Grains): number | null {
  if (a.length !== b.length) return null;
  const bm = new Map(b.map((x) => [x.grain, x.percent]));
  let gap = 0;
  for (const x of a) {
    const p = bm.get(x.grain);
    if (p === undefined) return null;
    gap = Math.max(gap, Math.abs(p - x.percent));
  }
  return gap;
}

/** Pair strength: 0 same, 1 close, null different. Exact drops close. */
function pairKind(
  a: Grains,
  b: Grains,
  exact: boolean,
): { kind: 0 | 1; gap: number } | null {
  const gap = grainGap(a, b);
  if (gap === null) return null;
  if (gap === 0) return { kind: 0, gap };
  if (!exact && gap <= CLOSE_MASHBILL_POINTS) return { kind: 1, gap };
  return null;
}

function compareMashbill(
  focus: CompareBottle,
  other: CompareBottle,
  target: CompareTarget,
  exact: boolean,
): Comparison["mashbill"] {
  const fKnown = (
    target.kind === "component"
      ? [focus.components[target.index]]
      : focus.components
  ).flatMap((c) => (c?.grains ? [{ grains: c.grains }] : []));
  const oKnown = other.components.flatMap((c) =>
    c.grains ? [{ grains: c.grains }] : [],
  );
  if (fKnown.length === 0 || oKnown.length === 0)
    return { verdict: "unknown", matched: 0, of: 0 };

  const pairs: { f: number; o: number; kind: 0 | 1; gap: number }[] = [];
  fKnown.forEach((fc, f) =>
    oKnown.forEach((oc, o) => {
      const k = pairKind(fc.grains, oc.grains, exact);
      if (k) pairs.push({ f, o, ...k });
    }),
  );
  pairs.sort((x, y) => x.kind - y.kind || x.gap - y.gap);

  // ponytail: greedy can undercount vs a maximum matching; use Hungarian/augmenting paths if blends grow.
  // Greedy one-to-one: each component on either side is used at most once.
  const usedF = new Set<number>();
  const usedO = new Set<number>();
  let anyClose = false;
  for (const p of pairs) {
    if (usedF.has(p.f) || usedO.has(p.o)) continue;
    usedF.add(p.f);
    usedO.add(p.o);
    if (p.kind === 1) anyClose = true;
  }
  const matched = usedF.size;
  const of = target.kind === "component" ? 1 : fKnown.length;

  let verdict: Verdict;
  if (matched === 0) verdict = "different";
  else if (target.kind === "component")
    verdict = anyClose ? "close" : "same";
  else if (
    matched === of &&
    focus.components.length === other.components.length &&
    focus.components.every((c) => c.grains) &&
    other.components.every((c) => c.grains)
  )
    verdict = anyClose ? "close" : "same";
  else verdict = "part";
  return { verdict, matched, of };
}

function compareDistillery(
  focus: CompareBottle,
  other: CompareBottle,
  target: CompareTarget,
): Comparison["distillery"] {
  const fAll =
    target.kind === "component"
      ? [focus.components[target.index]]
      : focus.components;
  const f = fAll.flatMap((c) => (c?.distilleryId != null ? [c.distilleryId] : []));
  const o = other.components
    .map((c) => c.distilleryId)
    .filter((x): x is number => x != null);
  if (f.length === 0 || o.length === 0)
    return { verdict: "unknown", shared: 0, of: 0 };

  const pool = [...o];
  let shared = 0;
  for (const id of f) {
    const i = pool.indexOf(id);
    if (i >= 0) {
      pool.splice(i, 1);
      shared++;
    }
  }
  const of = f.length;
  const verdict: Verdict =
    shared === 0
      ? "different"
      : shared === of &&
          (target.kind === "component" ||
            (focus.components.length === other.components.length &&
              focus.components.every((c) => c.distilleryId != null) &&
              other.components.every((c) => c.distilleryId != null)))
        ? "same"
        : "part";
  return { verdict, shared, of };
}

function compareAge(
  a: CompareBottle["ageMonths"],
  b: CompareBottle["ageMonths"],
  exact: boolean,
): Verdict {
  if (!a || !b) return "unknown";
  if (a.min === b.min && a.max === b.max) return "same";
  if (exact) return "different";
  const gap = Math.max(a.min - b.max, b.min - a.max); // <= 0 when overlapping
  return gap <= CLOSE_AGE_MONTHS ? "close" : "different";
}

function compareFinish(a: number[], b: number[]): Comparison["finish"] {
  if (a.length === 0 || b.length === 0) return { verdict: "unknown", shared: [] };
  const bs = new Set(b);
  const shared = [...new Set(a)].filter((x) => bs.has(x));
  const verdict: Verdict =
    shared.length === 0
      ? "different"
      : shared.length === new Set(a).size && shared.length === bs.size
        ? "same"
        : "part";
  return { verdict, shared };
}

const delta = (a: number | null, b: number | null) =>
  a == null || b == null ? null : b - a;

export function compareBottles(
  focus: CompareBottle,
  other: CompareBottle,
  target: CompareTarget,
  exact: boolean,
): Comparison {
  const mashbill = compareMashbill(focus, other, target, exact);
  const distillery = compareDistillery(focus, other, target);
  const age = { verdict: compareAge(focus.ageMonths, other.ageMonths, exact) };
  const finish = compareFinish(focus.finishIds, other.finishIds);

  let score = 0;
  if (mashbill.verdict === "same") score += 4;
  else if (mashbill.verdict === "close" || mashbill.verdict === "part")
    score += 1 + (2 * mashbill.matched) / mashbill.of;
  if (distillery.verdict === "same") score += 2;
  else if (distillery.verdict === "part") score += 1;
  if (age.verdict === "same") score += 1.5;
  else if (age.verdict === "close") score += 1;
  if (finish.verdict === "same") score += 1.5;
  else if (finish.verdict === "part") score += 1;

  return {
    score,
    mashbill,
    distillery,
    age,
    finish,
    proofDelta: delta(focus.proof, other.proof),
    priceDelta: delta(focus.pricePaid, other.pricePaid),
  };
}
