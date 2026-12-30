import { describe, expect, it } from "vitest";
import { flightStyleWord } from "../grains";
import { classifyMashbill } from "@/lib/mashbill-styles/rule";
import { UNKNOWN, type Assignment } from "@/lib/mashbill-styles/catalog";
import { autoLabel, isWineFinish } from "../flight-title";
import { autoLabel as viaGrouping } from "../grouping";
import type { Entrant, MashbillInput } from "../types";

const HIGH_RYE: Assignment = { family: "rye-recipe-bourbon", style: "high-rye" };
const TRADITIONAL_RYE: Assignment = { family: "rye-recipe-bourbon", style: "traditional-rye" };
const WHEATED: Assignment = { family: "wheated-bourbon", style: null };
const generic = (style: string, assigned: Assignment): MashbillInput => ({ kind: "generic", style, assigned });
const recipe = (grains: [string, number][], name: string | null = null, partial = false): MashbillInput => {
  const list = grains.map(([grain, percent]) => ({ grain, percent }));
  return { kind: "recipe", name, grains: list, ...(partial ? { partial: true } : {}), assigned: classifyMashbill({ grains: list, isPartial: partial }) };
};
/** The same mashbill with no style known, as a recipe whose style is Unknown. */
const unknown = (mashbill: MashbillInput): MashbillInput => (mashbill.kind === "blend" ? mashbill : { ...mashbill, assigned: UNKNOWN });
/** A bourbon-style recipe with `rye` points of rye, 10 of barley, the rest corn. */
const ryeShare = (rye: number): MashbillInput => recipe([["Corn", 90 - rye], ["Rye", rye], ["Malted Barley", 10]]);
const e = (id: number, over: Partial<Entrant> = {}): Entrant => ({
  id, name: `b${id}`, proof: null, mashbill: null, distilleries: [], ageYears: null, finishes: [], category: null, ...over,
});
const two = (over: Partial<Entrant>, over2: Partial<Entrant> = over) => [e(1, over), e(2, over2)];

describe("isWineFinish", () => {
  it("knows the wine-based finishes and not the rest", () => {
    for (const f of ["Port cask", "Oloroso Sherry", "PX", "Pedro Ximenez", "Fino", "Amontillado", "Cream sherry", "Madeira", "Marsala", "Sauternes", "Tokaji", "Vermouth", "Red wine", "Cabernet Sauvignon", "Merlot", "Pinot Noir", "Zinfandel", "Syrah", "Shiraz", "Malbec", "Bordeaux", "Burgundy", "Champagne", "Moscatel", "Muscat", "Tokay", "Prosecco", "Cava", "Sangiovese", "Tempranillo", "Barolo", "Amarone", "Tawny Port"]) {
      expect(isWineFinish(f), f).toBe(true);
    }
    for (const f of ["Rum cask", "Maple syrup", "Toasted oak", "Cognac", "Portugal oak", "Portable oak", "Cream", "Cream soda", "Portugal"]) expect(isWineFinish(f), f).toBe(false);
  });
});

describe("flightStyleWord", () => {
  const word = (mashbills: (MashbillInput | null)[], category: string | null = "Bourbon") => flightStyleWord(mashbills, category);
  const rye95 = recipe([["Rye", 95], ["Malted Barley", 5]]);

  it("gives nothing when any mashbill is missing, a blend or Unknown", () => {
    expect(word([null, ryeShare(30)])).toBeNull();
    expect(word([{ kind: "blend" }, ryeShare(30)])).toBeNull();
    expect(word([unknown(ryeShare(30)), ryeShare(30)])).toBeNull();
    expect(word([])).toBeNull();
  });
  it("does not treat two Unknown mashbills as sharing a style", () => {
    expect(word([unknown(ryeShare(30)), unknown(ryeShare(30))])).toBeNull();
  });
  it("names a shared style, or else the family for wheated, four grain and uncommon grain", () => {
    expect(word([ryeShare(30), ryeShare(35)])).toBe("High rye");
    expect(word([recipe([["Corn", 70], ["Wheat", 16], ["Malted Barley", 14]]), recipe([["Corn", 51], ["Wheat", 45], ["Malted Barley", 4]])])).toBe("Wheated");
    expect(word([recipe([["Corn", 70], ["Rye", 10], ["Wheat", 10], ["Malted Barley", 10]])])).toBe("Four grain");
    expect(word([recipe([["Corn", 70], ["Oats", 20], ["Malted Barley", 10]])])).toBe("Uncommon grain");
  });
  it("says nothing for families without a word of their own", () => {
    expect(word([recipe([["Corn", 100]])])).toBeNull();
    expect(word([recipe([["Malted Barley", 100]])])).toBeNull();
    expect(word([ryeShare(30), ryeShare(10)])).toBeNull();
  });
  it("spells Rye Whiskey styles by whether the category already says rye", () => {
    const barely = recipe([["Rye", 51], ["Corn", 39], ["Malted Barley", 10]]);
    const standard = recipe([["Rye", 70], ["Corn", 20], ["Malted Barley", 10]]);
    expect(word([barely], "Rye")).toBe("Barely legal");
    expect(word([standard], "Rye Whiskey")).toBe("Standard");
    expect(word([rye95], "Rye")).toBe("High-rye");
    expect(word([barely], null)).toBe("Barely legal rye");
    expect(word([standard], "Bourbon")).toBe("Standard rye");
    expect(word([rye95], null)).toBe("High-rye whiskey");
  });
  it("gives a Rye-recipe Bourbon style nothing in a rye category", () => {
    expect(word([ryeShare(30)], "Rye")).toBeNull();
    expect(word([generic("High Rye", HIGH_RYE)], "Straight Rye Whiskey")).toBeNull();
    expect(word([generic("Wheated", WHEATED)], "Rye")).toBe("Wheated");
  });
});

describe("autoLabel", () => {
  it("does not call malt or corn whiskeys Low rye", () => {
    const malt = recipe([["Malted Barley", 100]]);
    expect(autoLabel(two({ category: "Scotch", mashbill: malt }))).toBe("Scotches");
    expect(autoLabel(two({ category: "Single Malt", mashbill: malt }))).toBe("Single malts");
    expect(autoLabel(two({ category: "Corn Whiskey", mashbill: recipe([["Corn", 100]]) }))).toBe("Corn whiskeys");
  });
  it("is exported through grouping too", () => {
    expect(viaGrouping).toBe(autoLabel);
  });

  it("names bourbons and ryes by category", () => {
    expect(autoLabel(two({ category: "Bourbon" }))).toBe("Bourbons");
    expect(autoLabel(two({ category: "Rye" }))).toBe("Ryes");
    expect(autoLabel(two({ category: "Single Malt" }))).toBe("Single malts");
    expect(autoLabel(two({ category: "Irish Whiskey" }))).toBe("Irish whiskeys");
    expect(autoLabel(two({ category: "Bourbon" }, { category: "bourbon" }))).toBe("Bourbons");
  });

  const pair = (category: string, a: MashbillInput, b: MashbillInput = a) => autoLabel([e(1, { category, mashbill: a }), e(2, { category, mashbill: b })]);
  const wheated = (corn: number, wheat: number, barley: number) => recipe([["Corn", corn], ["Wheat", wheat], ["Malted Barley", barley]]);

  it.each<[string, MashbillInput, MashbillInput, string, string]>([
    ["72/18/10", recipe([["Corn", 72], ["Rye", 18], ["Malted Barley", 10]]), recipe([["Corn", 72], ["Rye", 18], ["Malted Barley", 10]]), "Bourbon", "Medium rye bourbons"],
    ["75/10/15 and 78/10/12", recipe([["Corn", 75], ["Rye", 10], ["Malted Barley", 15]]), recipe([["Corn", 78], ["Rye", 10], ["Malted Barley", 12]]), "Bourbon", "Traditional rye bourbons"],
    ["78/10/12 and 60/35/5", recipe([["Corn", 78], ["Rye", 10], ["Malted Barley", 12]]), recipe([["Corn", 60], ["Rye", 35], ["Malted Barley", 5]]), "Bourbon", "Bourbons"],
    ["70/16/14 and 51/45/4 wheated", wheated(70, 16, 14), wheated(51, 45, 4), "Bourbon", "Wheated bourbons"],
    ["70/16/14 wheated, both", wheated(70, 16, 14), wheated(70, 16, 14), "Bourbon", "Traditional wheat bourbons"],
    ["four grain", recipe([["Corn", 70], ["Rye", 10], ["Wheat", 10], ["Malted Barley", 10]]), recipe([["Corn", 70], ["Rye", 10], ["Wheat", 10], ["Malted Barley", 10]]), "Bourbon", "Four grain bourbons"],
    ["95/5 rye", recipe([["Rye", 95], ["Malted Barley", 5]]), recipe([["Rye", 95], ["Malted Barley", 5]]), "Rye", "High-rye ryes"],
    ["51/39/10 rye", recipe([["Rye", 51], ["Corn", 39], ["Malted Barley", 10]]), recipe([["Rye", 51], ["Corn", 39], ["Malted Barley", 10]]), "Rye", "Barely legal ryes"],
    ["generic High Rye", generic("High Rye", HIGH_RYE), generic("High Rye", HIGH_RYE), "Rye", "Ryes"],
    ["100% malt", recipe([["Malted Barley", 100]]), recipe([["Malted Barley", 100]]), "American Single Malt", "American single malts"],
  ])("titles a pair: %s in %s", (_label, a, b, category, title) => {
    expect(pair(category, a, b)).toBe(title);
  });

  it("names a rye whiskey in mixed categories", () => {
    const rye95 = recipe([["Rye", 95], ["Malted Barley", 5]]);
    expect(autoLabel([e(1, { category: "Bourbon", mashbill: rye95 }), e(2, { category: "Rye", mashbill: rye95 })])).toBe("High-rye whiskey");
  });

  it("names rye whiskeys by the shared category", () => {
    const rye95 = recipe([["Rye", 95], ["Malted Barley", 5]]);
    const standard = recipe([["Rye", 70], ["Corn", 20], ["Malted Barley", 10]]);
    expect(pair("American Whiskey", rye95)).toBe("High-rye american whiskeys");
    expect(pair("American Whiskey", standard)).toBe("Standard rye american whiskeys");
    expect(pair("Rye", standard)).toBe("Standard ryes");
  });

  it("gives an Unknown mashbill or several mashbills no style word", () => {
    expect(autoLabel([e(1, { category: "Bourbon", mashbill: unknown(ryeShare(30)) }), e(2, { category: "Bourbon", mashbill: ryeShare(30) })])).toBe("Bourbons");
    expect(autoLabel(two({ category: "Bourbon", mashbill: { kind: "blend" } }))).toBe("Bourbons");
  });

  it("qualifies by the stored style: rye 14 and 15, 27 and 28", () => {
    const at = (rye: number) => pair("Bourbon", ryeShare(rye));
    expect(at(8)).toBe("Traditional rye bourbons");
    expect(at(14)).toBe("Traditional rye bourbons");
    expect(at(15)).toBe("Medium rye bourbons");
    expect(at(27)).toBe("Medium rye bourbons");
    expect(at(28)).toBe("High rye bourbons");
  });

  it("names the flight by a hand pick, not the grains", () => {
    const picked = { ...recipe([["Corn", 78], ["Rye", 10], ["Malted Barley", 12]]), assigned: HIGH_RYE };
    expect(pair("Bourbon", picked)).toBe("High rye bourbons");
  });

  it("treats a partial recipe as unknown and blocks the shared style", () => {
    const partial = recipe([["Corn", 75]], null, true);
    expect(pair("Bourbon", partial)).toBe("Bourbons");
    expect(autoLabel([e(1, { category: "Bourbon", mashbill: generic("Low Rye", TRADITIONAL_RYE) }), e(2, { category: "Bourbon", mashbill: partial })])).toBe("Bourbons");
  });

  it("leaves a generic style unaffected by the completeness rule", () => {
    expect(pair("Bourbon", generic("Low Rye", TRADITIONAL_RYE))).toBe("Traditional rye bourbons");
  });

  it("drops rye-recipe styles in a rye category but keeps Wheated and finishes", () => {
    const high = generic("High Rye", HIGH_RYE);
    expect(pair("Rye", high)).toBe("Ryes");
    expect(pair("Rye Whiskey", generic("Low Rye", TRADITIONAL_RYE))).toBe("Rye whiskeys");
    expect(autoLabel(two({ category: "Rye", mashbill: high, finishes: ["Port"] }))).toBe("Wine-finished ryes");
    expect(pair("Rye", generic("Wheated", WHEATED))).toBe("Wheated ryes");
  });

  it("needs every bottle in the same style", () => {
    expect(autoLabel([e(1, { category: "Bourbon", mashbill: ryeShare(30) }), e(2, { category: "Bourbon", mashbill: ryeShare(10) })])).toBe("Bourbons");
    expect(autoLabel([e(1, { category: "Bourbon", mashbill: ryeShare(30) }), e(2, { category: "Bourbon" })])).toBe("Bourbons");
  });

  it("names wheated bourbons, from a recipe or a generic style", () => {
    const wheat = wheated(70, 18, 12);
    expect(pair("Bourbon", wheat)).toBe("Medium wheat bourbons");
    expect(pair("Bourbon", generic("Wheated", WHEATED))).toBe("Wheated bourbons");
    expect(pair("Bourbon", generic("High Rye", HIGH_RYE))).toBe("High rye bourbons");
    expect(pair("Bourbon", generic("Low Rye", TRADITIONAL_RYE))).toBe("Traditional rye bourbons");
    expect(pair("Bourbon", wheat, generic("Wheated", WHEATED))).toBe("Wheated bourbons");
  });

  it("notes a wine finish, else Finished, else nothing", () => {
    expect(autoLabel(two({ category: "Rye", finishes: ["Port cask"] }))).toBe("Wine-finished ryes");
    expect(autoLabel([e(1, { category: "Bourbon", finishes: ["Rum cask", "Sherry"] }), e(2, { category: "Bourbon", finishes: ["Madeira"] })])).toBe("Wine-finished bourbons");
    expect(autoLabel([e(1, { category: "Bourbon", finishes: ["Port"] }), e(2, { category: "Bourbon", finishes: ["Rum cask"] })])).toBe("Finished bourbons");
    expect(autoLabel(two({ category: "Bourbon", finishes: ["Rum cask"] }))).toBe("Finished bourbons");
    expect(autoLabel([e(1, { category: "Bourbon", finishes: ["Port"] }), e(2, { category: "Bourbon" })])).toBe("Bourbons");
  });

  it("combines mashbill and finish", () => {
    expect(autoLabel(two({ category: "Bourbon", mashbill: generic("High Rye", HIGH_RYE), finishes: ["Port"] }))).toBe("High rye, wine-finished bourbons");
    expect(autoLabel(two({ category: "Bourbon", mashbill: generic("Wheated", WHEATED), finishes: ["Rum cask"] }))).toBe("Wheated, finished bourbons");
  });

  it("puts a shared distillery in front", () => {
    const bt = { category: "Bourbon", mashbill: generic("High Rye", HIGH_RYE), distilleries: ["Buffalo Trace"] };
    expect(autoLabel(two(bt))).toBe("Buffalo Trace · High rye bourbons");
    expect(autoLabel(two({ category: "Bourbon", distilleries: ["Buffalo Trace"] }, { category: "Bourbon", distilleries: ["buffalo trace"] }))).toBe("Buffalo Trace · Bourbons");
    expect(autoLabel(two({ category: "Bourbon", distilleries: ["A", "B"] }, { category: "Bourbon", distilleries: ["C", "D"] }))).toBe("Blend · Bourbons");
    expect(autoLabel(two({ category: "Bourbon", distilleries: ["X"] }, { category: "Bourbon", distilleries: ["Y"] }))).toBe("Bourbons");
  });

  it("falls back without a shared category: qualifiers, distillery, mashbill name, Mixed", () => {
    const high = generic("High Rye", HIGH_RYE);
    expect(autoLabel([e(1, { category: "Bourbon", mashbill: high }), e(2, { category: "Rye", mashbill: high })])).toBe("High rye");
    expect(autoLabel([e(1, { category: "Bourbon", distilleries: ["MGP"] }), e(2, { category: "Rye", distilleries: ["MGP"] })])).toBe("MGP");
    expect(autoLabel([e(1, { category: "Bourbon", distilleries: ["MGP"], mashbill: high }), e(2, { category: "Rye", distilleries: ["MGP"], mashbill: high })])).toBe("MGP · High rye");
    // Corn 40, Rye 30, Barley 30 is a complete recipe in the Other family, which has no title word.
    const mid = (name: string | null) => recipe([["Corn", 40], ["Rye", 30], ["Malted Barley", 30]], name);
    expect(autoLabel(two({ mashbill: mid(null), distilleries: ["MGP"] }))).toBe("MGP · 40/30/30");
    expect(autoLabel(two({ mashbill: mid("Secret Mash") }))).toBe("Secret Mash");
    expect(autoLabel(two({ mashbill: recipe([["Rye", 95], ["Malted Barley", 5]]) }))).toBe("High-rye whiskey");
    expect(autoLabel([e(1, { category: "Bourbon" }), e(2, { category: "Rye" })])).toBe("Mixed");
  });

  it("does not say a distillery twice when the mashbill name has it", () => {
    const bt = recipe([["Corn", 40], ["Rye", 30], ["Malted Barley", 30]], "Buffalo Trace High Rye");
    expect(autoLabel(two({ mashbill: bt, distilleries: ["Buffalo Trace"] }))).toBe("Buffalo Trace High Rye");
  });

  it("names a lone bottle (a bye) in the singular from its own facts", () => {
    expect(autoLabel([e(1, { category: "Bourbon", mashbill: ryeShare(30), finishes: ["Port"] })])).toBe("High rye, wine-finished bourbon");
    expect(autoLabel([e(1, { category: "Rye", distilleries: ["MGP"] })])).toBe("MGP · Rye");
    expect(autoLabel([e(1)])).toBe("Mixed");
  });

  it("copes with unknown data and an empty flight", () => {
    expect(autoLabel(two({}))).toBe("Mixed");
    expect(autoLabel(two({ distilleries: ["  "], finishes: ["  "], category: "  " }))).toBe("Mixed");
    expect(autoLabel([])).toBeNull();
  });
});
