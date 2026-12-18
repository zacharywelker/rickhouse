export type OverrideFact =
  | "proof"
  | "size"
  | "age"
  | "batch"
  | "barrel"
  | "pick"
  | "picker"
  | "bottledOn"
  | "filledOn"
  | "warehouse"
  | "rickFloor";

export type FactPair = { bottle: string | number | null; inherited: string | number | null };

type Value = string | number | null;

function present(v: Value): boolean {
  return v !== null && v !== undefined && String(v).trim() !== "";
}

// Numbers compare numerically ("112.0" matches "112"); text compares
// trimmed and case-folded.
function same(a: Value, b: Value): boolean {
  const sa = String(a).trim();
  const sb = String(b).trim();
  if (sa !== "" && sb !== "" && !isNaN(Number(sa)) && !isNaN(Number(sb))) {
    return Number(sa) === Number(sb);
  }
  return sa.toLowerCase() === sb.toLowerCase();
}

export function differsFromInherited(pair: FactPair): boolean {
  if (!present(pair.bottle)) return false;
  if (!present(pair.inherited)) return true;
  return !same(pair.bottle, pair.inherited);
}

export function overriddenFacts(facts: Partial<Record<OverrideFact, FactPair>>): Set<OverrideFact> {
  const out = new Set<OverrideFact>();
  for (const [fact, pair] of Object.entries(facts) as [OverrideFact, FactPair][]) {
    if (differsFromInherited(pair)) out.add(fact);
  }
  return out;
}
