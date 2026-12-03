export const MINIMUM_SIBLINGS = 3;

export type Agreement =
  | { kind: "agree"; value: string[]; count: number }
  | { kind: "disagree"; sets: number; count: number }
  | { kind: "few"; count: number };

/** Compare only siblings with values, treating each value as a sorted, de-duplicated set. */
export function siblingAgreement(siblings: ReadonlyArray<ReadonlyArray<string>>, minimum = MINIMUM_SIBLINGS): Agreement {
  const values = siblings.filter((keys) => keys.length > 0).map((keys) => [...new Set(keys)].sort());
  const count = values.length;
  if (count < minimum || count === 0) return { kind: "few", count };
  const sets = new Set(values.map((keys) => JSON.stringify(keys))).size;
  if (sets === 1) return { kind: "agree", value: values[0]!, count };
  return { kind: "disagree", sets, count };
}

/**
 * Words for the row. The names or title of the suggested value should be given; if there is none to show (a value with no name) the
 * line says "the same one" rather than failing: this runs while the page renders, and a missing label must never take the page down.
 */
export function evidenceLine(agreement: Agreement, input: { brand: string; thing: "distillery" | "mashbill"; valueText?: string }): string {
  const { brand, thing, valueText } = input;
  const { count } = agreement;
  if (agreement.kind === "agree") {
    return `${count} of ${count} other ${brand} labels use ${valueText?.trim() || "the same one"}`;
  }
  if (agreement.kind === "disagree") {
    return `The other ${brand} labels use ${agreement.sets} different ${thing === "distillery" ? "distilleries" : "mashbills"}`;
  }
  if (count === 0) return `No other ${brand} labels have one`;
  if (count === 1) return `Only 1 other ${brand} label has one`;
  return `Only ${count} other ${brand} labels have one`;
}

/** Prefer the most common mashbill row id, breaking ties with the lowest id. */
export function mostCommonId(ids: readonly number[]): number | null {
  const counts = new Map<number, number>();
  let best: number | null = null;
  let bestCount = 0;
  for (const id of ids) {
    const count = (counts.get(id) ?? 0) + 1;
    counts.set(id, count);
    if (count > bestCount || (count === bestCount && (best === null || id < best))) {
      best = id;
      bestCount = count;
    }
  }
  return best;
}
