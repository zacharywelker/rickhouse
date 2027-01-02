import { describe, expect, it } from "vitest";
import { resolveAll, resolveProof } from "../proof";
import type { SmartBottle } from "../types";

const b = (o: {
  name: string;
  proof?: number | null;
  bonded?: boolean;
  brand?: string | null;
}) => ({
  name: o.name,
  proof: o.proof ?? null,
  bonded: o.bonded ?? false,
  brand: o.brand ?? null,
});

describe("resolveProof", () => {
  it("keeps a recorded proof", () => {
    expect(resolveProof(b({ name: "Weller 12", proof: 90 }), [])).toEqual({
      value: 90,
      kind: "recorded",
      note: null,
    });
  });
  it("fixes a proof recorded as the alcohol percentage when the name says the proof", () => {
    const r = resolveProof(
      b({ name: "Jack Daniel's 100 Proof", proof: 50 }),
      [],
    );
    expect(r.value).toBe(100);
    expect(r.kind).toBe("fixed");
    expect(r.note).toContain("50");
    expect(r.note).toContain("100");
  });
  it("does not trust a proof under 60 without a name clue", () => {
    const r = resolveProof(b({ name: "Mystery", proof: 45 }), []);
    expect(r.kind).toBe("unknown");
    expect(r.value).toBeNull();
  });
  it("does not trust a proof over 200", () => {
    expect(resolveProof(b({ name: "Mystery", proof: 250 }), []).kind).toBe(
      "unknown",
    );
  });
  it("does not trust NaN or Infinity", () => {
    expect(resolveProof(b({ name: "Mystery", proof: NaN }), []).kind).toBe(
      "unknown",
    );
    expect(resolveProof(b({ name: "Mystery", proof: Infinity }), []).kind).toBe(
      "unknown",
    );
  });
  it("prefers the name's proof when it disagrees by more than 1", () => {
    const r = resolveProof(b({ name: "Foo 110 Proof", proof: 86.6 }), []);
    expect(r.value).toBe(110);
    expect(r.kind).toBe("fixed");
    expect(
      resolveProof(b({ name: "Foo 100 Proof", proof: 100.5 }), []),
    ).toEqual({
      value: 100.5,
      kind: "recorded",
      note: null,
    });
  });
  it("estimates cask strength at 118", () => {
    const r = resolveProof(b({ name: "Foo Cask Strength" }), []);
    expect(r).toMatchObject({ value: 118, kind: "estimated" });
  });
  it("estimates bonded at 100", () => {
    expect(resolveProof(b({ name: "Foo", bonded: true }), [])).toMatchObject({
      value: 100,
      kind: "estimated",
    });
  });
  it("estimates from sibling median", () => {
    expect(resolveProof(b({ name: "Foo" }), [90, 100, 110])).toMatchObject({
      value: 100,
      kind: "estimated",
    });
    expect(resolveProof(b({ name: "Foo" }), [90, 100]).value).toBe(90);
    const r = resolveProof(b({ name: "Foo" }), [100]);
    expect(r).toEqual({
      value: null,
      kind: "unknown",
      note: "No proof on file and no clue to estimate from.",
    });
  });
  it("cask strength beats bonded", () => {
    expect(
      resolveProof(b({ name: "Foo Barrel Proof BIB", bonded: true }), []).value,
    ).toBe(118);
  });
});

describe("resolveProof edge cases", () => {
  it("ignores an out-of-range proof number in the name", () => {
    expect(
      resolveProof(b({ name: "Aged 12 Proof Series", proof: 90 }), []),
    ).toEqual({
      value: 90,
      kind: "recorded",
      note: null,
    });
    expect(resolveProof(b({ name: "Aged 12 Proof Series" }), []).kind).toBe(
      "unknown",
    );
    expect(
      resolveProof(b({ name: "Foo 1100 Proof", proof: 90 }), []).kind,
    ).toBe("recorded");
    expect(resolveProof(b({ name: "Xproof", proof: 90 }), []).kind).toBe(
      "recorded",
    );
  });
  it("keeps a recorded proof matching a decimal name proof", () => {
    expect(
      resolveProof(b({ name: "Foo 100.5 proof", proof: 100.5 }), []).kind,
    ).toBe("recorded");
  });
  it("keeps a recorded proof exactly 1 off the named proof", () => {
    expect(
      resolveProof(b({ name: "Foo 100 Proof", proof: 101 }), []),
    ).toMatchObject({
      value: 101,
      kind: "recorded",
    });
  });
  it("trusts 60 and 200 but not 59.9 or 200.1", () => {
    expect(resolveProof(b({ name: "A", proof: 60 }), []).kind).toBe("recorded");
    expect(resolveProof(b({ name: "A", proof: 200 }), []).kind).toBe(
      "recorded",
    );
    expect(resolveProof(b({ name: "A", proof: 59.9 }), []).kind).toBe(
      "unknown",
    );
    expect(resolveProof(b({ name: "A", proof: 200.1 }), []).kind).toBe(
      "unknown",
    );
  });
  it("mentions a discarded recorded proof", () => {
    expect(
      resolveProof(b({ name: "A", proof: 45, bonded: true }), []).note,
    ).toContain("Recorded proof 45 looks wrong and was ignored.");
    expect(resolveProof(b({ name: "A", proof: 45 }), []).note).toContain(
      "Recorded proof 45",
    );
  });
  it("ignores non-finite sibling proofs", () => {
    expect(resolveProof(b({ name: "A" }), [NaN, 100]).kind).toBe("unknown");
  });
});

describe("resolveAll", () => {
  it("looks up siblings by brand", () => {
    const mk = (id: number, brand: string | null, proof: number | null) =>
      ({ id, name: `B${id}`, brand, proof, bonded: false }) as SmartBottle;
    const bottles = [
      mk(1, "Old Forester", 86),
      mk(2, "Old Forester", null),
      mk(3, null, null),
    ];
    const out = resolveAll(bottles, new Map([["old forester", [86, 100]]]));
    expect(out.get(2)).toMatchObject({ value: 86, kind: "estimated" });
    expect(out.get(1)?.kind).toBe("recorded");
    expect(out.get(3)?.kind).toBe("unknown");
  });
  it("finds siblings with blank, padded or mixed-case brands", () => {
    const mk = (id: number, brand: string | null) =>
      ({
        id,
        name: `B${id}`,
        brand,
        proof: null,
        bonded: false,
      }) as SmartBottle;
    const sib = new Map([["old forester", [86, 100]]]);
    const out = resolveAll(
      [mk(1, "  OLD Forester "), mk(2, "   "), mk(3, "")],
      sib,
    );
    expect(out.get(1)?.value).toBe(86);
    expect(out.get(2)?.kind).toBe("unknown");
    expect(out.get(3)?.kind).toBe("unknown");
  });
});

describe("sibling proofs keep the 60-200 trust window", () => {
  const est = (sibs: number[]) => resolveProof(b({ name: "Plain" }), sibs);
  it("ignores siblings outside the window", () => {
    expect(est([40, 45, 50])).toMatchObject({ value: null, kind: "unknown" });
  });
  it("takes the lower middle of the valid ones when at least 2 remain", () => {
    expect(est([40, 45, 90, 100])).toMatchObject({ value: 90, kind: "estimated" });
  });
  it("needs two valid siblings", () => {
    expect(est([59.9, 200.1, 100])).toMatchObject({ value: null, kind: "unknown" });
  });
  it("counts 60 and 200 as valid", () => {
    expect(est([60, 200])).toMatchObject({ value: 60, kind: "estimated" });
  });
});
