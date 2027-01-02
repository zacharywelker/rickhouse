import { describe, expect, it } from "vitest";
import { explainFlight } from "../explain";
import type { ResolvedProof, SmartBottle } from "../types";

const bottle = (id: number, o: Partial<SmartBottle> = {}): SmartBottle => ({
  id,
  name: `B${id}`,
  spiritGroup: "bourbon",
  category: "Bourbon",
  brand: null,
  expressionKey: null,
  finished: false,
  finishTokens: [],
  distilleries: [],
  mashbill: null,
  bonded: false,
  trueAge: null,
  msrp: null,
  proof: null,
  ...o,
});
const rec = (value: number): ResolvedProof => ({ value, kind: "recorded", note: null });
const est = (value: number): ResolvedProof => ({ value, kind: "estimated", note: "guess" });
const fix = (value: number): ResolvedProof => ({ value, kind: "fixed", note: "fixed" });
const unk: ResolvedProof = { value: null, kind: "unknown", note: null };
const proofs = (...p: ResolvedProof[]) => new Map(p.map((x, i) => [i + 1, x] as const));
const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("explainFlight why", () => {
  it("names a finished shared distillery and finish", () => {
    const bs = ids(4).map((i) => bottle(i, { finished: true, distilleries: ["Taconic Distillery"], finishTokens: ["mizunara"] }));
    expect(explainFlight(bs, proofs(rec(90), rec(91), rec(92), rec(93))).why).toBe("Finished bourbons · all from Taconic · mizunara finish");
  });
  it("lists a mixed realm", () => {
    const bs = [bottle(1), bottle(2), bottle(3), bottle(4, { spiritGroup: "rye", category: "Rye" })];
    expect(explainFlight(bs, proofs(rec(90), rec(90), rec(90), rec(90))).why).toBe("Mixed: 3 bourbons, 1 rye");
  });
  it("tells apart the categories of other spirits", () => {
    const other = (id: number, category: string | null) => bottle(id, { spiritGroup: "other", category });
    const p = proofs(rec(90), rec(90), rec(90), rec(90));
    expect(explainFlight([other(1, "Rum"), other(2, "Rum"), other(3, "Gin"), other(4, "Gin")], p).why).toBe("Mixed: 2 gins, 2 rums");
    expect(explainFlight([other(1, "Rum"), other(2, " rum "), other(3, "Rum"), other(4, "Rum")], p).why).toBe("Rums");
    expect(explainFlight([bottle(1), bottle(2), bottle(3), other(4, "Rum")], p).why).toBe("Mixed: 3 bourbons, 1 rum");
    expect(explainFlight([other(1, null), other(2, null), other(3, "Rum"), other(4, "Rum")], p).why).toBe("Mixed: 2 bottles, 2 rums");
  });
  it("prefixes unknown proof and names the realm", () => {
    const bs = [bottle(1), bottle(2)];
    expect(explainFlight(bs, proofs(unk, unk)).why).toBe("Proof unknown · Bourbons");
  });
  it("says some finished, and names malts", () => {
    const bs = [bottle(1, { spiritGroup: "malt", category: "Single Malt", finished: true }), bottle(2, { spiritGroup: "malt", category: "Single Malt" })];
    expect(explainFlight(bs, proofs(rec(86), rec(86))).why).toBe("Single malts, some finished");
  });
  it("uses the category for other spirits, else bottles", () => {
    const a = [bottle(1, { spiritGroup: "other", category: "Gin" }), bottle(2, { spiritGroup: "other", category: "Gin" })];
    expect(explainFlight(a, proofs(rec(80), rec(80))).why).toBe("Gins");
    const b = [bottle(1, { spiritGroup: "other", category: null }), bottle(2, { spiritGroup: "other", category: null })];
    expect(explainFlight(b, proofs(rec(80), rec(80))).why).toBe("Bottles");
  });
  it("counts a brand held by some, and bonded", () => {
    const bs = [bottle(1, { brand: "Weller", bonded: true }), bottle(2, { brand: "Weller", bonded: true }), bottle(3, { brand: "Eagle" })];
    expect(explainFlight(bs, proofs(rec(100), rec(100), rec(100))).why).toBe("Bourbons · 2 Weller · bonded");
  });
  it("skips a distillery that repeats the brand", () => {
    const bs = [bottle(1, { brand: "Taconic", distilleries: ["Taconic Distillery"] }), bottle(2, { brand: "Taconic", distilleries: ["Taconic Distillery"] })];
    expect(explainFlight(bs, proofs(rec(90), rec(90))).why).toBe("Bourbons · all Taconic");
  });
  it("shares no brand phrase when brands differ", () => {
    const bs = [bottle(1, { brand: "A" }), bottle(2, { brand: "B" })];
    expect(explainFlight(bs, proofs(rec(90), rec(90))).why).toBe("Bourbons");
  });
  it("ignores undisclosed distilleries", () => {
    const bs = [bottle(1, { distilleries: ["Undisclosed"] }), bottle(2, { distilleries: ["Undisclosed"] })];
    expect(explainFlight(bs, proofs(rec(90), rec(90))).why).toBe("Bourbons");
  });
});

describe("explainFlight proofText", () => {
  const two = [bottle(1), bottle(2)];
  it("gives a range", () => expect(explainFlight(two, proofs(rec(90), rec(94))).proofText).toBe("90 to 94 proof"));
  it("gives a single proof", () => expect(explainFlight(two, proofs(rec(100), rec(100))).proofText).toBe("100 proof"));
  it("counts estimated", () => expect(explainFlight(two, proofs(rec(90), est(94))).proofText).toBe("90 to 94 proof (1 estimated)"));
  it("counts unknown", () => expect(explainFlight(two, proofs(rec(90), unk)).proofText).toBe("90 proof (1 unknown)"));
  it("says unknown", () => expect(explainFlight(two, proofs(unk, unk)).proofText).toBe("proof unknown"));
});

describe("explainFlight lists", () => {
  it("finds the far outlier", () => {
    const bs = ids(4).map((i) => bottle(i));
    expect(explainFlight(bs, proofs(rec(115), rec(116), rec(117), rec(134))).outliers).toEqual([4]);
  });
  it("needs three known proofs", () => {
    const bs = ids(3).map((i) => bottle(i));
    expect(explainFlight(bs, proofs(rec(80), rec(130), unk)).outliers).toEqual([]);
    expect(explainFlight(bs.slice(0, 2), proofs(rec(80), rec(130))).outliers).toEqual([]);
  });
  it("lists estimated and fixed ids", () => {
    const bs = ids(4).map((i) => bottle(i));
    const n = explainFlight(bs, proofs(est(90), fix(92), rec(93), est(94)));
    expect(n.estimated).toEqual([1, 4]);
    expect(n.fixed).toEqual([2]);
  });
  it("handles an empty flight", () => {
    expect(explainFlight([], new Map())).toEqual({ why: "", proofText: "proof unknown", outliers: [], estimated: [], fixed: [] });
  });
});
