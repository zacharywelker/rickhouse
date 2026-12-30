import { describe, expect, it } from "vitest";
import { grainFamily, mashbillDisplay, mashbillKey } from "../grains";
import { sortEntrants } from "../keys";
import type { Entrant, Grain, MashbillInput } from "../types";
import { classifyMashbill } from "@/lib/mashbill-styles/rule";
import { UNKNOWN, type Assignment } from "@/lib/mashbill-styles/catalog";

type Recipe = Extract<MashbillInput, { kind: "recipe" }>;
const recipe = (grains: [string, number][], name: string | null = null, partial = false): Recipe => {
  const list = grains.map(([grain, percent]): Grain => ({ grain, percent }));
  return { kind: "recipe", grains: list, name, ...(partial ? { partial: true } : {}), assigned: classifyMashbill({ grains: list, isPartial: partial }) };
};
const generic = (style: string, assigned: Assignment): MashbillInput => ({ kind: "generic", style, assigned });
const rye = (style: "traditional-rye" | "medium-rye" | "high-rye"): Assignment => ({ family: "rye-recipe-bourbon", style });
const WHEATED: Assignment = { family: "wheated-bourbon", style: null };
const FOUR_GRAIN: Assignment = { family: "four-grain-bourbon", style: null };

describe("grainFamily", () => {
  it("groups the names the app suggests", () => {
    expect(grainFamily("Corn")).toBe("corn");
    expect(grainFamily("Rye")).toBe("rye");
    expect(grainFamily("Malted Rye")).toBe("rye");
    expect(grainFamily("Wheat")).toBe("wheat");
    expect(grainFamily("Malted Wheat")).toBe("wheat");
    expect(grainFamily("  malted   WHEAT ")).toBe("wheat");
    expect(grainFamily("Malted Barley")).toBe("malt");
    expect(grainFamily("barley")).toBe("malt");
    expect(grainFamily("Malt")).toBe("malt");
  });

  it("gives any other grain its own family", () => {
    expect(grainFamily("Oats")).toBe("oats");
    expect(grainFamily("Buckwheat")).toBe("buckwheat");
    expect(grainFamily("Triticale")).toBe("triticale");
  });
});

describe("mashbillKey", () => {
  it("is null when there is no mashbill, or an Unknown one", () => {
    expect(mashbillKey(null)).toBeNull();
    expect(mashbillKey(generic("Mystery", UNKNOWN))).toBeNull();
    expect(mashbillKey({ ...recipe([]), assigned: UNKNOWN })).toBeNull();
    expect(mashbillKey({ ...recipe([["Corn", 75]], null, true), assigned: UNKNOWN })).toBeNull();
  });

  it("puts 75/21/4 and 68/20/12 in the same flavoring band but apart on barley", () => {
    const a = mashbillKey(recipe([["Corn", 75], ["Rye", 21], ["Malted Barley", 4]]))!;
    const b = mashbillKey(recipe([["Corn", 68], ["Rye", 20], ["Malted Barley", 12]]))!;
    expect(a.band).toEqual([1, "rye", 4, 0]);
    expect(b.band).toEqual([1, "rye", 4, 2]);
  });

  it("is null for a recipe with no grains", () => {
    expect(mashbillKey(recipe([]))).toBeNull();
  });

  it("puts 60/36/4 in a different rye band", () => {
    expect(mashbillKey(recipe([["Corn", 60], ["Rye", 36], ["Malted Barley", 4]]))!.band).toEqual([1, "rye", 7, 0]);
  });

  it("ignores a grain under 10 points when finding the flavoring grain", () => {
    expect(mashbillKey(recipe([["Corn", 81], ["Rye", 9], ["Malted Barley", 10]]))!.band).toEqual([0, "", 16, 2]);
  });

  it("gives four grain and oats classes of their own", () => {
    expect(mashbillKey(recipe([["Corn", 63], ["Rye", 12], ["Wheat", 12], ["Malted Barley", 13]]))!.band).toEqual([2, "2rye+wheat", 2, 2, 2]);
    expect(mashbillKey(recipe([["Corn", 70], ["Oats", 20], ["Malted Barley", 10]]))!.band).toEqual([1, "oats", 4, 2]);
  });

  it("calls a mostly malted barley recipe malt, and several mashbills a blend", () => {
    expect(mashbillKey(recipe([["Malted Barley", 100]]))!.band).toEqual([3, "", 20]);
    expect(mashbillKey({ kind: "blend" })!.band).toEqual([4]);
  });
});

describe("typical shares of a stored assignment", () => {
  const exact = (assigned: Assignment) => mashbillKey(generic("x", assigned))?.exact;
  it.each<[string, Assignment, string, number]>([
    ["traditional-rye", rye("traditional-rye"), "rye", 12],
    ["medium-rye", rye("medium-rye"), "rye", 18],
    ["high-rye", rye("high-rye"), "rye", 30],
    ["traditional-wheat", { family: "wheated-bourbon", style: "traditional-wheat" }, "wheat", 15],
    ["wheated-bourbon alone", WHEATED, "wheat", 15],
    ["medium-wheat", { family: "wheated-bourbon", style: "medium-wheat" }, "wheat", 20],
    ["high-wheat", { family: "wheated-bourbon", style: "high-wheat" }, "wheat", 40],
    ["barely-legal-rye", { family: "rye-whiskey", style: "barely-legal-rye" }, "rye", 53],
    ["standard-rye", { family: "rye-whiskey", style: "standard-rye" }, "rye", 70],
    ["high-rye-whiskey", { family: "rye-whiskey", style: "high-rye-whiskey" }, "rye", 95],
  ])("%s", (_name, assigned, family, share) => {
    expect(exact(assigned)).toEqual([1, family, share, Number.POSITIVE_INFINITY]);
  });
  it("puts four grain where it has always been, and gives other families nothing", () => {
    expect(exact(FOUR_GRAIN)).toEqual([2, "2rye+wheat", Infinity, Infinity, Infinity]);
    for (const assigned of [{ family: "rye-recipe-bourbon", style: null }, { family: "corn", style: null }, { family: "uncommon-grain-bourbon", style: null }, { family: "other", style: null }] as Assignment[]) {
      expect(exact(assigned)).toBeUndefined();
    }
  });
  it("is used for a partial recipe and for a recipe with no grains", () => {
    expect(mashbillKey({ ...recipe([["Corn", 75]], null, true), assigned: rye("high-rye") })?.exact).toEqual(exact(rye("high-rye")));
    expect(mashbillKey({ ...recipe([]), assigned: rye("high-rye") })?.exact).toEqual(exact(rye("high-rye")));
  });
  it("is not used when the recipe is complete: the real grains win over a pick", () => {
    const picked = { ...recipe([["Corn", 78], ["Rye", 10], ["Malted Barley", 12]]), assigned: rye("high-rye") };
    expect(mashbillKey(picked)).toEqual(mashbillKey(recipe([["Corn", 78], ["Rye", 10], ["Malted Barley", 12]])));
  });
});

describe("mashbillDisplay", () => {
  it("prefers a name, then the shares by size, then the style", () => {
    expect(mashbillDisplay(recipe([["Corn", 75]], "Buffalo Trace High Rye"))).toBe("Buffalo Trace High Rye");
    expect(mashbillDisplay(recipe([["Malted Barley", 5], ["Rye", 95]]))).toBe("95/5");
    expect(mashbillDisplay(generic(" High Rye ", rye("high-rye")))).toBe("High Rye");
  });
});

describe("sorting by mashbill alone", () => {
  const cases: [string, MashbillInput][] = [
    ["75/21/4", recipe([["Corn", 75], ["Rye", 21], ["Malted Barley", 4]])],
    ["68/20/12", recipe([["Corn", 68], ["Rye", 20], ["Malted Barley", 12]])],
    ["60/36/4", recipe([["Corn", 60], ["Rye", 36], ["Malted Barley", 4]])],
    ["generic High Rye", generic("High Rye", rye("high-rye"))],
    ["generic Low Rye", generic("Low Rye", rye("traditional-rye"))],
    ["75/13/12", recipe([["Corn", 75], ["Rye", 13], ["Malted Barley", 12]])],
    ["70/16/14 wheated", recipe([["Corn", 70], ["Wheat", 16], ["Malted Barley", 14]])],
    ["generic Wheated", generic("Wheated", WHEATED)],
    ["63/12/12/13 four grain", recipe([["Corn", 63], ["Rye", 12], ["Wheat", 12], ["Malted Barley", 13]])],
    ["generic Four Grain", generic("Four Grain", FOUR_GRAIN)],
    ["70/20/10 oats", recipe([["Corn", 70], ["Oats", 20], ["Malted Barley", 10]])],
    ["51/39/10 rye", recipe([["Rye", 51], ["Corn", 39], ["Malted Barley", 10]])],
    ["95/5 rye", recipe([["Rye", 95], ["Malted Barley", 5]])],
    ["81/9/10 corn", recipe([["Corn", 81], ["Rye", 9], ["Malted Barley", 10]])],
    ["100 malt", recipe([["Malted Barley", 100]])],
  ];

  it("orders them so that similar mashbills are neighbors", () => {
    const entrants: Entrant[] = cases.map(([name, mashbill], index) => ({
      id: index + 1, name, proof: null, mashbill, distilleries: [], ageYears: null, finishes: [], category: null,
    }));
    expect(sortEntrants(entrants, ["mashbill", "proof", "distillery", "age", "finish"]).map((e) => e.name)).toEqual([
      "81/9/10 corn",
      "70/20/10 oats",
      "75/13/12",
      "generic Low Rye",
      "75/21/4",
      "68/20/12",
      "generic High Rye",
      "60/36/4",
      "51/39/10 rye",
      "95/5 rye",
      "70/16/14 wheated",
      "generic Wheated",
      "63/12/12/13 four grain",
      "generic Four Grain",
      "100 malt",
    ]);
  });
});

describe("sorting by mashbill with stored styles", () => {
  const sorted = (cases: [string, MashbillInput][]) => sortEntrants(
    cases.map(([name, mashbill], index): Entrant => ({ id: index + 1, name, proof: null, mashbill, distilleries: [], ageYears: null, finishes: [], category: null })),
    ["mashbill", "proof", "distillery", "age", "finish"],
  ).map((e) => e.name);

  it("sorts a named secret (High Rye) recipe by its grains, beside the same grains", () => {
    const secret = { ...recipe([["Corn", 78], ["Rye", 10], ["Malted Barley", 12]], "Secret (High Rye)"), assigned: rye("high-rye") };
    expect(sorted([
      ["78/10/12", recipe([["Corn", 78], ["Rye", 10], ["Malted Barley", 12]])],
      ["generic High Rye", generic("High Rye", rye("high-rye"))],
      ["secret High Rye", secret],
    ])).toEqual(["78/10/12", "secret High Rye", "generic High Rye"]);
  });

  it("sorts a recipe with no grains but a picked high rye beside generic High Rye", () => {
    expect(sorted([
      ["generic High Rye", generic("High Rye", rye("high-rye"))],
      ["75/21/4", recipe([["Corn", 75], ["Rye", 21], ["Malted Barley", 4]])],
      ["picked, no grains", { ...recipe([]), assigned: rye("high-rye") }],
      ["60/36/4", recipe([["Corn", 60], ["Rye", 36], ["Malted Barley", 4]])],
    ])).toEqual(["75/21/4", "generic High Rye", "picked, no grains", "60/36/4"]);
  });
});
