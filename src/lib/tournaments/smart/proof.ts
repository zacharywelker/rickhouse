import type { ResolvedProof, SmartBottle } from "./types";

const NAMED_PROOF = /(\d{2,3}(?:\.\d+)?)\s*proof/i;
const STRONG = /cask strength|barrel proof|barrel strength|full proof/i;

export function resolveProof(
  b: Pick<SmartBottle, "name" | "proof" | "bonded" | "brand">,
  siblingProofs: readonly number[],
): ResolvedProof {
  const m = NAMED_PROOF.exec(b.name);
  const named = m ? Number(m[1]) : null;
  const rec = b.proof;
  const trusted = rec !== null && Number.isFinite(rec) && rec >= 60 && rec <= 200;

  if (trusted && (named === null || Math.abs(rec - named) <= 1)) {
    return { value: rec, kind: "recorded", note: null };
  }
  if (named !== null) {
    return {
      value: named,
      kind: "fixed",
      note: `Recorded as ${rec ?? "nothing"}; the name says ${named} proof, so ${named} is used.`,
    };
  }
  if (STRONG.test(b.name)) {
    return { value: 118, kind: "estimated", note: "No proof on file; estimated from the name (cask strength)." };
  }
  if (b.bonded) {
    return { value: 100, kind: "estimated", note: "No proof on file; bottled in bond is 100." };
  }
  if (siblingProofs.length >= 2) {
    const s = [...siblingProofs].sort((x, y) => x - y);
    return {
      value: s[Math.floor((s.length - 1) / 2)] ?? null,
      kind: "estimated",
      note: "No proof on file; estimated from other bottles of the brand.",
    };
  }
  return { value: null, kind: "unknown", note: "No proof on file and no clue to estimate from." };
}

export function resolveAll(
  bottles: readonly SmartBottle[],
  siblingsByBrand: ReadonlyMap<string, readonly number[]>,
): Map<number, ResolvedProof> {
  const out = new Map<number, ResolvedProof>();
  for (const bt of bottles) {
    const key = bt.brand?.trim().toLowerCase();
    out.set(bt.id, resolveProof(bt, (key && siblingsByBrand.get(key)) || []));
  }
  return out;
}
