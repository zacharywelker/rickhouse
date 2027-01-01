import { describe, expect, it } from "vitest";
import { affinity, realmKeys } from "../realm";
import { DEFAULT_SMART_SETTINGS } from "../settings";
import type { SmartBottle } from "../types";
import type { MashbillInput } from "../../types";
import type { Assignment } from "@/lib/mashbill-styles/catalog";

const bottle = (o: Partial<SmartBottle> = {}): SmartBottle => ({
  id: 1,
  name: "A",
  spiritGroup: "bourbon",
  category: null,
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
const generic = (assigned: Assignment): MashbillInput => ({ kind: "generic", style: "x", assigned });
const wheat: Assignment = { family: "wheated-bourbon", style: "traditional-wheat" } as Assignment;
const S = DEFAULT_SMART_SETTINGS;
const OFF = { ...S, type: false, fin: false, dgrp: false, mgrp: false };
const keys = (bs: SmartBottle[], s = S) => realmKeys(bs, s);

describe("affinity", () => {
  it("scores pairs and is symmetric", () => {
    const cases: [Parameters<typeof affinity>[0], Parameters<typeof affinity>[0], number][] = [
      ["bourbon", "bourbon", 0],
      ["other", "other", 0],
      ["bourbon", "rye", 2],
      ["bourbon", "malt", 4],
      ["rye", "malt", 4],
      ["other", "malt", 3],
      ["bourbon", "other", 3],
    ];
    for (const [a, b, n] of cases) {
      expect(affinity(a, b)).toBe(n);
      expect(affinity(b, a)).toBe(n);
    }
  });
});

describe("realmKeys", () => {
  it("separates other categories", () => {
    const k = keys([
      bottle({ id: 1, spiritGroup: "other", category: "Scotch" }),
      bottle({ id: 2, spiritGroup: "other", category: "Vodka" }),
      bottle({ id: 3, spiritGroup: "other", category: " scotch " }),
      bottle({ id: 4, spiritGroup: "other", category: null }),
    ]);
    expect(k.get(1)).not.toBe(k.get(2));
    expect(k.get(1)).toBe(k.get(3));
    expect(k.size).toBe(4);
  });
  it("uses group and finished by default", () => {
    const k = keys([
      bottle({ id: 1 }),
      bottle({ id: 2, category: "Tennessee Whiskey" }),
      bottle({ id: 3, spiritGroup: "rye" }),
      bottle({ id: 4, finished: true }),
    ]);
    expect(k.get(1)).toBe(k.get(2));
    expect(k.get(1)).not.toBe(k.get(3));
    expect(k.get(1)).not.toBe(k.get(4));
  });
  it("all switches off gives one empty key", () => {
    const k = keys([bottle({ id: 1 }), bottle({ id: 2, spiritGroup: "rye", finished: true })], OFF);
    expect([...k.values()]).toEqual(["", ""]);
  });
  it("groups by first distillery when dgrp is on", () => {
    const s = { ...OFF, dgrp: true };
    const k = keys(
      [
        bottle({ id: 1, distilleries: ["Buffalo Trace"] }),
        bottle({ id: 2, distilleries: ["buffalo trace", "X"] }),
        bottle({ id: 3, distilleries: ["Heaven Hill"] }),
        bottle({ id: 4 }),
        bottle({ id: 5 }),
      ],
      s,
    );
    expect(k.get(1)).toBe(k.get(2));
    expect(k.get(1)).not.toBe(k.get(3));
    expect(k.get(4)).toBe(k.get(5));
    expect(k.get(4)).not.toBe(k.get(1));
  });
  it("mashbill realm adds the style only with 3 or more bottles", () => {
    const s = { ...OFF, mgrp: true };
    const w = (id: number) => bottle({ id, mashbill: generic(wheat) });
    const three = keys([w(1), w(2), w(3)], s);
    expect(three.get(1)).toBe("wheated-bourbon/traditional-wheat");
    const two = keys([w(1), w(2)], s);
    expect(two.get(1)).toBe("wheated-bourbon");
    const unk = keys(
      [1, 2].map((id) => bottle({ id, mashbill: generic({ family: "unknown", style: null }) })),
      s,
    );
    expect(unk.get(1)).toBe("unknown");
    expect(unk.get(2)).toBe("unknown");
  });
  it("blend and null mashbill get their own realms", () => {
    const s = { ...OFF, mgrp: true };
    const k = keys([bottle({ id: 1, mashbill: { kind: "blend" } }), bottle({ id: 2 })], s);
    expect(k.get(1)).toBe("blend");
    expect(k.get(2)).toBe("none");
  });
});
