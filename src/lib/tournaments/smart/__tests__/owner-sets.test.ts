// Measured on the engine with default settings and size 4 (2026-12-31), then pinned:
//   45-set: bottlesToMove 19 (of 45); 11 flights, every known-proof flight 4 or 5 bottles;
//           3 known-proof flights mix spirit groups; the 8 single malts with a proof sit in 3 flights.
//   40-set: shared pairs 28 of the owner's 57 (49.1%), bottlesToMove 14; 10 flights of 4;
//           the two Angel's Envy copies are apart.
// Bars: bottlesToMove at the measured value, shared pairs at the measured share minus 2 points.
import { describe, expect, it } from "vitest";
import { smartGroup } from "../group";
import { realmKeys } from "../realm";
import { DEFAULT_SMART_SETTINGS } from "../settings";
import type { SmartBottle } from "../types";
import { OWNER_40 } from "./fixtures/owner-40";
import { OWNER_45 } from "./fixtures/owner-45";
import { bottlesToMove, sharedPairs } from "./measure";

const OWNER_FLIGHTS_45: number[][] = [
  [36, 37, 34, 39],
  [33, 45, 35, 40, 38],
  [17, 20, 15, 23],
  [2, 1, 42, 14],
  [3, 6, 30, 8],
  [12, 5, 7, 25],
  [10, 11, 13, 31],
  [29, 32, 27, 26],
  [44, 16, 18, 43],
  [21, 24, 22, 19],
  [9, 41, 4, 28],
];
// Bottle 28 is not in the owner's 40-set flights, so it is left out of the comparison.
const OWNER_FLIGHTS_40: number[][] = [
  [1, 19, 24, 27],
  [13, 11, 8, 7],
  [10, 12, 14, 9],
  [22, 20, 23],
  [15, 16, 17, 18],
  [21, 25, 26, 30],
  [3, 4, 5, 6],
  [35, 31, 29, 2],
  [39, 40, 37, 38],
  [36, 34, 32, 33],
];

/** Each brand's recorded proofs, keyed by lowercase brand, as the product passes them for the estimate. */
function siblings(bs: readonly SmartBottle[]): Map<string, number[]> {
  const m = new Map<string, number[]>();
  for (const b of bs) {
    if (!b.brand || b.proof === null || b.proof < 60) continue;
    const k = b.brand.toLowerCase();
    m.set(k, [...(m.get(k) ?? []), b.proof]);
  }
  return m;
}
const S = DEFAULT_SMART_SETTINGS;
const run = (bs: readonly SmartBottle[]) => smartGroup(bs, 4, S, siblings(bs));

describe.each([
  ["45-set", OWNER_45, OWNER_FLIGHTS_45],
  ["40-set", OWNER_40, OWNER_FLIGHTS_40],
] as const)("owner's %s", (_label, bottles, owners) => {
  const r = run(bottles);
  const known = r.flights.filter((f) =>
    f.ids.some((id) => r.proofs.get(id)?.value != null),
  );
  const byId = new Map(bottles.map((b) => [b.id, b]));
  const pv = (id: number) => r.proofs.get(id)?.value as number;

  it("puts every bottle in exactly one flight", () => {
    expect(r.flights.flatMap((f) => f.ids).sort((a, b) => a - b)).toEqual(
      bottles.map((b) => b.id),
    );
  });

  it("gives every known-proof flight 4 or 5 bottles", () => {
    for (const f of known) expect([4, 5]).toContain(f.ids.length);
  });

  it("keeps each bottle within 20 proof of its nearest flight-mate unless its realm is under 5 bottles", () => {
    const keys = realmKeys(bottles, S);
    // Identical expressions can never share a flight, so a realm counts distinct expressions:
    // the 40-set's finished realm is 5 bottles but only 4 expressions (the two Angel's Envy copies).
    const seen = new Map<string, Set<string>>();
    for (const bt of bottles) {
      const k = keys.get(bt.id) as string;
      seen.set(
        k,
        (seen.get(k) ?? new Set()).add(bt.expressionKey ?? `#${bt.id}`),
      );
    }
    const realmSize = new Map([...seen].map(([k, v]) => [k, v.size]));
    for (const f of known) {
      for (const id of f.ids) {
        if ((realmSize.get(keys.get(id) as string) ?? 0) < 5) continue;
        const gap = Math.min(
          ...f.ids.filter((o) => o !== id).map((o) => Math.abs(pv(id) - pv(o))),
        );
        expect(gap, `bottle ${id} in [${f.ids}]`).toBeLessThanOrEqual(20);
      }
    }
  });

  it("gives the same flights for the input in reverse order", () => {
    expect(run([...bottles].reverse()).flights).toEqual(r.flights);
  });

  if (_label === "45-set") {
    it("moves at most 19 bottles to reach the owner's flights", () => {
      expect(
        bottlesToMove(
          r.flights.map((f) => f.ids),
          owners,
        ),
      ).toBeLessThanOrEqual(19);
    });
    it("mixes spirit groups in at most 3 known-proof flights", () => {
      const mixed = known.filter(
        (f) => new Set(f.ids.map((id) => byId.get(id)?.spiritGroup)).size > 1,
      );
      expect(mixed.length).toBeLessThanOrEqual(3);
    });
    it("keeps the 8 single malts with a proof in at most 3 flights", () => {
      const malts = bottles.filter(
        (b) => b.spiritGroup === "malt" && r.proofs.get(b.id)?.value != null,
      );
      expect(malts).toHaveLength(8);
      const where = new Set(
        known
          .filter((f) => f.ids.some((id) => malts.some((m) => m.id === id)))
          .map((f) => f.ids[0]),
      );
      expect(where.size).toBeLessThanOrEqual(3);
    });
    it("fixes bottle 31 to 100 proof from its name", () => {
      expect(r.proofs.get(31)).toMatchObject({ value: 100, kind: "fixed" });
    });
  } else {
    it("shares at least 47.1% of the owner's pairs", () => {
      const { shared, total } = sharedPairs(
        r.flights.map((f) => f.ids),
        owners,
      );
      expect(total).toBe(57);
      expect(shared / total).toBeGreaterThanOrEqual(28 / 57 - 0.02);
    });
    it("keeps the two identical Angel's Envy bottles apart", () => {
      const of = (id: number) => r.flights.findIndex((f) => f.ids.includes(id));
      expect(of(1)).not.toBe(of(2));
    });
  }
});
