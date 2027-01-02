import { describe, expect, it } from "vitest";
import { cutIntoFlights } from "../cut";
import { DEFAULT_SMART_SETTINGS } from "../settings";
import type { ResolvedProof, SmartBottle } from "../types";

const S = DEFAULT_SMART_SETTINGS;
const bottle = (id: number, proof: number | null, o: Partial<SmartBottle> = {}): SmartBottle => ({
  id,
  name: `B${String(id).padStart(3, "0")}`,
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
  proof,
  ...o,
});
const proofsOf = (bs: SmartBottle[]) =>
  new Map<number, ResolvedProof>(
    bs.map((b) => [b.id, { value: b.proof, kind: b.proof === null ? "unknown" : "recorded", note: null }]),
  );
const cut = (bs: SmartBottle[], size: number, s = S, withProof = true) =>
  cutIntoFlights(bs, size, s, proofsOf(bs), withProof);
const flat100 = (n: number, start = 1) => Array.from({ length: n }, (_, i) => bottle(start + i, 100));
const sizesOf = (fl: SmartBottle[][]) => fl.map((f) => f.length).sort((a, b) => b - a);
const idsOf = (fl: SmartBottle[][]) => fl.map((f) => f.map((b) => b.id).sort((a, b) => a - b));

describe("cutIntoFlights sizes", () => {
  it.each([
    [8, 4, [4, 4]],
    [9, 4, [5, 4]],
    [10, 4, [5, 5]],
    [41, 4, [5, ...Array(9).fill(4)]],
    [11, 4, [4, 4, 3]],
    [7, 3, [4, 3]],
    [12, 6, [6, 6]],
    [7, 2, [3, 2, 2]],
    [8, 5, [5, 3]],
    [6, 4, [3, 3]],
    [7, 5, [4, 3]],
    [7, 6, [4, 3]],
    [8, 6, [4, 4]],
    [13, 6, [5, 4, 4]],
    [14, 6, [5, 5, 4]],
    [19, 6, [5, 5, 5, 4]],
    [20, 6, [5, 5, 5, 5]],
    [25, 6, [5, 5, 5, 5, 5]],
    [26, 6, [6, 5, 5, 5, 5]],
    [9, 6, [6, 3]],
    [10, 6, [5, 5]],
    [16, 6, [6, 5, 5]],
    [22, 6, [6, 6, 5, 5]],
  ])("%i bottles at size %i", (n, size, want) => {
    const fl = cut(flat100(n), size);
    expect(sizesOf(fl)).toEqual(want);
    expect(fl.every((f) => f.length <= 6)).toBe(true);
  });

  it("a realm of exactly size bottles is one flight", () => {
    expect(sizesOf(cut(flat100(4), 4))).toEqual([4]);
  });

  it("220 bottles regroup quickly", () => {
    const big = Array.from({ length: 220 }, (_, i) => bottle(i + 1, 80 + ((i * 37) % 60), { brand: `br${i % 9}` }));
    const t0 = performance.now();
    cut(big, 4);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it("size 6 never seats a seventh", () => {
    const fl = cut(flat100(14), 6);
    expect(fl.every((f) => f.length <= 6)).toBe(true);
    expect(fl.flat()).toHaveLength(14);
  });
});

describe("cutIntoFlights leftovers", () => {
  it("single realm: no flight of 1 or 2 (unless asked for), sizes within 1", () => {
    const bad: string[] = [];
    for (let n = 2; n <= 45; n++) {
      for (let size = 2; size <= 6; size++) {
        const fl = cut(flat100(n), size);
        const z = sizesOf(fl);
        const ok =
          fl.flat().length === n &&
          new Set(fl.flat().map((b) => b.id)).size === n &&
          z[0]! <= 6 &&
          z[z.length - 1]! >= (size === 2 || n === 2 ? 2 : 3) &&
          z[0]! - z[z.length - 1]! <= 1;
        if (!ok) bad.push(`${n}@${size}: ${z.join(",")}`);
      }
    }
    // The only allowed exceptions are the owner's flight-of-3 rule: a remainder of exactly 3
    // at size 5 or 6 stays its own flight (8@5 is 5,3, 13@5 is 5,5,3; n = 3 mod 6 at size 6 is 6,...,6,3),
    // plus 5@3 (3,2: no even split of 5 without a flight of 2).
    expect(bad).toEqual([
      "5@3: 3,2",
      "8@5: 5,3",
      "9@6: 6,3",
      "13@5: 5,5,3",
      "15@6: 6,6,3",
      "21@6: 6,6,6,3",
      "27@6: 6,6,6,6,3",
      "33@6: 6,6,6,6,6,3",
      "39@6: 6,6,6,6,6,6,3",
      "45@6: 6,6,6,6,6,6,6,3",
    ]);
  });

  it("other-category leftovers are not treated as alike", () => {
    const o = (id: number, name: string, category: string) =>
      bottle(id, 100, { name, spiritGroup: "other", category });
    // by name, the first cut puts one of each category in both flights
    const bs = [
      o(1, "a", "Rum"), o(2, "b", "Gin"), o(3, "c", "Vodka"), o(4, "d", "Brandy"),
      o(5, "e", "Rum"), o(6, "f", "Gin"), o(7, "g", "Vodka"), o(8, "h", "Brandy"),
    ];
    const fl = cut(bs, 4);
    expect(fl).toHaveLength(2);
    for (const f of fl) expect(new Set(f.map((b) => b.category)).size).toBe(2);
    expect(idsOf(cut(bs, 4))).toEqual(idsOf(fl));
  });
});

describe("cutIntoFlights grouping", () => {
  it("keeps proof neighbours together", () => {
    const bs = [90, 120, 91, 121, 92, 122, 93, 123].map((p, i) => bottle(i + 1, p));
    const got = cut(bs, 4).map((f) => f.map((b) => b.proof).sort());
    expect(got.sort((a, b) => (a[0] as number) - (b[0] as number))).toEqual([
      [90, 91, 92, 93],
      [120, 121, 122, 123],
    ]);
  });

  it("a strong theme crosses a proof gap", () => {
    const mk = (brand: number) => {
      const bs = [
        bottle(1, 100, { name: "A", brand: "X" }),
        bottle(2, 108, { name: "Z", brand: "X" }),
        ...flat100(14, 10),
      ];
      const fl = cut(bs, 4, { ...S, brand });
      return fl.some((f) => f.some((b) => b.id === 1) && f.some((b) => b.id === 2));
    };
    expect(mk(10)).toBe(true);
    expect(mk(0)).toBe(false);
  });

  it("keeps two copies of one expression apart when it can", () => {
    const bs = flat100(8).map((b) => (b.id <= 2 ? { ...b, expressionKey: "e" } : b));
    const fl = idsOf(cut(bs, 4));
    expect(fl.some((f) => f.includes(1) && f.includes(2))).toBe(false);
  });

  it("realms keep types apart", () => {
    const ryes = [1, 2, 3, 4].map((i) => bottle(i, 100, { spiritGroup: "rye", category: "Rye" }));
    const fl = idsOf(cut([...ryes, ...flat100(4, 5)], 4));
    expect(fl.sort()).toEqual([[1, 2, 3, 4], [5, 6, 7, 8]]);
  });

  it("small realms go to leftovers and nothing is lost", () => {
    const malts = [5, 6].map((i) => bottle(i, 100, { spiritGroup: "malt", category: "Malt" }));
    const fl = cut([...flat100(4), ...malts], 4);
    const ids = fl.flat().map((b) => b.id).sort();
    expect(ids).toEqual([1, 2, 3, 4, 5, 6]);
    expect(fl.every((f) => f.length <= 6)).toBe(true);
  });

  it("differently-categorised 'other' spirits do not share a flight by accident", () => {
    const o = (id: number, category: string) => bottle(id, 100, { spiritGroup: "other", category });
    const fl = cut([o(1, "Rum"), o(2, "Rum"), o(3, "Gin"), o(4, "Gin")], 2);
    expect(idsOf(fl).sort()).toEqual([[1, 2], [3, 4]]);
  });
});

describe("cutIntoFlights invariants", () => {
  const field = Array.from({ length: 67 }, (_, i) =>
    bottle(i + 1, 80 + ((i * 37) % 60), {
      spiritGroup: (["bourbon", "rye", "malt", "other"] as const)[i % 4],
      category: ["Bourbon", "Rye", "Malt", "Rum"][i % 4] as string,
      brand: `br${i % 7}`,
      finished: i % 5 === 0,
    }),
  );

  it("never loses or repeats a bottle", () => {
    for (const size of [2, 3, 4, 5, 6]) {
      const fl = cut(field, size);
      expect(fl.flat().map((b) => b.id).sort((a, b) => a - b)).toEqual(field.map((b) => b.id));
      expect(fl.every((f) => f.length >= 1 && f.length <= 6)).toBe(true);
    }
  });

  it("input order does not matter and input is not mutated", () => {
    const copy = field.slice();
    const a = idsOf(cut(field, 4));
    expect(field).toEqual(copy);
    expect(field.map((b) => b.id)).toEqual(copy.map((b) => b.id));
    const shuffled = field.map((_, i) => field[(i * 29 + 5) % field.length] as SmartBottle);
    expect(new Set(shuffled.map((b) => b.id)).size).toBe(field.length);
    const b = idsOf(cut(shuffled, 4));
    expect(b).toEqual(a);
  });

  it("works without proof leading", () => {
    const fl = cut(field, 4, S, false);
    expect(fl.flat()).toHaveLength(field.length);
  });
});

describe("cutIntoFlights identical expressions", () => {
  it("leaves one of two identical bottles out of the cut flight they would share", () => {
    const twin = { expressionKey: "twin" };
    const bs = [
      bottle(1, 80, twin),
      bottle(2, 80, twin),
      ...[100, 101, 102, 103, 104, 105, 106].map((p, i) => bottle(3 + i, p)),
    ];
    const fl = idsOf(cut(bs, 4));
    expect(fl.find((f) => f.includes(1))).not.toContain(2);
  });

  it("does not leave both identical bottles out together", () => {
    // 11 bottles, 3 left out; without the term the cheapest left-outs include both copies (bottles 2 and 4).
    const proofs = [110, 80, 115, 85, 80, 90, 85, 105, 115, 115, 105];
    const bs = proofs.map((p, i) => bottle(i + 1, p, i === 1 || i === 3 ? { expressionKey: "twin" } : {}));
    const fl = idsOf(cut(bs, 4));
    expect(fl.find((f) => f.includes(2))).not.toContain(4);
  });
});

describe("cutIntoFlights left-outs", () => {
  it("chooses left-outs whose own proof spread is small, not the two extremes", () => {
    const proofs = [95, 95, 105, 105, 85, 85, 100, 80, 90, 110];
    const bs = proofs.map((p, i) => bottle(i + 1, p));
    const fl = cut(bs, 4).map((f) => f.map((b) => b.proof as number).sort((a, b) => a - b));
    fl.sort((a, b) => (a[0] as number) - (b[0] as number));
    expect(fl).toEqual([
      [80, 85, 85, 90, 95],
      [95, 100, 105, 105, 110],
    ]);
  });
});

describe("cutIntoFlights twins do not depend on realm size", () => {
  const twinField = (n: number, twinProofs: [number, number]) => {
    // n bottles 10 proof apart (a swap costs more than the soft +10) with two identical expressions
    const bs = Array.from({ length: n }, (_, i) => bottle(i + 1, 80 + 10 * i));
    bs.forEach((b, i) => {
      if (b.proof === twinProofs[0] || b.proof === twinProofs[1]) bs[i] = { ...b, expressionKey: "twin" };
    });
    return bs;
  };
  const twinIds = (bs: SmartBottle[]) => bs.filter((b) => b.expressionKey === "twin").map((b) => b.id);
  const apart = (bs: SmartBottle[]) => {
    const [a, b] = twinIds(bs) as [number, number];
    return !idsOf(cut(bs, 4)).some((f) => f.includes(a) && f.includes(b));
  };

  it("keeps neighbouring twins apart in 16 bottles (no left-out step)", () => {
    expect(apart(twinField(16, [160, 170]))).toBe(true);
  });
  it("keeps neighbouring twins apart in 17 bottles", () => {
    expect(apart(twinField(17, [160, 170]))).toBe(true);
  });
  it("does not distort eight identical bottles: two flights of 4 in proof order", () => {
    const bs = Array.from({ length: 8 }, (_, i) => bottle(i + 1, 90 + i, { expressionKey: "same" }));
    const fl = cut(bs, 4).map((f) => f.map((b) => b.id).sort((a, b) => a - b));
    fl.sort((a, b) => (a[0] as number) - (b[0] as number));
    expect(fl).toEqual([[1, 2, 3, 4], [5, 6, 7, 8]]);
  });
  it("puts no two of three identical bottles in one flight among 12 bottles", () => {
    const bs = Array.from({ length: 12 }, (_, i) => bottle(i + 1, 90 + i, i < 3 ? { expressionKey: "same" } : {}));
    for (const f of idsOf(cut(bs, 4))) expect(f.filter((id) => id <= 3).length).toBeLessThanOrEqual(1);
  });
});

describe("cutIntoFlights work caps", () => {
  const realm = (n: number, twinEvery: number) =>
    Array.from({ length: n }, (_, i) =>
      bottle(i + 1, 80 + ((i * 37) % 60), {
        brand: `br${i % 9}`,
        expressionKey: twinEvery > 0 && i % twinEvery === 1 ? `t${Math.floor(i / (2 * twinEvery))}` : null,
      }),
    );

  it("220 bottles with about 10% twins at size 6 stay far from a blow-up", () => {
    const bs = realm(220, 10);
    const t0 = performance.now();
    const fl = cut(bs, 6);
    expect(performance.now() - t0).toBeLessThan(4000); // order-of-magnitude guard, about 1 s measured
    expect(fl.flat()).toHaveLength(220);
    for (const f of fl) {
      const keys = f.map((b) => b.expressionKey).filter((k) => k !== null);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it("a realm large enough to hit the swap budget is still deterministic", () => {
    const bs = realm(300, 0);
    const a = idsOf(cut(bs, 4));
    expect(idsOf(cut(bs, 4))).toEqual(a);
    expect(idsOf(cut([...bs].reverse(), 4))).toEqual(a);
    expect(a.flat()).toHaveLength(300);
  });
});
