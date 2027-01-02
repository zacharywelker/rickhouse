import { describe, expect, it } from "vitest";
import { smartGroup } from "../group";
import { DEFAULT_SMART_SETTINGS } from "../settings";
import type { SmartBottle, SpiritGroup } from "../types";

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
const run = (bs: SmartBottle[], size = 4) => smartGroup(bs, size, S);
const sizes = (bs: SmartBottle[], size = 4) => run(bs, size).flights.map((f) => f.ids.length);

describe("smartGroup", () => {
  it("handles tiny fields", () => {
    expect(run([]).flights).toEqual([]);
    expect(run([bottle(1, 100)]).flights).toEqual([{ ids: [1] }]);
    expect(sizes([1, 2, 3].map((i) => bottle(i, 100)), 6)).toEqual([3]);
  });

  it.each([1, 7, 2.5, Number.NaN])("rejects size %s", (size) => {
    expect(() => smartGroup([], size, S)).toThrow(RangeError);
  });

  it("cuts all-unknown and all-same-proof fields evenly", () => {
    expect(sizes(Array.from({ length: 8 }, (_, i) => bottle(i + 1, null)))).toEqual([4, 4]);
    expect(sizes(Array.from({ length: 10 }, (_, i) => bottle(i + 1, 100)))).toEqual([5, 5]);
  });

  it("copes with eight copies of one expression", () => {
    const bs = Array.from({ length: 8 }, (_, i) => bottle(i + 1, 100, { expressionKey: "x" }));
    expect(sizes(bs)).toEqual([4, 4]);
  });

  it("splits a copy pair in a mixed field", () => {
    const bs = [
      ...Array.from({ length: 6 }, (_, i) => bottle(i + 1, 100 + i)),
      bottle(7, 102, { expressionKey: "x" }),
      bottle(8, 103, { expressionKey: "x" }),
    ];
    const f = run(bs).flights;
    expect(f.some((x) => x.ids.includes(7) && x.ids.includes(8))).toBe(false);
  });

  it("puts unknown-proof flights last", () => {
    const bs = [
      ...Array.from({ length: 8 }, (_, i) => bottle(i + 1, 90 + i * 5)),
      ...Array.from({ length: 4 }, (_, i) => bottle(20 + i, null)),
    ];
    const f = run(bs).flights;
    expect(f).toHaveLength(3);
    expect(f[2]?.ids.sort((a, b) => a - b)).toEqual([20, 21, 22, 23]);
  });

  it("seats fewer than 3 unknown in known flights", () => {
    const bs = [
      ...Array.from({ length: 8 }, (_, i) => bottle(i + 1, 90 + i * 5)),
      bottle(20, null),
      bottle(21, null),
    ];
    expect(sizes(bs)).toEqual([5, 5]);
  });

  describe("a few unknown-proof bottles never form a flight of 1 or 2", () => {
    const known = (n: number) => Array.from({ length: n }, (_, i) => bottle(i + 1, 90 + i));
    const unk = (n: number) => Array.from({ length: n }, (_, i) => bottle(100 + i, null));
    const sz = (k: number, u: number, size: number) => sizes([...known(k), ...unk(u)], size).sort((a, b) => b - a);
    it.each([
      [6, 1, 6, [4, 3]],
      [5, 1, 4, [3, 3]],
      [12, 1, 6, [5, 4, 4]],
      // 9+2@4: one seated, the last pooled with both flights (three flights of 4,4,3)
      [9, 2, 4, [4, 4, 3]],
      [18, 1, 6, [5, 5, 5, 4]],
    ])("%i known + %i unknown at size %i", (k, u, size, want) => {
      expect(sz(k, u, size)).toEqual(want);
    });
    it("keeps every bottle once and puts the pooled flight among the known ones", () => {
      const { flights } = run([...known(6), ...unk(1)], 6);
      expect(flights.flatMap((f) => f.ids).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 100]);
    });
    it("leaves all-unknown fields alone", () => {
      expect(sz(0, 8, 4)).toEqual([4, 4]);
    });
    it("pools only the last realm's flights, leaving other realms untouched", () => {
      const mk = (start: number, spiritGroup: SpiritGroup, category: string) =>
        Array.from({ length: 6 }, (_, i) => bottle(start + i, 90 + i, { spiritGroup, category }));
      const bs = [...mk(1, "bourbon", "Bourbon"), ...mk(11, "rye", "Rye"), ...mk(21, "malt", "Malt"), bottle(100, null)];
      const { flights } = run(bs, 6);
      const idsF = flights.map((f) => f.ids.slice().sort((a, b) => a - b));
      // whichever realm is last is pooled (4,3); the other two stay whole
      const whole = [[1, 2, 3, 4, 5, 6], [11, 12, 13, 14, 15, 16], [21, 22, 23, 24, 25, 26]];
      expect(whole.filter((w) => idsF.some((f) => f.join() === w.join()))).toHaveLength(2);
      expect(idsF.map((f) => f.length).sort((a, b) => b - a)).toEqual([6, 6, 4, 3]);
      expect(flights.flatMap((f) => f.ids).sort((a, b) => a - b)).toEqual([...bs.map((b) => b.id)].sort((a, b) => a - b));
      expect(flights).toHaveLength(4);
    });
    it("sends a pooled flight of unknowns only after every known flight (size 2)", () => {
      const rye = (id: number, proof: number) => bottle(id, proof, { name: `B${id}`, spiritGroup: "rye", category: "Rye" });
      const rum = (id: number) => bottle(id, null, { name: `B${id}`, spiritGroup: "other", category: "Rum" });
      const bs = [rye(1, 88), rye(2, 88), rye(3, 90.5), rye(4, 89.5), rye(5, 88), rum(10), rum(11)];
      const { flights } = smartGroup(bs, 2, { ...S, mgrp: true });
      expect(flights.flatMap((f) => f.ids).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 10, 11]);
      expect(flights[flights.length - 1]?.ids.sort((a, b) => a - b)).toEqual([10, 11]);
    });
    it("keeps a group of exactly 3 unknown as its own flight at size 6", () => {
      expect(sz(6, 3, 6)).toEqual([6, 3]);
    });
  });

  it("cuts estimated proofs as known", () => {
    const bs = [
      ...[115, 118, 120, 125].map((p, i) => bottle(i + 1, p)),
      ...[90, 92, 94, 96].map((p, i) => bottle(10 + i, p)),
      bottle(20, null, { name: "Foo Cask Strength" }),
      bottle(21, 121),
      bottle(22, 91),
      bottle(23, 93),
    ];
    const { flights, proofs } = run(bs);
    expect(proofs.get(20)?.kind).toBe("estimated");
    const f = flights.find((x) => x.ids.includes(20));
    expect(f?.ids.filter((i) => i !== 20).every((i) => [1, 2, 3, 4, 21].includes(i))).toBe(true);
  });

  it("orders flights by proof and bottles inside by proof, unknown last", () => {
    const bs = [bottle(1, 120), bottle(2, 90), bottle(3, 121), bottle(4, 91), bottle(5, 92), bottle(6, 122), bottle(7, 93), bottle(8, 123)];
    const { flights } = run(bs);
    expect(flights.map((f) => f.ids)).toEqual([[2, 4, 5, 7], [1, 3, 6, 8]]);
  });

  it("is deterministic and ignores input order", () => {
    const bs = gen(60);
    const a = run(bs);
    expect(run(bs)).toEqual(a);
    const r = run([...bs].reverse());
    expect(r.flights).toEqual(a.flights);
  });

  it("does not mutate its input", () => {
    const bs = gen(30);
    const copy = structuredClone(bs);
    run(bs);
    expect(bs).toEqual(copy);
  });

  it("regroups 220 bottles in under a second", () => {
    const bs = gen(220);
    const t = performance.now();
    const { flights } = run(bs);
    const ms = performance.now() - t;
    console.info(`smartGroup 220 bottles: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(1000);
    expect(flights.flatMap((f) => f.ids).sort((a, b) => a - b)).toEqual(bs.map((b) => b.id));
    expect(flights.every((f) => f.ids.length >= 1 && f.ids.length <= 6)).toBe(true);
  });
});

function gen(n: number): SmartBottle[] {
  const groups: SpiritGroup[] = ["bourbon", "bourbon", "rye", "malt", "other"];
  return Array.from({ length: n }, (_, i) => {
    const id = i + 1;
    const h = (id * 7919) % 101;
    return bottle(id, h % 4 === 0 ? null : 80 + ((id * 37) % 70), {
      name: `Bottle ${String((id * 31) % 997).padStart(3, "0")} ${id}`,
      spiritGroup: groups[h % groups.length] as SpiritGroup,
      category: h % 5 === 4 ? `Cat${h % 3}` : "Whiskey",
      brand: `brand${h % 20}`,
      distilleries: [`dist${h % 9}`],
      finished: h % 7 === 0,
      finishTokens: h % 7 === 0 ? ["port"] : [],
      trueAge: h % 3 === 0 ? 4 + (h % 10) : null,
      msrp: h % 2 ? 30 + h : null,
    });
  });
}
