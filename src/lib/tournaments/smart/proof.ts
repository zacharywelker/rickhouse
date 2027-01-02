import type { ResolvedProof, SmartBottle } from "./types";

const NAMED_PROOF = /\b(\d{2,3}(?:\.\d+)?)\s*proof\b/i;
const STRONG = /cask strength|barrel proof|barrel strength|full proof/i;

/** A proof worth trusting, whether recorded, named or taken from a sibling. */
const inWindow = (n: number): boolean => Number.isFinite(n) && n >= 60 && n <= 200;

export function resolveProof(
  b: Pick<SmartBottle, "name" | "proof" | "bonded" | "brand">,
  siblingProofs: readonly number[],
): ResolvedProof {
  const m = NAMED_PROOF.exec(b.name);
  const n = m ? Number(m[1]) : NaN;
  const named = inWindow(n) ? n : null;
  const rec = b.proof;
  const trusted = rec !== null && inWindow(rec);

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
  const ignored =
    rec !== null && !trusted
      ? `Recorded proof ${rec} looks wrong and was ignored. `
      : "";
  if (STRONG.test(b.name)) {
    return {
      value: 118,
      kind: "estimated",
      note: `${ignored}No proof on file; estimated from the name (cask strength).`,
    };
  }
  if (b.bonded) {
    return {
      value: 100,
      kind: "estimated",
      note: `${ignored}No proof on file; bottled in bond is 100.`,
    };
  }
  const sib = siblingProofs.filter(inWindow);
  if (sib.length >= 2) {
    const s = [...sib].sort((x, y) => x - y);
    return {
      value: s[Math.floor((s.length - 1) / 2)] ?? null,
      kind: "estimated",
      note: `${ignored}No proof on file; estimated from other bottles of the brand.`,
    };
  }
  return {
    value: null,
    kind: "unknown",
    note: `${ignored}No proof on file and no clue to estimate from.`,
  };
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
