import { expect, it } from "vitest";
import { assignmentLabel, UNKNOWN } from "../catalog";
import { classifyMashbill, styleColumns } from "../rule";

const at = (...grains: [string, number | string][]) => classifyMashbill({
  grains: grains.map(([grain, percent]) => ({ grain, percent })),
  isPartial: false,
});

const part = (...grains: [string, number][]) => classifyMashbill({
  grains: grains.map(([grain, percent]) => ({ grain, percent })),
  isPartial: true,
});

const recipe = (corn: number, rye: number, wheat: number, barley: number): [string, number][] => [
  ["Corn", corn], ["Rye", rye], ["Wheat", wheat], ["Malted Barley", barley],
];

it.each<[string, [string, number][], string]>([
  ["78/10/0/12", recipe(78, 10, 0, 12), "Rye-recipe Bourbon · Traditional rye"],
  ["75/13/0/12", recipe(75, 13, 0, 12), "Rye-recipe Bourbon · Traditional rye"],
  ["77/13/0/10", recipe(77, 13, 0, 10), "Rye-recipe Bourbon · Traditional rye"],
  ["75/15/0/10", recipe(75, 15, 0, 10), "Rye-recipe Bourbon · Medium rye"],
  ["72/18/0/10", recipe(72, 18, 0, 10), "Rye-recipe Bourbon · Medium rye"],
  ["75/21/0/4", recipe(75, 21, 0, 4), "Rye-recipe Bourbon · Medium rye"],
  ["63/27/0/10", recipe(63, 27, 0, 10), "Rye-recipe Bourbon · Medium rye"],
  ["60/35/0/5", recipe(60, 35, 0, 5), "Rye-recipe Bourbon · High rye"],
  ["70/0/16/14", recipe(70, 0, 16, 14), "Wheated Bourbon · Traditional wheat"],
  ["65/0/20/15", recipe(65, 0, 20, 15), "Wheated Bourbon · Medium wheat"],
  ["68/0/20/12", recipe(68, 0, 20, 12), "Wheated Bourbon · Medium wheat"],
  ["74/7/16/3", recipe(74, 7, 16, 3), "Wheated Bourbon · Medium wheat"],
  ["52/0/35/13", recipe(52, 0, 35, 13), "Wheated Bourbon · High wheat"],
  ["51/0/45/4", recipe(51, 0, 45, 4), "Wheated Bourbon · High wheat"],
  ["70/10/10/10", recipe(70, 10, 10, 10), "Four Grain Bourbon"],
  ["65/3/20/12", recipe(65, 3, 20, 12), "Wheated Bourbon · Medium wheat"],
  ["39/52/0/9", recipe(39, 52, 0, 9), "Rye Whiskey · Barely legal rye"],
  ["56% rye, 33% corn, 11% malted barley", recipe(33, 56, 0, 11), "Rye Whiskey · Barely legal rye"],
  ["75% rye, 25% other grains, each under 51%", recipe(15, 75, 0, 10), "Rye Whiskey · Standard rye"],
  ["80% rye, 20% malted barley", recipe(0, 80, 0, 20), "Rye Whiskey · High-rye"],
  ["0/95/0/5", recipe(0, 95, 0, 5), "Rye Whiskey · High-rye"],
  ["37/0/51/12", recipe(37, 0, 51, 12), "Wheat Whiskey"],
  ["100% malted barley", [["Malted Barley", 100]], "100% Malt"],
  ["80% malted barley, 20% quinoa", [["Malted Barley", 80], ["Quinoa", 20]], "Malt Whiskey"],
  ["50% malted, 50% unmalted barley", [["Malted Barley", 50], ["Unmalted Barley", 50]], "Pot Still"],
  ["100% oats", [["Oats", 100]], "Other Grain Whiskey"],
  ["51% corn, 49% millet", [["Corn", 51], ["Millet", 49]], "Uncommon Grain Bourbon"],
  ["99% corn, 1% malted barley", recipe(99, 0, 0, 1), "Corn"],
  ["60% corn, 20% buckwheat, 20% malted barley", [["Corn", 60], ["Buckwheat", 20], ["Malted Barley", 20]], "Uncommon Grain Bourbon"],
])("classifies %s", (_name, grains, expected) => {
  expect(assignmentLabel(at(...grains))).toBe(expected);
});

it("puts a share exactly on a line in the higher style, whatever floating point says", () => {
  // 16.4 - 11.4 is 4.999999999999998 in floating point.
  expect(at(["Corn", "72.2"], ["Rye", "16.4"], ["Malted Barley", "11.4"]).style).toBe("medium-rye");
  expect(at(["Corn", "72.2"], ["Wheat", "16.4"], ["Malted Barley", "11.4"]).style).toBe("medium-wheat");
  expect(at(["Corn", 62], ["Wheat", 28], ["Malted Barley", 10]).style).toBe("high-wheat");
  expect(at(["Corn", 62], ["Rye", 28], ["Malted Barley", 10]).style).toBe("high-rye");
  expect(at(["Rye", 60], ["Corn", 30], ["Malted Barley", 10]).style).toBe("standard-rye");
});

it("reads grain names as people type them", () => {
  expect(at(["Corn", 70], ["Red Winter Wheat", 16], ["Malted Barley", 14]).style).toBe("traditional-wheat");
  expect(at(["Corn", 60], ["Buckwheat", 20], ["Malted Barley", 20]).family).toBe("uncommon-grain-bourbon");
  expect(at(["Malted Barley", 50], ["Unmalted Barley", 50]).family).toBe("pot-still");
  expect(at(["Malted Barley", 50], ["Barley", 50]).family).toBe("pot-still");
  expect(at(["Malted Rye", 55], ["Corn", 35], ["Malted Barley", 10]).family).toBe("rye-whiskey");
});

it("lets the larger of rye and wheat decide when both are under 10, a tie being rye", () => {
  expect(at(["Corn", 78], ["Wheat", 8], ["Rye", 4], ["Malted Barley", 10]).family).toBe("wheated-bourbon");
  expect(at(["Corn", 78], ["Wheat", 6], ["Rye", 6], ["Malted Barley", 10]).family).toBe("rye-recipe-bourbon");
});

it("falls to Other when no grain has a majority, and to Unknown with no grains", () => {
  expect(at(["Corn", 40], ["Rye", 30], ["Malted Barley", 30])).toEqual({ family: "other", style: null });
  expect(at()).toEqual(UNKNOWN);
});

it("answers a partial recipe only as far as the missing share cannot change it", () => {
  expect(part(["Corn", 60], ["Rye", 36])).toEqual({ family: "rye-recipe-bourbon", style: "high-rye" });
  expect(part(["Rye", 55])).toEqual({ family: "rye-whiskey", style: null });
  expect(part(["Corn", 75])).toEqual(UNKNOWN);
  expect(part(["Corn", 75], ["Rye", 15], ["Malted Barley", 9.5]).style).toBe("medium-rye");
  expect(part(["Corn", 75], ["Rye", 14.6], ["Malted Barley", 9.8]).style).toBe("traditional-rye"); // giving rye the last 0.6 would make it medium
});

it("also tries the missing share on an uncommon grain already listed", () => {
  // 3 more millet makes 11 millet: Uncommon Grain Bourbon, while the six standard grains all give Medium rye.
  expect(part(["Corn", 70], ["Rye", 15], ["Malted Barley", 4], ["Millet", 8])).toEqual(UNKNOWN);
  expect(part(["Corn", 70], ["Rye", 15], ["Malted Barley", 4], ["Oats", 8])).toEqual(UNKNOWN);
  // Only the larger of two uncommon grains reaches 10 with the missing 2.
  expect(part(["Corn", 70], ["Rye", 15], ["Malted Barley", 4], ["Millet", 8], ["Buckwheat", 1])).toEqual(UNKNOWN);
});

it("classifies a 5,000-row partial recipe without trying each row", () => {
  const rows = Array.from({ length: 5000 }, (_, i): [string, number] => [`Grain ${i}`, 0.01]);
  const started = performance.now();
  expect(part(...rows)).toEqual({ family: "other", style: null }); // no attempt reaches a majority
  expect(performance.now() - started).toBeLessThan(500); // one try per row would be 25 million passes
});

it("reads unmalted barley however it is spelled", () => {
  for (const name of ["Un-malted Barley", "Un malted barley", "Unmalted Barley"]) {
    expect(assignmentLabel(at([name, 100]))).toBe("Other Grain Whiskey");
    expect(assignmentLabel(at(["Malted Barley", 50], [name, 50]))).toBe("Pot Still");
  }
});

it("stores a pick over the rule, and unknown for a Generic with no pick", () => {
  const grains = [{ grain: "Corn", percent: 78 }, { grain: "Rye", percent: 10 }, { grain: "Malted Barley", percent: 12 }];
  expect(styleColumns({ grains, isPartial: false, isGeneric: false, picked: null })).toEqual({
    styleFamily: "rye-recipe-bourbon", styleLevel: "traditional-rye", stylePicked: false,
  });
  expect(styleColumns({ grains, isPartial: false, isGeneric: false, picked: { family: "wheated-bourbon", style: null } })).toEqual({
    styleFamily: "wheated-bourbon", styleLevel: null, stylePicked: true,
  });
  expect(styleColumns({ grains: [], isPartial: false, isGeneric: true, picked: null })).toEqual({
    styleFamily: "unknown", styleLevel: null, stylePicked: false,
  });
});

it("classifies the shares as the database stores them, to 2 decimals", () => {
  // Raw, rye 16.008 less barley 11.01 reads as 5 (medium); stored, it is 16.00 less 11.01, 4.99.
  const grains = [["Corn", 72.982], ["Rye", 8.004], ["Malted Rye", 8.004], ["Malted Barley", 11.01]] as [string, number][];
  expect(part(...grains).style).toBe("traditional-rye");
});

it("rounds half up on the decimal text, as the database does", () => {
  // 1.255 is 1.25499... in binary, but numeric(5,2) stores 1.26, so rye is 26.74 + 1.26 = 28.00, not 27.99.
  const grains = [["Corn", 62], ["Rye", 26.744], ["Malted Rye", 1.255], ["Malted Barley", 10]] as [string, number][];
  expect(part(...grains).style).toBe("high-rye");
});
