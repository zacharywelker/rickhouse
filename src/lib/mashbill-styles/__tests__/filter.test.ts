import { describe, expect, it } from "vitest";
import { parseStyleTokens, styleTokenLabel, toggleStyleToken } from "../filter";

const all = ["wheated-bourbon", "wheated-bourbon/traditional-wheat", "wheated-bourbon/medium-wheat", "wheated-bourbon/high-wheat", "wheated-bourbon/none", "corn"];

describe("parseStyleTokens", () => {
  it("puts tokens in catalog order, unknown last", () => {
    expect(parseStyleTokens("unknown,rye-recipe-bourbon/high-rye,wheated-bourbon")).toEqual(["wheated-bourbon", "rye-recipe-bourbon/high-rye", "unknown"]);
  });
  it("drops a family's styles when the family is there", () => {
    expect(parseStyleTokens("wheated-bourbon/high-wheat,wheated-bourbon")).toEqual(["wheated-bourbon"]);
  });
  it("drops anything not in the catalog, including a style under the wrong family", () => {
    expect(parseStyleTokens("nope,wheated-bourbon/high-rye,corn")).toEqual(["corn"]);
    expect(parseStyleTokens("a/b/c,,wheated-bourbon/,/")).toEqual([]);
  });
  it("accepts a none token for a family with styles, in catalog order after its styles", () => {
    expect(parseStyleTokens("corn,wheated-bourbon/none,wheated-bourbon/high-wheat")).toEqual(["wheated-bourbon/high-wheat", "wheated-bourbon/none", "corn"]);
  });
  it("drops a none token for a family without styles, and with its family", () => {
    expect(parseStyleTokens("corn/none,pot-still/none,none,/none")).toEqual([]);
    expect(parseStyleTokens("wheated-bourbon/none,wheated-bourbon")).toEqual(["wheated-bourbon"]);
  });
  it("reads nothing as nothing and repeats once", () => {
    expect(parseStyleTokens(null)).toEqual([]);
    expect(parseStyleTokens("")).toEqual([]);
    expect(parseStyleTokens("corn,corn")).toEqual(["corn"]);
  });
});

describe("styleTokenLabel", () => {
  it("names a family, a style with its family, and unknown", () => {
    expect(styleTokenLabel("wheated-bourbon")).toBe("Wheated Bourbon");
    expect(styleTokenLabel("rye-whiskey/high-rye-whiskey")).toBe("Rye Whiskey · High-rye");
    expect(styleTokenLabel("unknown")).toBe("Unknown");
    expect(styleTokenLabel("wheated-bourbon/none")).toBe("Wheated Bourbon · No style");
  });
});

describe("toggleStyleToken", () => {
  it("ticks a style", () => {
    expect(toggleStyleToken([], "wheated-bourbon/medium-wheat", all)).toEqual(["wheated-bourbon/medium-wheat"]);
  });
  it("ticking a family removes its styles from the selection", () => {
    expect(toggleStyleToken(["wheated-bourbon/medium-wheat"], "wheated-bourbon", all)).toEqual(["wheated-bourbon"]);
  });
  it("unticks a family", () => {
    expect(toggleStyleToken(["wheated-bourbon"], "wheated-bourbon", all)).toEqual([]);
  });
  it("unticking one style under a ticked family leaves the others", () => {
    expect(toggleStyleToken(["corn", "wheated-bourbon"], "wheated-bourbon/medium-wheat", all)).toEqual(["wheated-bourbon/traditional-wheat", "wheated-bourbon/high-wheat", "wheated-bourbon/none", "corn"]);
  });
  it("unticking a style under the ticked family keeps the unstyled mashbills", () => {
    expect(toggleStyleToken(["wheated-bourbon"], "wheated-bourbon/medium-wheat", all)).toEqual(["wheated-bourbon/traditional-wheat", "wheated-bourbon/high-wheat", "wheated-bourbon/none"]);
    expect(toggleStyleToken(["wheated-bourbon"], "wheated-bourbon/none", all)).toEqual(["wheated-bourbon/traditional-wheat", "wheated-bourbon/medium-wheat", "wheated-bourbon/high-wheat"]);
  });
  it("works on a raw selection that has a family and its style together", () => {
    const raw = ["wheated-bourbon", "wheated-bourbon/medium-wheat"];
    expect(toggleStyleToken(raw, "wheated-bourbon/medium-wheat", all)).toEqual(["wheated-bourbon/traditional-wheat", "wheated-bourbon/high-wheat", "wheated-bourbon/none"]);
    expect(toggleStyleToken(raw, "wheated-bourbon", all)).toEqual([]);
  });
  it("unticking the only style the list shows under a ticked family just removes the family", () => {
    expect(toggleStyleToken(["wheated-bourbon"], "wheated-bourbon/high-wheat", ["wheated-bourbon", "wheated-bourbon/high-wheat"])).toEqual([]);
  });
  it("unticks a single style", () => {
    expect(toggleStyleToken(["wheated-bourbon/medium-wheat", "corn"], "wheated-bourbon/medium-wheat", all)).toEqual(["corn"]);
  });
  it("gives the same selection whatever order the rows were clicked in", () => {
    const a = toggleStyleToken(toggleStyleToken([], "unknown", all), "corn", all);
    const b = toggleStyleToken(toggleStyleToken([], "corn", all), "unknown", all);
    expect(a).toEqual(["corn", "unknown"]);
    expect(b).toEqual(a);
  });
});
