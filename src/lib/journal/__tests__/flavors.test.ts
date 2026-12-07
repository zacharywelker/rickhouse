import { describe, expect, it } from "vitest";
import { WHEELS, type Wheel } from "@/lib/tasting-wheels";
import { findFlavors, flattenWheel, flavorWord, sharedFlavorWords } from "../flavors";

describe("flattenWheel", () => {
  it("includes the original word, category and stored descriptor key", () => {
    expect(flattenWheel(WHEELS.bourbon)).toContainEqual({
      key: "bourbon/sweet/confectionary/caramel", word: "caramel", category: "Sweet",
    });
  });

  it("keeps category, group and descriptor order, including unnamed groups", () => {
    const wheel: Wheel = {
      id: "gin", name: "Test wheel", credit: "Test",
      categories: [
        { name: "First", groups: [
          { name: "Group A", descriptors: ["Dr Pepper", "apple"] },
          { name: "Group B", descriptors: ["pear"] },
        ] },
        { name: "Second", groups: [{ name: null, descriptors: ["lemon"] }] },
      ],
    };
    expect(flattenWheel(wheel)).toEqual([
      { key: "gin/first/group-a/dr-pepper", word: "Dr Pepper", category: "First" },
      { key: "gin/first/group-a/apple", word: "apple", category: "First" },
      { key: "gin/first/group-b/pear", word: "pear", category: "First" },
      { key: "gin/second/lemon", word: "lemon", category: "Second" },
    ]);
  });

  it.each(Object.values(WHEELS))("includes every descriptor with unique $id keys", (wheel) => {
    const all = flattenWheel(wheel);
    const count = wheel.categories.reduce((total, category) =>
      total + category.groups.reduce((subtotal, group) => subtotal + group.descriptors.length, 0), 0);
    expect(all).toHaveLength(count);
    expect(new Set(all.map(({ key }) => key)).size).toBe(all.length);
    expect(all.every(({ key }) => key.startsWith(`${wheel.id}/`))).toBe(true);
  });
});

describe("findFlavors", () => {
  const all = flattenWheel(WHEELS.bourbon);

  it("excludes chosen keys while retaining other matching words", () => {
    const matches = findFlavors(all, "car", ["bourbon/sweet/confectionary/caramel"]);
    expect(matches.some(({ key }) => key === "bourbon/sweet/confectionary/caramel")).toBe(false);
    expect(matches.map(({ word }) => word)).toContain("cardamom");
  });

  it.each(["", "   ", "\t\n"])("returns no suggestions for %j", (query) => {
    expect(findFlavors(all, query, [])).toEqual([]);
  });

  it("trims the query and matches words case-insensitively", () => {
    expect(findFlavors(all, "  CaR  ", []).map(({ word }) => word)).toContain("cardamom");
    expect(findFlavors(all, "dr pepper", []).map(({ word }) => word)).toEqual(["Dr Pepper"]);
  });

  it("ranks prefixes first and keeps wheel order within each rank", () => {
    const entries = ["grape", "Apricot", "pineapple", "apple"].map((word) => ({
      key: `test/${word}`, word, category: "Fruit",
    }));
    expect(findFlavors(entries, "ap", []).map(({ word }) => word))
      .toEqual(["Apricot", "apple", "grape", "pineapple"]);
    expect(entries.map(({ word }) => word)).toEqual(["grape", "Apricot", "pineapple", "apple"]);
  });

  it("returns only the first eight matches", () => {
    const entries = Array.from({ length: 10 }, (_, i) => ({ key: `test/${i}`, word: `apple ${i}`, category: "Fruit" }));
    expect(findFlavors(entries, "apple", [])).toEqual(entries.slice(0, 8));
    expect(findFlavors(all, "a", []).length).toBeLessThanOrEqual(8);
  });

  it("returns no results for an unmatched word", () => {
    expect(findFlavors(all, "no such flavor", [])).toEqual([]);
  });
});

describe("flavorWord", () => {
  it("returns the original word for a stored key", () => {
    expect(flavorWord("bourbon/earthy/coffee/ground-coffee")).toBe("ground coffee");
    expect(flavorWord("bourbon/sweet/confectionary/caramel")).toBe("caramel");
  });

  it("preserves original capitalization from the wheel", () => {
    const descriptor = flattenWheel(WHEELS.bourbon).find(({ word }) => word === "Dr Pepper");
    expect(descriptor).toBeDefined();
    expect(flavorWord(descriptor!.key)).toBe("Dr Pepper");
  });

  it("looks up original words across every wheel", () => {
    for (const wheel of Object.values(WHEELS)) {
      for (const { key, word } of flattenWheel(wheel)) expect(flavorWord(key)).toBe(word);
    }
  });

  it("falls back to the last segment with hyphens replaced by spaces", () => {
    expect(flavorWord("unknown/category/group/new-flavor-word")).toBe("new flavor word");
    expect(flavorWord("standalone-word")).toBe("standalone word");
  });
});

describe("sharedFlavorWords", () => {
  const bourbonCaramel = "bourbon/sweet/confectionary/caramel";
  const otherCaramel = Object.values(WHEELS).flatMap((wheel) => flattenWheel(wheel)).find((d) => d.word.toLowerCase() === "caramel" && d.key !== bourbonCaramel)?.key;

  it("finds a second wheel that has caramel", () => {
    expect(otherCaramel).toBeDefined();
  });

  it("shares a word across wheels", () => {
    const { shared } = sharedFlavorWords([[bourbonCaramel, "bourbon/woody/oak/oak"], [otherCaramel!]]);
    expect([...shared]).toEqual(["caramel"]);
  });

  it("does not share a word that is in one pour only", () => {
    const { shared, countOf } = sharedFlavorWords([[bourbonCaramel], [otherCaramel!, "bourbon/woody/oak/oak"]]);
    expect(shared.has("oak")).toBe(false);
    expect(countOf("oak")).toBe(1);
  });

  it("does not share a word that one of three pours lacks", () => {
    expect(sharedFlavorWords([[bourbonCaramel], [otherCaramel!], ["bourbon/woody/oak/oak"]]).shared.size).toBe(0);
  });

  it("shares nothing when a pour has no flavors", () => {
    expect(sharedFlavorWords([[bourbonCaramel], []]).shared.size).toBe(0);
  });

  it("falls back to the last segment of an unknown key", () => {
    const { wordOf, shared } = sharedFlavorWords([["x/y/Brown-Sugar"], ["z/brown-sugar"]]);
    expect(wordOf("x/y/Brown-Sugar")).toBe("brown sugar");
    expect(shared.has("brown sugar")).toBe(true);
  });
});
