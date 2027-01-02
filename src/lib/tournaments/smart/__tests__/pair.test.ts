import { describe, expect, it } from "vitest";
import { mashbillCloseness, pairCost } from "../pair";
import { DEFAULT_SMART_SETTINGS } from "../settings";
import type { SmartBottle } from "../types";
import type { Grain, MashbillInput } from "../../types";
import { classifyMashbill } from "@/lib/mashbill-styles/rule";

const recipe = (grains: [string, number][]): MashbillInput => {
  const list = grains.map(([grain, percent]): Grain => ({ grain, percent }));
  return { kind: "recipe", grains: list, name: null, assigned: classifyMashbill({ grains: list, isPartial: false }) };
};
const fourGrain = (): MashbillInput => ({
  kind: "generic",
  style: "Four grain",
  assigned: { family: "four-grain-bourbon", style: null },
});
const blend: MashbillInput = { kind: "blend" };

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
const S = DEFAULT_SMART_SETTINGS;

describe("mashbillCloseness", () => {
  it("is 1 inside the same band", () => {
    expect(mashbillCloseness(recipe([["Corn", 75], ["Rye", 21], ["Malted Barley", 4]]), recipe([["Corn", 74], ["Rye", 22], ["Malted Barley", 4]]))).toBe(1);
  });
  it("is 0.5 one band apart", () => {
    expect(mashbillCloseness(recipe([["Corn", 75], ["Rye", 21], ["Malted Barley", 4]]), recipe([["Corn", 75], ["Rye", 26], ["Malted Barley", 4]]))).toBe(0.5);
  });
  it("is 0 further apart", () => {
    expect(mashbillCloseness(recipe([["Corn", 75], ["Rye", 21], ["Malted Barley", 4]]), recipe([["Corn", 60], ["Rye", 36], ["Malted Barley", 4]]))).toBe(0);
  });
  it("is 0 across classes", () => {
    expect(mashbillCloseness(recipe([["Corn", 100]]), recipe([["Corn", 75], ["Rye", 21], ["Malted Barley", 4]]))).toBe(0);
  });
  it("is 0 when either is null", () => {
    expect(mashbillCloseness(null, recipe([["Corn", 75], ["Rye", 21], ["Malted Barley", 4]]))).toBe(0);
  });
  it("treats two generic four grain styles as equal", () => {
    expect(mashbillCloseness(fourGrain(), fourGrain())).toBe(1);
  });
  it("treats two blends as equal, a blend and a recipe as apart", () => {
    expect(mashbillCloseness(blend, blend)).toBe(1);
    expect(mashbillCloseness(blend, recipe([["Corn", 75], ["Rye", 21], ["Malted Barley", 4]]))).toBe(0);
  });
});

describe("mashbillCloseness with an unknown share", () => {
  const generic = (style: string, family: "rye-recipe-bourbon" | "wheated-bourbon" = "rye-recipe-bourbon"): MashbillInput => ({
    kind: "generic",
    style,
    assigned: { family, style: style.toLowerCase().replace(" ", "-") as never },
  });
  it("a generic High rye matches a complete recipe in the same rye band", () => {
    expect(mashbillCloseness(generic("High rye"), recipe([["Corn", 60], ["Rye", 30], ["Malted Barley", 10]]))).toBe(1);
    expect(pairCost(bottle({ mashbill: generic("High rye") }), bottle({ id: 2, mashbill: recipe([["Corn", 60], ["Rye", 30], ["Malted Barley", 10]]) }), S, 0)).toBe(-S.mash);
  });
  it("is 0.5 when the known rye bands are one apart", () => {
    expect(mashbillCloseness(generic("High rye"), recipe([["Corn", 55], ["Rye", 35], ["Malted Barley", 10]]))).toBe(0.5);
  });
  it("is still 0 across classes", () => {
    expect(mashbillCloseness(generic("High rye"), recipe([["Corn", 60], ["Wheat", 30], ["Malted Barley", 10]]))).toBe(0);
  });
  it("two generics of one style are equal", () => {
    expect(mashbillCloseness(generic("High rye"), generic("High rye"))).toBe(1);
  });
  it("a four-grain generic (all shares unknown) matches any four-grain recipe of the same class", () => {
    // pinned: with every share unknown nothing is left to compare, so the class match alone gives 1
    expect(mashbillCloseness(fourGrain(), recipe([["Corn", 60], ["Rye", 15], ["Wheat", 15], ["Malted Barley", 10]]))).toBe(1);
  });
});

describe("pairCost", () => {
  it("is the proof gap when nothing is shared", () => {
    expect(pairCost(bottle(), bottle({ id: 2 }), S, 6)).toBe(6);
  });
  it("same brand pulls by 6 (case-insensitive)", () => {
    expect(pairCost(bottle({ brand: "Weller" }), bottle({ id: 2, brand: "weller" }), S, 6)).toBe(0);
  });
  it("blank and Undisclosed distilleries never match", () => {
    const u = bottle({ distilleries: ["Undisclosed Distillery"] });
    expect(pairCost(u, bottle({ id: 2, distilleries: ["Undisclosed Distillery"] }), S, 6)).toBe(6);
    expect(pairCost(bottle({ distilleries: [""] }), bottle({ id: 2, distilleries: [""] }), S, 6)).toBe(6);
  });
  it("matching distilleries pull by dist", () => {
    expect(pairCost(bottle({ distilleries: ["Buffalo Trace"] }), bottle({ id: 2, distilleries: ["buffalo trace"] }), S, 6)).toBe(3);
  });
  it("finish pulls once", () => {
    const a = bottle({ finishTokens: ["sherry", "port"] });
    const c = bottle({ id: 2, finishTokens: ["sherry", "port"] });
    expect(pairCost(a, c, S, 6)).toBe(3);
  });
  it("ages within 2 years pull, 3 years do not", () => {
    expect(pairCost(bottle({ trueAge: 8 }), bottle({ id: 2, trueAge: 10 }), S, 6)).toBe(4);
    expect(pairCost(bottle({ trueAge: 8 }), bottle({ id: 2, trueAge: 11 }), S, 6)).toBe(6);
  });
  it("age needs both", () => {
    expect(pairCost(bottle({ trueAge: 8 }), bottle({ id: 2 }), S, 6)).toBe(6);
  });
  it("price: equal MSRPs subtract price; 40 vs 400 subtracts 0; one null subtracts 0", () => {
    expect(pairCost(bottle({ msrp: 40 }), bottle({ id: 2, msrp: 40 }), S, 6)).toBe(5);
    expect(pairCost(bottle({ msrp: 40 }), bottle({ id: 2, msrp: 400 }), S, 6)).toBe(6);
    expect(pairCost(bottle({ msrp: 40 }), bottle({ id: 2 }), S, 6)).toBe(6);
  });
  it("bonded pair pulls by bond", () => {
    expect(pairCost(bottle({ bonded: true }), bottle({ id: 2, bonded: true }), S, 6)).toBe(3);
  });
  it("mashbill pulls by mash times closeness", () => {
    const m = recipe([["Corn", 75], ["Rye", 21], ["Malted Barley", 4]]);
    expect(pairCost(bottle({ mashbill: m }), bottle({ id: 2, mashbill: m }), S, 6)).toBe(1);
  });
  it("identical expressions repel", () => {
    expect(pairCost(bottle({ expressionKey: "x" }), bottle({ id: 2, expressionKey: "x" }), S, 0)).toBe(10);
  });
  it("a null proof gap adds 0", () => {
    expect(pairCost(bottle(), bottle({ id: 2 }), S, null)).toBe(0);
  });
  it("a pull of 0 turns the trait off", () => {
    expect(pairCost(bottle({ brand: "W" }), bottle({ id: 2, brand: "W" }), { ...S, brand: 0 }, 6)).toBe(6);
  });
  it("is symmetric", () => {
    const a = bottle({ brand: "W", trueAge: 8, msrp: 30, finishTokens: ["port"], bonded: true, distilleries: ["X"] });
    const c = bottle({ id: 2, brand: "w", trueAge: 9, msrp: 45, finishTokens: ["port", "rum"], distilleries: ["x"] });
    expect(pairCost(a, c, S, 4)).toBe(pairCost(c, a, S, 4));
  });
});
